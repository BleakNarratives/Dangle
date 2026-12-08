import { createServer } from 'node:http'
import { readdirSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { renderCard, renderReport } from '../../src/verdict/card.ts'
import { read } from '../../src/verdict/read.ts'
import { collect } from './collect.ts'

/*
  The manager: every directory under the root gets a card. The card is drawn on
  request from that directory's real contents, so a stale reading cannot exist.
*/

const ROOT = resolve(process.env.DANGLE_ROOT ?? process.cwd())
const PORT = Number(process.env.PORT ?? 5390)
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.wrangler'])

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function insideRoot(candidate: string): boolean {
  return candidate === ROOT || candidate.startsWith(`${ROOT}${sep}`)
}

type Entry = { name: string; path: string; note: string }

function entries(): Entry[] {
  let names: string[] = []
  try {
    names = readdirSync(ROOT)
  } catch {
    return []
  }
  const found: Entry[] = []
  for (const name of names.sort()) {
    if (name.startsWith('.') || SKIP.has(name)) continue
    const path = join(ROOT, name)
    let isDirectory = false
    try {
      isDirectory = statSync(path).isDirectory()
    } catch {
      continue
    }
    if (!isDirectory) continue
    let note = ''
    try {
      note = readdirSync(path).length > 0 ? 'has contents' : 'empty'
    } catch {
      continue
    }
    found.push({ name, path, note })
  }
  return found
}

function indexPage(): string {
  const rows = entries()
    .map(
      (entry) => `<li>
        <a href="/card?path=${encodeURIComponent(entry.path)}">${esc(entry.name)}</a>
        <span>${esc(entry.note)}</span>
      </li>`,
    )
    .join('')

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Dangle manager</title>
<style>
  body { margin: 0; padding: 40px; background: #f3f2ee; color: #111; font-family: system-ui, sans-serif; }
  h1 { font-family: 'Arial Narrow', Arial, sans-serif; letter-spacing: 6px; font-size: 20px; margin: 0 0 4px; }
  p { color: #5f5e5a; font-size: 13px; margin: 0 0 28px; }
  ul { list-style: none; padding: 0; margin: 0; max-width: 760px; }
  li { display: flex; gap: 16px; align-items: baseline; padding: 11px 0; border-bottom: 1px solid #d6d4ce; }
  a { color: #111; text-decoration: none; font-weight: 700; border-bottom: 2px solid #111; }
  a:hover { background: #f1e7a6; }
  span { color: #8d8b85; font-size: 12px; }
  code { font-family: ui-monospace, Menlo, monospace; font-size: 12px; color: #5f5e5a; }
</style></head>
<body>
  <h1>DANGLE</h1>
  <p>${rows.length} director${rows.length === 1 ? 'y' : 'ies'} under <code>${esc(ROOT)}</code>. Each card is drawn from the directory when you open it.</p>
  <ul>${rows || '<li><span>nothing to read here</span></li>'}</ul>
</body></html>`
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  const send = (status: number, type: string, body: string) => {
    response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' })
    response.end(body)
  }

  if (url.pathname === '/health') {
    send(200, 'application/json', JSON.stringify({ ok: true, root: ROOT, entries: entries().length }))
    return
  }

  if (url.pathname === '/') {
    send(200, 'text/html', indexPage())
    return
  }

  if (url.pathname === '/card' || url.pathname === '/card.json' || url.pathname === '/card.svg') {
    const requested = url.searchParams.get('path')
    if (!requested) {
      send(400, 'text/plain', 'missing ?path=')
      return
    }
    const target = resolve(requested)
    if (!insideRoot(target)) {
      send(403, 'text/plain', `outside the manager root: ${ROOT}`)
      return
    }
    try {
      const evidence = collect(target)
      const reading = read(evidence)
      if (url.pathname === '/card.json') {
        send(200, 'application/json', JSON.stringify({ reading, evidence }, null, 2))
      } else if (url.pathname === '/card.svg') {
        send(200, 'image/svg+xml', renderCard(evidence, reading))
      } else {
        send(200, 'text/html', renderReport(evidence, reading))
      }
    } catch (error) {
      send(400, 'text/plain', error instanceof Error ? error.message : 'could not read that directory')
    }
    return
  }

  send(404, 'text/plain', 'no such route')
})

server.listen(PORT, '0.0.0.0', () => {
  process.stderr.write(`dangle manager listening on http://0.0.0.0:${PORT} root=${ROOT}\n`)
})
