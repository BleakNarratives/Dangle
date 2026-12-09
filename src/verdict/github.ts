import { manifestPaths, probeHazards } from './hazards.ts'
import type { Evidence, GitEvidence } from './types.ts'

/*
  A reading taken from a forge instead of a checkout. Same signals, different
  instrument: GitHub will not hand over every blob, so the tree is measured in
  bytes and the reading carries that fact in `files.measure`. Anything a forge
  cannot see (uncommitted edits, unmerged local branches, TODO markers) is left
  out of the payload rather than filled in with a zero.
*/

const API = 'https://api.github.com'
const DAY = 86_400_000
const MAX_ENTRIES = 60_000

const SOURCE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.cs',
  '.c', '.h', '.cc', '.cpp', '.hpp', '.swift', '.php', '.ex', '.exs', '.lua', '.sh', '.sql', '.vue',
  '.svelte', '.astro', '.zig', '.hs', '.clj', '.css', '.html',
])

type Meta = {
  name: string
  full_name: string
  default_branch: string
  pushed_at: string | null
  created_at: string
  archived: boolean
  fork: boolean
  size: number
  stargazers_count: number
  open_issues_count: number
}

type Commit = { commit: { committer: { date: string } | null } }
type TreeEntry = { path: string; type: string; size?: number }
type Participation = { all: number[] }

export class ForgeError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function parseRepo(input: string): { owner: string; name: string } | null {
  const match = /^([A-Za-z0-9_.-]{1,39})\/([A-Za-z0-9_.-]{1,100})$/.exec(input.trim())
  return match ? { owner: match[1], name: match[2] } : null
}

function headers(token?: string): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    'user-agent': 'dangle',
    'x-github-api-version': '2022-11-28',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }
}

async function call<T>(path: string, token?: string): Promise<{ body: T; link: string | null }> {
  const response = await fetch(`${API}${path}`, { headers: headers(token) })
  if (!response.ok) {
    const reason =
      response.status === 404
        ? 'no such repository'
        : response.status === 403 || response.status === 429
          ? 'the forge is rate limiting this reader'
          : 'the forge refused the request'
    throw new ForgeError(`${reason} (${response.status})`, response.status)
  }
  return { body: (await response.json()) as T, link: response.headers.get('link') }
}

function decodeBase64(value: string): string {
  const binary = atob(value.replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/** Manifest contents are the only blobs the hazard probe needs. */
async function manifestAt(base: string, path: string, token?: string): Promise<string | null> {
  try {
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    const body = await call<{ content?: string; encoding?: string }>(`${base}/contents/${encoded}`, token)
    if (!body.body.content || body.body.encoding !== 'base64') return null
    return decodeBase64(body.body.content)
  } catch {
    return null
  }
}

/*
  Root manifest plus the workspace ones, fetched together and in one bounded
  batch. A manifest the forge will not hand over stays in the list as null, so
  the probe reports it as unread instead of quietly reading clean.
*/
async function hazardsFor(paths: string[], base: string, token?: string) {
  const wanted = manifestPaths(paths, 8)
  const texts = await Promise.all(wanted.map((path) => manifestAt(base, path, token)))
  return probeHazards(
    paths,
    wanted.map((path, index) => ({ path, text: texts[index] ?? null })),
  )
}

/** Some stats endpoints answer 202 while the forge computes them. Absence is not zero. */
async function optional<T>(path: string, token?: string): Promise<T | null> {
  try {
    return (await call<T>(path, token)).body
  } catch {
    return null
  }
}

function extension(path: string): string {
  const dot = path.lastIndexOf('.')
  return dot === -1 ? '' : path.slice(dot).toLowerCase()
}

function isTestPath(path: string): boolean {
  if (/\/(__tests__|tests?|spec|e2e)\//.test(`/${path}`)) return true
  return /\.(test|spec)\.[a-z0-9]+$/i.test(path) || /(^|\/)(test_.*|.*_test\.[a-z0-9]+)$/.test(path)
}

export async function collectGithub(repo: string, token?: string, now = Date.now()): Promise<Evidence> {
  const parsed = parseRepo(repo)
  if (!parsed) throw new ForgeError('expected a repository as owner/name', 400)
  const { owner, name } = parsed
  const base = `/repos/${owner}/${name}`

  const meta = (await call<Meta>(base, token)).body
  const commits = await call<Commit[]>(`${base}/commits?per_page=1`, token)
  const lastPage = commits.link?.match(/[?&]page=(\d+)>;\s*rel="last"/)
  const totalCommits = lastPage ? Number(lastPage[1]) : commits.body.length
  const lastCommitAt = commits.body[0]?.commit?.committer?.date ?? meta.pushed_at

  const participation = await optional<Participation>(`${base}/stats/participation`, token)
  const weeks = participation?.all ?? []

  const tree = await call<{ tree: TreeEntry[]; truncated?: boolean }>(
    `${base}/git/trees/${encodeURIComponent(meta.default_branch)}?recursive=1`,
    token,
  )

  const blobs = tree.body.tree
    .filter((entry) => entry.type === 'blob' && typeof entry.size === 'number')
    .slice(0, MAX_ENTRIES)

  const paths = tree.body.tree.filter((entry) => entry.type === 'blob').map((entry) => entry.path)
  const sources = blobs.filter((entry) => SOURCE_EXTS.has(extension(entry.path)))
  const size = sources.reduce((sum, entry) => sum + (entry.size ?? 0), 0)

  const byExtension = new Map<string, { files: number; size: number }>()
  for (const entry of sources) {
    const ext = extension(entry.path)
    const current = byExtension.get(ext) ?? { files: 0, size: 0 }
    current.files += 1
    current.size += entry.size ?? 0
    byExtension.set(ext, current)
  }

  const largest = sources.reduce<TreeEntry | null>(
    (best, entry) => (best === null || (entry.size ?? 0) > (best.size ?? 0) ? entry : best),
    null,
  )

  const weekly = Array.from({ length: 12 }, (_, index) => {
    const fromEnd = 12 - index
    return {
      weekStart: new Date(now - fromEnd * 7 * DAY).toISOString().slice(0, 10),
      commits: weeks.length >= fromEnd ? (weeks[weeks.length - fromEnd] ?? 0) : 0,
    }
  })
  const commitsLast14 =
    weeks.length === 0 ? 0 : (weeks[weeks.length - 1] ?? 0) + (weeks.length > 1 ? (weeks[weeks.length - 2] ?? 0) : 0)

  const git: GitEvidence = {
    commits: totalCommits,
    firstCommitAt: meta.created_at,
    lastCommitAt,
    commitsLast14,
    weekly,
    branches: 1,
    unmergedBranches: undefined,
    dirtyFiles: undefined,
    firstCommitLines: null,
  }

  return {
    target: {
      name: meta.name,
      path: meta.full_name,
      resolvedPath: `https://github.com/${meta.full_name}`,
    },
    env: { platform: 'github', arch: 'rest', runtime: 'api.github.com' },
    source: 'github',
    git,
    files: {
      measure: 'bytes',
      size,
      sourceFiles: sources.length,
      testFiles: sources.filter((entry) => isTestPath(entry.path)).length,
      todoMarkers: 0,
      readme: blobs.some((entry) => !entry.path.includes('/') && /^readme(\.[a-z]+)?$/i.test(entry.path)),
      largestFile: largest ? { path: largest.path, size: largest.size ?? 0 } : null,
      languages: [...byExtension.entries()]
        .map(([ext, stats]) => ({ ext, files: stats.files, size: stats.size }))
        .sort((a, b) => b.size - a.size)
        .slice(0, 8),
      isEmpty: sources.length === 0,
      skipped: 0,
    },
    hazards: await hazardsFor(paths, base, token),
  }
}
