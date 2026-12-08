import { Hono } from 'hono'

import { renderCard } from '../verdict/card'
import { ForgeError, collectGithub, parseRepo } from '../verdict/github'
import { read } from '../verdict/read'

// The Worker in front of the static site. `/api/read` draws the card on a
// public repository: the evidence comes from the forge, the reading is computed
// here, and the card is rendered here so the browser never assembles it.
type Env = { ASSETS: Fetcher; GITHUB_TOKEN?: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const OUTLETS = ['press', 'creator', 'festival', 'other'] as const

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

app.get('/api/read', async (c) => {
  const repo = c.req.query('repo') ?? ''
  if (!parseRepo(repo)) return c.json({ error: 'Name a repository as owner/name.' }, 400)
  try {
    const evidence = await collectGithub(repo, c.env.GITHUB_TOKEN)
    const reading = read(evidence)
    c.header('cache-control', 'public, max-age=300')
    return c.json({ reading, evidence, card: renderCard(evidence, reading) })
  } catch (error) {
    if (error instanceof ForgeError) {
      return c.json({ error: error.message }, error.status === 404 ? 404 : 502)
    }
    return c.json({ error: error instanceof Error ? error.message : 'Could not read that repository.' }, 500)
  }
})

app.post('/api/press-request', async (c) => {
  let body: Record<string, unknown> = {}
  try {
    const json = await c.req.json()
    if (json && typeof json === 'object') body = json as Record<string, unknown>
  } catch {
    return c.json({ error: 'Send the form as JSON.' }, 400)
  }
  const fields: Record<string, string> = {}
  const name = String(body.name ?? '').trim()
  const email = String(body.email ?? '').trim()
  const outlet = String(body.outlet ?? '')
  const kind = String(body.kind ?? '')
  if (name.length < 2) fields.name = 'Tell us your name.'
  if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email address.'
  if (outlet.trim().length < 2) fields.outlet = 'Where will you cover the game?'
  if (!OUTLETS.includes(kind as (typeof OUTLETS)[number])) fields.kind = 'Pick what you do.'
  if (Object.keys(fields).length) return c.json({ error: 'Check the highlighted fields.', fields }, 400)
  const ref = 'LOB-' + crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()
  return c.json({ ok: true, ref })
})

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
