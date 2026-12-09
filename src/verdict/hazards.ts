import type { Hazard } from './types.ts'

/*
  The reading above answers "is this alive". This answers a different question,
  the one you actually ask before installing something you found: what does it
  do to me? Everything here is read off the tree and manifests, so a hazard is a
  file that exists or a script that is written down, not a hunch.

  Monorepos are the case that used to lie: the root manifest is usually a shell
  with no scripts at all, and every install hook lives one directory down. The
  probe therefore opens the root manifest and the usual workspace homes beside
  it, and says which manifest earned each hazard.

  Empty is a measurement: a repository with no matches is reported as clear,
  not as unknown.
*/

const SECRET_FILES = [
  /(^|\/)\.env(\.[a-z0-9]+)?$/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /(^|\/)credentials(\.json)?$/i,
]

/*
  A committed .env is a hazard; a committed .env.example is documentation, and
  flagging it is the fastest way to make the whole panel ignorable. The template
  names are how every project writes "copy this and fill it in".
*/
const TEMPLATE_ENV = /\.env\.(example|sample|template|dist)$/i

const OPAQUE_FILES = [/\.(exe|dll|so|dylib|node|jar|apk|msi|dmg|bin)$/i]

/** A build step that pipes the internet into a shell. */
const PIPE_TO_SHELL = /\b(curl|wget)\b[^\n|;]*\|\s*(sudo\s+)?(ba|z|k|da)?sh\b/i

/** Scripts npm runs for you, before you have read anything. */
const INSTALL_HOOKS = ['preinstall', 'install', 'postinstall', 'prepare'] as const

/** A dependency fetched from a branch or a URL rather than a published version. */
const REMOTE_DEPENDENCY = /^(git\+|git:|github:|gitlab:|bitbucket:|https?:\/\/)/i

/** Where a workspace package keeps its own manifest. */
const NESTED_MANIFEST =
  /^(packages|npm|apps|libs|modules|plugins|components|examples)\/[^/]+\/package\.json$/i

const SEVERITY_ORDER: Record<Hazard['severity'], number> = { high: 0, medium: 1, low: 2 }

/** One manifest, by repo-relative path. `null` means it is in the tree but would not open. */
export type Manifest = { path: string; text: string | null }

const MAX_MANIFESTS = 12

/**
 * Which manifests are worth opening. The root one first, then one level into the
 * directories a workspace keeps its packages in. Bounded, because a monorepo can
 * hold hundreds and the card only needs to know whether any of them bite.
 */
export function manifestPaths(paths: string[], limit = MAX_MANIFESTS): string[] {
  const normalized = paths.map((path) => path.split('\\').join('/'))
  const root = normalized.includes('package.json') ? ['package.json'] : []
  const nested = normalized.filter((path) => NESTED_MANIFEST.test(path)).sort()
  return [...root, ...nested].slice(0, Math.max(1, limit))
}

function firstMatch(paths: string[], patterns: RegExp[]): string[] {
  return paths.filter((path) => patterns.some((pattern) => pattern.test(path)))
}

function hazard(id: string, label: string, severity: Hazard['severity'], measured: string): Hazard {
  return { id, label, severity, measured }
}

function probePackage(manifestPath: string, text: string | null): Hazard[] {
  if (text === null) return []
  const at = manifestPath === 'package.json' ? '' : `${manifestPath}: `
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return [
      hazard('unreadable-package', 'a package.json does not parse', 'low', `${manifestPath} is not valid JSON`),
    ]
  }
  if (typeof parsed !== 'object' || parsed === null) return []
  const manifest = parsed as { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  const found: Hazard[] = []
  const scripts = manifest.scripts ?? {}

  for (const hook of INSTALL_HOOKS) {
    const body = scripts[hook]
    if (typeof body !== 'string') continue
    found.push(hazard('install-hook', `${hook} runs on install`, 'high', `${at}${hook}: ${body.slice(0, 90)}`))
  }

  for (const [name, body] of Object.entries(scripts)) {
    if (typeof body !== 'string' || !PIPE_TO_SHELL.test(body)) continue
    found.push(hazard('pipe-to-shell', `${name} pipes the internet into a shell`, 'high', `${at}${name}: ${body.slice(0, 90)}`))
  }

  const remote = Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })
    .filter(([, version]) => typeof version === 'string' && REMOTE_DEPENDENCY.test(version))
    .map(([name, version]) => `${name}@${version}`)
  if (remote.length > 0) {
    found.push(
      hazard(
        'remote-dependency',
        'depends on code fetched from a branch or a URL',
        'medium',
        `${at}${remote.slice(0, 3).join(', ')}${remote.length > 3 ? `, +${remote.length - 3} more` : ''}`,
      ),
    )
  }

  return found
}

export function probeHazards(paths: string[], manifests: Manifest[]): Hazard[] {
  const found: Hazard[] = []
  const normalized = paths.map((path) => path.split('\\').join('/'))

  for (const manifest of manifests) {
    if (manifest.text === null) {
      /*
        A manifest that is in the tree but will not open is an unknown, not a
        clean bill: esbuild's root manifest answers 404 to the contents API even
        though the file is in the tree. Saying so is the honest reading.
      */
      if (normalized.includes(manifest.path)) {
        found.push(
          hazard(
            'unread-manifest',
            'a manifest could not be read',
            'low',
            `${manifest.path} is in the tree but would not open`,
          ),
        )
      }
      continue
    }
    found.push(...probePackage(manifest.path, manifest.text))
  }

  const secrets = firstMatch(normalized, SECRET_FILES).filter((path) => !TEMPLATE_ENV.test(path))
  if (secrets.length > 0) {
    found.push(
      hazard(
        'secret-file',
        'a key or environment file is committed',
        'high',
        `${secrets[0]}${secrets.length > 1 ? `, +${secrets.length - 1} more` : ''}`,
      ),
    )
  }

  const opaque = firstMatch(normalized, OPAQUE_FILES)
  if (opaque.length > 0) {
    found.push(
      hazard(
        'opaque-binary',
        'a compiled binary is checked in',
        'medium',
        `${opaque[0]}${opaque.length > 1 ? `, +${opaque.length - 1} more` : ''}`,
      ),
    )
  }

  if (normalized.some((path) => /(^|\/)\.gitmodules$/i.test(path))) {
    found.push(hazard('submodule', 'pulls code from another repository', 'low', '.gitmodules is checked in'))
  }

  return found.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
}
