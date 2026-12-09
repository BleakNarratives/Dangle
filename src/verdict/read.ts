import type { Evidence, Reading, Signal } from './types.ts'
import { SIGNAL_SLOTS, computeSignals } from './signals.ts'

/*
  The reading is a sum. "No." has to be paid for with evidence against the
  repository; a tie stays upright, and that tie-break is the only rule here
  that is not arithmetic.
*/

export const CARD_NAME = 'Dangle' as const

function strongest(signals: Signal[], direction: 'against' | 'for'): Signal | null {
  const pool =
    direction === 'against' ? signals.filter((s) => s.weight < 0) : signals.filter((s) => s.weight > 0)
  if (pool.length === 0) return null
  return pool.reduce((best, s) => (Math.abs(s.weight) > Math.abs(best.weight) ? s : best))
}

export function read(evidence: Evidence, now = Date.now()): Reading {
  const signals = computeSignals(evidence, now)
  const score = signals.reduce((sum, s) => sum + s.weight, 0)
  const orientation = score >= 0 ? 'upright' : 'reversed'
  const verdict = orientation === 'upright' ? 'Not yet.' : 'No.'

  const risk = evidence.hazards.some((h) => h.severity === 'high')
    ? 'danger'
    : evidence.hazards.length > 0
      ? 'caution'
      : 'clear'

  /*
    Coverage says how much of the card was looked at; agreement says whether it
    pointed one way. Counting filled slots alone let eight signals that cancel
    each other out read as a confident verdict, so both terms are in the number.
  */
  const total = signals.reduce((sum, signal) => sum + Math.abs(signal.weight), 0)
  const agreement = total === 0 ? 0 : Math.abs(score) / total
  const coverage = Math.min(1, signals.length / SIGNAL_SLOTS)
  const confidence = Number((coverage * (0.4 + 0.6 * agreement)).toFixed(3))

  const against = strongest(signals, 'against')
  const stand = strongest(signals, 'for')
  const name = evidence.target.name

  const reasons: string[] = []
  if (against) reasons.push(against.measured)
  if (stand) reasons.push(stand.measured)
  if (reasons.length === 0) reasons.push('nothing measurable in the directory')

  return {
    card: CARD_NAME,
    orientation,
    verdict,
    score,
    confidence,
    signals,
    risk,
    headline: `${verdict} ${name}, on ${reasons.join('; ')}.`,
    measuredAt: new Date(now).toISOString(),
  }
}
