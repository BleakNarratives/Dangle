import { useCallback, useEffect, useRef, useState } from 'react'

import type { Evidence, Reading } from '../verdict/types'

/*
  The manager. The card lives in the corner as a dropdown, the way the app
  surfaces a reading on demand rather than sending you to another page. The
  reading is computed server-side by /api/read, so the browser only renders the
  payload it is handed.
*/

type Result = { reading: Reading; evidence: Evidence; card: string }
type Status = { kind: 'idle' | 'loading' | 'error'; message?: string }

function signed(weight: number): string {
  return weight > 0 ? `+${weight}` : String(weight)
}

export function Manager() {
  const [open, setOpen] = useState(false)
  const [repo, setRepo] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        toggle.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const draw = useCallback(async (value: string) => {
    const target = value.trim()
    if (!target) {
      setStatus({ kind: 'error', message: 'Name a repository as owner/name.' })
      return
    }
    setStatus({ kind: 'loading' })
    try {
      const response = await fetch(`/api/read?repo=${encodeURIComponent(target)}`)
      const body = (await response.json()) as Result & { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'The reader refused that repository.')
      setResult({ reading: body.reading, evidence: body.evidence, card: body.card })
      setStatus({ kind: 'idle' })
      setOpen(false)
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Could not read that repository.' })
    }
  }, [])

  return (
    <div className="relative min-h-svh bg-page text-ink">
      <header className="relative z-20 flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <span className="font-display text-[1.375rem] tracking-[0.34em]">DANGLE</span>
        <button
          ref={toggle}
          type="button"
          aria-expanded={open}
          aria-controls="dangle-panel"
          onClick={() => setOpen((value) => !value)}
          className="round flex items-center gap-3 rounded-full border-2 border-ink bg-card px-4 py-2 text-left shadow-[var(--shadow-offset-sm)] transition-transform duration-[var(--duration-fast)] active:translate-y-px"
        >
          <span className="font-display text-[1.5rem] leading-none">No.</span>
          <span className="hidden text-[0.6875rem] font-extrabold tracking-[0.14em] text-graphite uppercase sm:inline">
            a verdict, free of charge
          </span>
        </button>
      </header>

      {open && (
        <div
          id="dangle-panel"
          role="dialog"
          aria-label="Draw the card on a repository"
          className="absolute top-[68px] right-4 z-40 w-[min(430px,calc(100vw-2rem))] rounded-[var(--radius-lg)] border-[2.5px] border-ink bg-card p-5 shadow-[var(--shadow-offset)] sm:right-8"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void draw(repo)
            }}
            className="flex flex-col gap-3"
          >
            <label htmlFor="repo" className="text-[0.6875rem] font-extrabold tracking-[0.14em] text-graphite uppercase">
              Repository
            </label>
            <div className="flex gap-2">
              <input
                id="repo"
                name="repo"
                value={repo}
                onChange={(event) => setRepo(event.target.value)}
                placeholder="owner/name"
                autoComplete="off"
                spellCheck={false}
                aria-describedby="repo-hint"
                aria-invalid={status.kind === 'error'}
                className="round h-11 min-w-0 flex-1 rounded-full border-2 border-ink bg-page px-4 font-mono text-[0.9375rem] focus:outline-none"
              />
              <button
                type="submit"
                disabled={status.kind === 'loading'}
                className="round inline-flex h-11 items-center rounded-full border-2 border-ink bg-ink px-5 text-[0.875rem] font-extrabold text-white disabled:opacity-50"
              >
                {status.kind === 'loading' ? 'Reading' : 'Draw'}
              </button>
            </div>
            <p id="repo-hint" className="text-[0.8125rem] leading-snug text-graphite">
              {status.kind === 'error'
                ? status.message
                : 'Any public repository. The reading is measured on the forge side, so nothing is uploaded from this browser.'}
            </p>
          </form>
        </div>
      )}

      <main className="mx-auto grid w-full max-w-[1180px] gap-10 px-5 pt-4 pb-16 sm:px-8 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] lg:items-start">
        <div>
          {result ? (
            <div
              className="max-w-full overflow-hidden rounded-[var(--radius-md)] border-2 border-ink bg-paper shadow-[var(--shadow-offset)] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
              // Rendering the card the server produced; every measured value in it is escaped at the source.
              dangerouslySetInnerHTML={{ __html: result.card }}
            />
          ) : (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-4 rounded-[var(--radius-lg)] border-2 border-dashed border-pencil bg-paper px-8 text-center">
              <p className="font-display text-[2rem] leading-none">Nothing drawn yet.</p>
              <p className="max-w-sm text-[0.9375rem] leading-relaxed text-graphite">
                The corner holds a card for any public repository. Open it, name one, and the reading is measured and
                drawn on the spot.
              </p>
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="round inline-flex h-11 items-center rounded-full border-2 border-ink bg-card px-5 text-[0.875rem] font-extrabold shadow-[var(--shadow-offset-sm)]"
              >
                Draw the card
              </button>
            </div>
          )}
          {result && (
            <p className="mt-3 font-mono text-[0.75rem] text-pencil">
              {result.evidence.target.resolvedPath} · measured {result.reading.measuredAt.slice(0, 19)}Z
            </p>
          )}
        </div>

        <section className="min-w-0">
          {result ? (
            <>
              <h1 className="font-display text-[3rem] leading-[0.92] font-black break-all sm:text-[3.5rem]">
                {result.evidence.target.name}
              </h1>
              <p className="mt-3 font-display text-[1.5rem]">
                {result.reading.verdict}{' '}
                <span className="text-graphite">
                  / {result.reading.orientation} / score {signed(result.reading.score)} /{' '}
                  {Math.round(result.reading.confidence * 100)}% confidence
                </span>
              </p>
              <p className="mt-4 max-w-xl text-[1.0625rem] leading-relaxed">{result.reading.headline}</p>
              {result.evidence.hazards.length > 0 ? (
                <div className="mt-6 rounded-[var(--radius-md)] border-2 border-alert p-4">
                  <p className="text-[0.625rem] font-extrabold tracking-[0.16em] text-alert uppercase">
                    {result.evidence.hazards.length} hazard{result.evidence.hazards.length === 1 ? '' : 's'} — what it does
                    when you run it
                  </p>
                  <ul className="mt-2 space-y-1">
                    {result.evidence.hazards.map((hazard) => (
                      <li key={`${hazard.id}:${hazard.measured}`} className="flex gap-2 text-[0.875rem] leading-snug">
                        <span className="w-14 shrink-0 pt-px font-mono text-[0.625rem] tracking-[0.1em] text-alert uppercase">
                          {hazard.severity}
                        </span>
                        <span>
                          <span className="font-extrabold">{hazard.label}</span>{' '}
                          <span className="text-graphite">— {hazard.measured}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="mt-6 font-mono text-[0.8125rem] text-graphite">
                  No hazards: nothing runs on install, no keys committed, no opaque binaries.
                </p>
              )}
              <table className="mt-8 w-full border-collapse text-[0.875rem]">
                <thead>
                  <tr>
                    <th className="border-b-2 border-ink py-2 pr-3 text-left text-[0.625rem] tracking-[0.16em] text-pencil uppercase">
                      Weight
                    </th>
                    <th className="border-b-2 border-ink py-2 pr-3 text-left text-[0.625rem] tracking-[0.16em] text-pencil uppercase">
                      Signal
                    </th>
                    <th className="border-b-2 border-ink py-2 text-left text-[0.625rem] tracking-[0.16em] text-pencil uppercase">
                      Measurement
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.reading.signals.map((signal) => (
                    <tr key={signal.id} className="border-b border-smudge align-top">
                      <td className="w-14 py-2 pr-3 font-mono tabular-nums">{signed(signal.weight)}</td>
                      <td className="w-28 py-2 pr-3 font-mono text-graphite">{signal.label}</td>
                      <td className="py-2">{signal.measured}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <>
              <h1 className="font-display text-[2.75rem] leading-[0.95] font-black sm:text-[3.5rem]">
                A card, drawn on a repository.
              </h1>
              <p className="mt-5 max-w-xl text-[1.0625rem] leading-relaxed text-graphite">
                One card, two ways up. Every weight in the ledger is a threshold on something measured — commits in a
                window, how much of the source arrived after the first import, whether anything can be checked
                automatically. Nothing here is stored, so a reading is only ever as current as the moment you asked.
              </p>
              {status.kind === 'error' && <p className="mt-6 font-mono text-[0.875rem] text-alert">{status.message}</p>}
            </>
          )}
        </section>
      </main>
    </div>
  )
}
