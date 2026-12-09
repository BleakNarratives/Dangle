import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import { manifestPaths, probeHazards, type Manifest } from '../../src/verdict/hazards.ts'
import type { Evidence, FileEvidence, GitEvidence } from '../../src/verdict/types.ts'

/*
  Reading the directory, not the user's description of it. Everything in here is
  taken off the filesystem and git, so the card cannot be talked into a verdict.
*/

const DAY = 86_400_000
const MAX_FILES = 20_000
const MAX_PATHS = 8_000
const MAX_BYTES = 1_500_000
const WEEKS = 12

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  '.cache',
  '.turbo',
  '.wrangler',
  'readings',
  '.idea',
  '.vscode',
])

const SOURCE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.cs',
  '.c',
  '.h',
  '.cc',
  '.cpp',
  '.hpp',
  '.swift',
  '.php',
  '.ex',
  '.exs',
  '.lua',
  '.sh',
  '.sql',
  '.vue',
  '.svelte',
  '.astro',
  '.zig',
  '.hs',
  '.clj',
  '.css',
  '.html',
])

type Walked = { rel: string; ext: string; lines: number; nonBlank: number; todo: number; test: boolean }

function isTestPath(rel: string): boolean {
  const path = rel.split('\\').join('/')
  if (/\/(__tests__|tests?|spec|e2e)\//.test(`/${path}`)) return true
  return /\.(test|spec)\.[a-z0-9]+$/i.test(path) || /(^|\/)(test_.*|.*_test\.[a-z0-9]+)$/.test(path)
}

function countMarkers(text: string): number {
  const matches = text.match(/\b(TODO|FIXME|HACK|XXX)\b/g)
  return matches ? matches.length : 0
}

function walk(root: string): { files: Walked[]; paths: string[]; skipped: number } {
  const files: Walked[] = []
  const paths: string[] = []
  let skipped = 0
  const queue: string[] = ['']

  while (queue.length > 0 && files.length < MAX_FILES) {
    const dir = queue.pop()
    if (dir === undefined) break
    let entries
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true })
    } catch {
      skipped += 1
      continue
    }
    for (const entry of entries) {
      const rel = dir ? join(dir, entry.name) : entry.name
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) queue.push(rel)
        continue
      }
      if (!entry.isFile()) continue
      // Every path is kept, not just the source files: a committed .env is a fact about the repository even though it is not code.
      if (paths.length < MAX_PATHS) paths.push(rel.split('\\').join('/'))
      const ext = extname(entry.name).toLowerCase()
      if (!SOURCE_EXTS.has(ext)) continue
      const abs = join(root, rel)
      let size = 0
      try {
        size = statSync(abs).size
      } catch {
        skipped += 1
        continue
      }
      if (size > MAX_BYTES) {
        skipped += 1
        continue
      }
      let text = ''
      try {
        text = readFileSync(abs, 'utf8')
      } catch {
        skipped += 1
        continue
      }
      if (text.includes('\u0000')) {
        skipped += 1
        continue
      }
      const lines = text.length === 0 ? 0 : text.split('\n')
      files.push({
        rel,
        ext,
        lines: lines.length,
        nonBlank: lines.filter((line) => line.trim().length > 0).length,
        todo: countMarkers(text),
        test: isTestPath(rel),
      })
    }
  }

  return { files, paths, skipped }
}

function git(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      timeout: 20_000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return null
  }
}

function countLines(raw: string | null): number {
  if (!raw) return 0
  return raw.split('\n').filter((line) => line.trim().length > 0).length
}

function collectGit(root: string, now: number): GitEvidence | null {
  const inside = git(root, ['rev-parse', '--is-inside-work-tree'])
  if (!inside || inside.trim() !== 'true') return null

  const commitCount = Number((git(root, ['rev-list', '--count', 'HEAD']) ?? '').trim())
  if (!Number.isFinite(commitCount)) return null

  const lastCommitAt = (git(root, ['log', '-1', '--format=%cI']) ?? '').trim() || null
  const roots = (git(root, ['rev-list', '--max-parents=0', 'HEAD']) ?? '').split('\n').filter(Boolean)
  const rootSha = roots.length > 0 ? roots[roots.length - 1] : null
  const firstCommitAt = rootSha ? (git(root, ['show', '-s', '--format=%cI', rootSha]) ?? '').trim() || null : null

  let firstCommitLines: number | null = null
  if (rootSha) {
    const numstat = git(root, ['show', '--numstat', '--format=', rootSha])
    if (numstat !== null) {
      firstCommitLines = numstat
        .split('\n')
        .map((line) => Number(line.split('\t')[0]))
        .filter((value) => Number.isFinite(value))
        .reduce((sum, value) => sum + value, 0)
    }
  }

  const authors = new Set(
    (git(root, ['log', '--format=%ae']) ?? '')
      .split('\n')
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean),
  ).size

  const commitsLast14 = countLines(git(root, ['log', '--since=14.days', '--format=%H']))
  const dirtyFiles = countLines(git(root, ['status', '--porcelain']))
  const branches = countLines(git(root, ['branch', '--format=%(refname:short)']))
  const unmergedBranches = countLines(git(root, ['branch', '--no-merged', 'HEAD', '--format=%(refname:short)']))

  const weekly: { weekStart: string; commits: number }[] = []
  for (let index = WEEKS - 1; index >= 0; index--) {
    weekly.push({ weekStart: new Date(now - (index + 1) * 7 * DAY).toISOString().slice(0, 10), commits: 0 })
  }
  const dates = (git(root, ['log', `--since=${WEEKS * 7}.days`, '--date=short', '--format=%cs']) ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  for (const date of dates) {
    const at = Date.parse(`${date}T12:00:00Z`)
    if (Number.isNaN(at)) continue
    const bucket = WEEKS - 1 - Math.floor((now - at) / (7 * DAY))
    if (bucket >= 0 && bucket < WEEKS) weekly[bucket].commits += 1
  }

  return {
    commits: commitCount,
    firstCommitAt,
    lastCommitAt,
    authors,
    commitsLast14,
    weekly,
    dirtyFiles,
    branches,
    unmergedBranches,
    firstCommitLines,
  }
}

function collectFiles(root: string, walked: { files: Walked[]; skipped: number }): FileEvidence {
  const { files, skipped } = walked
  const nonBlankLines = files.reduce((sum, file) => sum + file.nonBlank, 0)
  const byExtension = new Map<string, { files: number; lines: number }>()
  for (const file of files) {
    const current = byExtension.get(file.ext) ?? { files: 0, lines: 0 }
    current.files += 1
    current.lines += file.nonBlank
    byExtension.set(file.ext, current)
  }

  const largest = files.reduce<Walked | null>(
    (best, file) => (best === null || file.nonBlank > best.nonBlank ? file : best),
    null,
  )

  let readme = false
  try {
    readme = readdirSync(root).some((name) => /^readme(\.[a-z]+)?$/i.test(name))
  } catch {
    readme = false
  }

  return {
    measure: 'lines',
    size: nonBlankLines,
    sourceFiles: files.length,
    testFiles: files.filter((file) => file.test).length,
    todoMarkers: files.reduce((sum, file) => sum + file.todo, 0),
    readme,
    largestFile: largest ? { path: largest.rel.split('\\').join('/'), size: largest.nonBlank } : null,
    languages: [...byExtension.entries()]
      .map(([ext, stats]) => ({ ext, files: stats.files, size: stats.lines }))
      .sort((a, b) => b.size - a.size)
      .slice(0, 8),
    isEmpty: files.length === 0,
    skipped,
  }
}

const MAX_MANIFEST_BYTES = 256_000

/** Root manifest plus the workspace ones beside it; a monorepo keeps its hooks in those. */
function readManifests(root: string, paths: string[]): Manifest[] {
  return manifestPaths(paths).map((path): Manifest => {
    try {
      const abs = join(root, path)
      if (statSync(abs).size > MAX_MANIFEST_BYTES) return { path, text: null }
      return { path, text: readFileSync(abs, 'utf8') }
    } catch {
      return { path, text: null }
    }
  })
}

export function collect(target: string, now = Date.now()): Evidence {
  const resolvedPath = resolve(target)
  const stats = statSync(resolvedPath)
  if (!stats.isDirectory()) {
    throw new Error(`not a directory: ${resolvedPath}`)
  }
  const walked = walk(resolvedPath)

  return {
    target: {
      name: basename(resolvedPath),
      path: relative(process.cwd(), resolvedPath) || '.',
      resolvedPath,
    },
    env: {
      platform: process.platform,
      arch: process.arch,
      runtime: `node ${process.version}`,
    },
    source: 'filesystem',
    git: collectGit(resolvedPath, now),
    files: collectFiles(resolvedPath, walked),
    hazards: probeHazards(walked.paths, readManifests(resolvedPath, walked.paths)),
  }
}
