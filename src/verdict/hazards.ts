import type { Hazard } from './types.ts'

/*
  The reading above answers "is this alive". This answers a different question,
  the one you actually ask before installing something you found: what does it
  do to me? Everything here is read off the tree and package.json, so a hazard
  is a file that exists or a script that is written down, not a hunch.

  Empty is a measurement: a repository with no matches is reported as clear,
  not as unknown.
*/

const SECRET_FILES = [
  /(^|\/)\.env(\.(?!(example|sample|template|dist|defaults?)$)[a-z0-9]+)?$/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /(^|\/)credentials(\.json)?$/i,
]

const OPAQUE_FILES = [/\.(exe|dll|so|dylib|node|jar|apk|msi|dmg|bin)$/i]

/** A build step that pipes the internet into a shell. */
const PIPE_TO_SHELL = /\b(curl|wget)\b[^\n|;]*\|\s*(sudo\s+)?(ba|z|k|da)?sh\b/i

/** Scripts npm runs for you, before you have read anything. */
const INSTALL_HOOKS = ['preinstall', 'install', 'postinstall', 'prepare'] as const

/** A dependency fetched from a branch or a URL rather than a published version. */
const REMOTE_DEPENDENCY = /^(git\+|git:|github:|gitlab:|bitbucket:|https?:\/\/)/i

const SEVERITY_ORDER: Record<Hazard['severity'], number> = { high: 0, medium: 1, low: 2 }

function firstMatch(paths: string[], patterns: RegExp[]): string[] {
  return paths.filter((path) => patterns.some((pattern) => pattern.test(path)))
}

function hazard(id: string, label: string, severity: Hazard['severity'], measured: string): Hazard {
  return { id, label, severity, measured }
}

function probePackage(packageJson: string | null): Hazard[] {
  if (packageJson === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(packageJson)
  } catch {
    return [hazard('unreadable-package', 'package.json does not parse', 'low', 'the manifest is not valid JSON')]
  }
  if (typeof parsed !== 'object' || parsed === null) return []
  const manifest = parsed as { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  const found: Hazard[] = []
  const scripts = manifest.scripts ?? {}

  for (const hook of INSTALL_HOOKS) {
    const body = scripts[hook]
    if (typeof body !== 'string') continue
    found.push(hazard('install-hook', `${hook} runs on install`, 'high', `${hook}: ${body.slice(0, 90)}`))
  }

  for (const [name, body] of Object.entries(scripts)) {
    if (typeof body !== 'string' || !PIPE_TO_SHELL.test(body)) continue
    found.push(hazard('pipe-to-shell', `${name} pipes the internet into a shell`, 'high', `${name}: ${body.slice(0, 90)}`))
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
        `${remote.slice(0, 3).join(', ')}${remote.length > 3 ? `, +${remote.length - 3} more` : ''}`,
      ),
    )
  }

  return found
}

export function probeHazards(paths: string[], packageJson: string | null): Hazard[] {
  const found: Hazard[] = [...probePackage(packageJson)]
  const normalized = paths.map((path) => path.split('\\').join('/'))

  const secrets = firstMatch(normalized, SECRET_FILES)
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
