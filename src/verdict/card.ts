import type { Evidence, Reading } from './types.ts'

/*
  The card is drawn from the reading. The head tilt, the tally heights, the
  strips behind the verdict letters and the ledger rows all come out of
  measurements, so two repositories never produce the same card.

  Bad readings do not get a second template: they get the same card handled
  worse. A low score and thin evidence drive `chaos`, which widens the frame,
  throws the verdict letters apart, leans the ledger and the bars, and drags
  scratches across the whole thing. Good repositories stay tidy.
*/

const INK = '#111111'
const PAPER = '#f3f2ee'
const PAPER_2 = '#e9e7e1'
const GRAPHITE = '#5f5e5a'
const PENCIL = '#8d8b85'

const W = 560
const H = 980
const CX = W / 2

const STAGE_FLOOR = 168
/* Below the stamp row: at 205 the limb struck through the score line. */
const BAR_Y = 228
const VERDICT_Y = 600
const WEEK_BASE = 656
const LEDGER_TOP = 700
const LEDGER_ROW = 17
const FOOTER_RULE = 922
/* Rows may lean and sag, but they cannot land on the footer or on each other. */
const LEDGER_MIN_GAP = 13
const LEDGER_FLOOR = FOOTER_RULE - 6

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** FNV-1a. Deterministic, so a repository always draws the same card. */
function hash(value: string): number {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function jitter(seed: string, spread: number): number {
  return (hash(seed) % (spread * 2 + 1)) - spread
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/** A deterministic float in [-amount, amount], so the mess is still a function of the repository. */
function wobble(seed: string, amount: number): number {
  return (hash(seed) / 0xffffffff) * 2 * amount - amount
}

export function chaosOf(reading: Pick<Reading, 'score' | 'confidence'>): number {
  const score = clamp(-reading.score / 16, 0, 1) * 0.75
  const doubt = clamp((1 - reading.confidence) / 0.6, 0, 1) * 0.45
  return Number(clamp(score + doubt, 0, 1).toFixed(3))
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 3))}...`
}

function wrap(value: string, max: number, maxLines: number): string[] {
  const words = value.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (candidate.length <= max) {
      line = candidate
    } else {
      if (line) lines.push(line)
      line = word
      if (lines.length === maxLines) break
    }
  }
  if (line && lines.length < maxLines) lines.push(line)
  return lines.length ? lines : [value]
}

function signed(weight: number): string {
  return weight > 0 ? `+${weight}` : String(weight)
}

/*
  The limb sits at y=0 and the figure hangs off it head first. The bound foot
  is one stroke that rides up over the limb and back down the far side; there
  is no ankle knot to draw. The free leg is a loose curve, the arms a fold,
  and the head swings by the score.
*/
function figureMarkup(tilt: number, chaos: number): string {
  const bag = 1.4 + chaos * 2.4
  return `
    <path d="M2 74 C-2 64 -8 54 -9 44 C-10 32 -7 18 -6 8 C-5 -6 10 -8 13 9" />
    <path d="M2 74 C10 80 17 84 20 92 C22 99 26 106 30 112" />
    <path d="M2 74 C1 90 -1 106 0 122 L0 148" />
    <path d="M-4 121 C-14 117 -18 110 -16 102" />
    <path d="M4 121 C14 117 18 110 16 102" />
    <g transform="rotate(${tilt} 0 170)">
      <circle cx="0" cy="170" r="22" fill="${PAPER}" />
      <path d="M-14 162 C-9 161 -3 161 -1 163" />
      <path d="M3 161 C7 160 12 160 15 162" />
      <path d="M-13 168 C-9 ${(170 + bag).toFixed(1)} -4 ${(170 + bag).toFixed(1)} -1 168" />
      <path d="M3 167 C7 ${(169 + bag).toFixed(1)} 11 ${(169 + bag).toFixed(1)} 14 167" />
      <path d="M-14 182 C-5 175 6 176 15 170" stroke-width="1.5" />
    </g>
  `
}

function verdictMarkup(reading: Reading, seed: string, chaos: number): string {
  const word = reading.orientation === 'upright' ? 'NOT YET.' : 'NO.'
  const size = word.length > 5 ? 42 : 56
  const cell = size * 0.64
  const total = word.length * cell
  let x = CX - total / 2 + cell / 2
  const strips: string[] = []
  for (let i = 0; i < word.length; i++) {
    const character = word[i] ?? ''
    const rotate = Math.round(jitter(`${seed}:${i}`, 6) * (1 + chaos * 4))
    if (character.trim().length > 0) {
      const height = size * 0.94
      const top = VERDICT_Y - height
      const mid = VERDICT_Y - height / 2
      const fill = i % 3 === 0 ? PAPER_2 : i % 3 === 1 ? '#f7f5ef' : PAPER
      const dx = wobble(`${seed}:${i}:dx`, chaos * 13)
      const dy = wobble(`${seed}:${i}:dy`, chaos * 22)
      const move = `translate(${dx.toFixed(1)} ${dy.toFixed(1)})`
      strips.push(
        `<rect x="${(x - cell / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cell.toFixed(1)}" height="${height.toFixed(1)}" fill="${fill}" stroke="${INK}" stroke-width="1" transform="rotate(${rotate} ${x.toFixed(1)} ${mid.toFixed(1)}) ${move}" />`,
      )
      strips.push(
        `<text class="display" x="${x.toFixed(1)}" y="${(VERDICT_Y - size * 0.22).toFixed(1)}" font-size="${size}" text-anchor="middle" fill="${INK}" transform="rotate(${rotate} ${x.toFixed(1)} ${mid.toFixed(1)}) ${move}">${esc(character)}</text>`,
      )
    }
    x += cell
  }
  const flip = reading.orientation === 'reversed' ? `rotate(180 ${CX} ${VERDICT_Y - size / 2})` : ''
  return `<g transform="${flip}">${strips.join('')}</g>`
}

function weeklyMarkup(evidence: Evidence, seed: string, chaos: number): string {
  const weeks = evidence.git?.weekly ?? []
  if (weeks.length === 0) {
    return `<text class="mono" x="${CX}" y="${WEEK_BASE - 12}" font-size="10" text-anchor="middle" fill="${PENCIL}">no git history to chart</text>`
  }
  const peak = Math.max(1, ...weeks.map((w) => w.commits))
  const barWidth = 14
  const gap = 8
  const width = weeks.length * barWidth + (weeks.length - 1) * gap
  const start = CX - width / 2 + 40
  const bars = weeks.map((week, index) => {
    const height = week.commits === 0 ? 2 : Math.max(4, (week.commits / peak) * 30)
    const x = start + index * (barWidth + gap)
    const fill = week.commits === 0 ? 'none' : INK
    const opacity = week.commits === 0 ? 0.25 : 1
    const lean = wobble(`${seed}:bar:${index}`, chaos * 16)
    return `<rect x="${x.toFixed(1)}" y="${(WEEK_BASE - height).toFixed(1)}" width="${barWidth}" height="${height.toFixed(1)}" fill="${fill}" fill-opacity="${opacity}" stroke="${INK}" stroke-width="1" transform="rotate(${lean.toFixed(1)} ${(x + barWidth / 2).toFixed(1)} ${WEEK_BASE})" />`
  })
  return `
    <text class="mono" x="44" y="${WEEK_BASE - 4}" font-size="9" letter-spacing="2" fill="${PENCIL}">12 WEEKS</text>
    <line x1="44" y1="${WEEK_BASE}" x2="${W - 44}" y2="${(WEEK_BASE + wobble(`${seed}:floor`, chaos * 5)).toFixed(1)}" stroke="${INK}" stroke-width="1" stroke-opacity="0.4" />
    ${bars.join('')}
    <text class="mono" x="${W - 44}" y="${WEEK_BASE - 4}" font-size="9" text-anchor="end" fill="${PENCIL}">PEAK ${peak}</text>
  `
}

function ledgerMarkup(reading: Reading, seed: string, chaos: number): string {
  const rows = [...reading.signals]
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
    .slice(0, 12)

  const head = `
    <text class="mono" x="44" y="${LEDGER_TOP}" font-size="9" letter-spacing="2" fill="${PENCIL}">THE LEDGER</text>
    <text class="mono" x="${W - 44}" y="${LEDGER_TOP}" font-size="9" text-anchor="end" fill="${PENCIL}">${reading.signals.length} SIGNALS READ</text>
  `

  let previous = Number.NEGATIVE_INFINITY
  const body = rows.map((signal, index) => {
    const sag = wobble(`${seed}:row:${index}`, chaos * 11)
    const shove = wobble(`${seed}:shove:${index}`, chaos * 14)
    const skew = wobble(`${seed}:skew:${index}`, chaos * 4)
    /*
      The sag is wear; the pile-up was a bug. At full chaos a row could cross the
      one above it and the last rows landed on the footer rule, so a row keeps its
      lean but is pushed clear of its neighbour and stopped above the footer.
    */
    const leaned = LEDGER_TOP + 24 + index * LEDGER_ROW + sag
    const y = Math.min(Math.max(leaned, previous + LEDGER_MIN_GAP), LEDGER_FLOOR)
    previous = y
    const x0 = 44 + shove
    const x1 = 82 + shove * 0.6 + chaos * 4
    const x2 = 186 + shove * 0.3 + chaos * 10
    const tone = signal.weight > 0 ? INK : signal.weight < 0 ? '#7a2a20' : GRAPHITE
    const turn = `transform="rotate(${skew.toFixed(1)} ${x0.toFixed(1)} ${y.toFixed(1)})"`
    return `
      <text class="mono" x="${x0.toFixed(1)}" y="${y.toFixed(1)}" font-size="11" fill="${tone}" ${turn}>${esc(signed(signal.weight))}</text>
      <text class="mono" x="${x1.toFixed(1)}" y="${y.toFixed(1)}" font-size="11" fill="${GRAPHITE}" ${turn}>${esc(truncate(signal.label, 12))}</text>
      <text class="mono" x="${x2.toFixed(1)}" y="${y.toFixed(1)}" font-size="11" fill="${INK}">${esc(truncate(signal.measured, 47))}</text>
    `
  })

  return head + body.join('')
}

/*
  Damage, not dust. These used to be short hairlines dropped at random inside
  the frame, which read as something on the lens rather than something on the
  card. What says a card has been handled is the shape of the wear:

    - creases that run edge to edge, so they are a fold in the card and not a
      mark on top of it, each with a pale ridge beside it where paper catches
      light along the fold;
    - chips missing from the border, because that is where a card actually
      wears, and they break the frame line instead of floating near it;
    - scuffs, a cluster of short parallel strokes in one direction, the way an
      abrasion looks rather than one lonely scratch.

  Nothing here carries a number; it is the card falling apart. Every mark stays
  inside the frame rect so it cannot read as a stray line off the card.
*/
function chaosMarkup(seed: string, chaos: number): string {
  if (chaos < 0.1) return ''
  const left = 16
  const right = W - 16
  const top = 16
  const bottom = H - 16
  const marks: string[] = []

  const creases = chaos > 0.72 ? 3 : chaos > 0.45 ? 2 : 1
  for (let i = 0; i < creases; i++) {
    const fromLeft = i % 2 === 0
    const y0 = top + 90 + (hash(`${seed}:crease-y:${i}`) % (H - 220))
    const drift = wobble(`${seed}:crease-a:${i}`, 60 + chaos * 90)
    const bend = wobble(`${seed}:crease-b:${i}`, 8 + chaos * 10)
    const d = `M${fromLeft ? left : right} ${y0.toFixed(0)} Q${CX} ${(y0 + drift / 2 + bend).toFixed(0)} ${fromLeft ? right : left} ${(y0 + drift).toFixed(0)}`
    marks.push(`<path d="${d}" stroke-opacity="${(0.10 + chaos * 0.22).toFixed(2)}" stroke-width="1.2" />`)
    marks.push(
      `<path d="${d}" transform="translate(1.7 -1.3)" stroke="${PAPER}" stroke-opacity="${(0.45 + chaos * 0.4).toFixed(2)}" stroke-width="1.2" />`,
    )
  }

  const chips = Math.round(chaos * 6)
  for (let i = 0; i < chips; i++) {
    const edge = hash(`${seed}:chip-e:${i}`) % 4
    const size = 5 + (hash(`${seed}:chip-s:${i}`) % Math.round(5 + chaos * 10))
    const along =
      edge === 0 || edge === 2
        ? left + 30 + (hash(`${seed}:chip-a:${i}`) % (W - 100))
        : top + 30 + (hash(`${seed}:chip-a:${i}`) % (H - 100))
    const notch =
      edge === 0
        ? `M${along} ${top - 2} L${along + size} ${top - 2} L${along + size / 2} ${top + size * 0.9} Z`
        : edge === 2
          ? `M${along} ${bottom + 2} L${along + size} ${bottom + 2} L${along + size / 2} ${bottom - size * 0.9} Z`
          : edge === 1
            ? `M${right + 2} ${along} L${right + 2} ${along + size} L${right - size * 0.9} ${along + size / 2} Z`
            : `M${left - 2} ${along} L${left - 2} ${along + size} L${left + size * 0.9} ${along + size / 2} Z`
    marks.push(`<path d="${notch}" fill="${PAPER}" stroke="none" />`)
    marks.push(`<path d="${notch}" fill="none" stroke-opacity="${(0.35 + chaos * 0.35).toFixed(2)}" stroke-width="1" />`)
  }

  const clusters = Math.round(chaos * 4)
  for (let c = 0; c < clusters; c++) {
    const cx = left + 50 + (hash(`${seed}:scuff-x:${c}`) % (W - 140))
    const cy = top + 110 + (hash(`${seed}:scuff-y:${c}`) % (H - 240))
    const angle = (wobble(`${seed}:scuff-a:${c}`, 32) * Math.PI) / 180
    const strokes = 3 + (hash(`${seed}:scuff-n:${c}`) % 4)
    for (let s = 0; s < strokes; s++) {
      const ox = wobble(`${seed}:scuff-ox:${c}:${s}`, 13)
      const oy = wobble(`${seed}:scuff-oy:${c}:${s}`, 7)
      const length = 8 + (hash(`${seed}:scuff-l:${c}:${s}`) % 12)
      marks.push(
        `<path d="M${(cx + ox).toFixed(0)} ${(cy + oy).toFixed(0)} l${(Math.cos(angle) * length).toFixed(1)} ${(Math.sin(angle) * length).toFixed(1)}" stroke-opacity="${(0.16 + chaos * 0.3).toFixed(2)}" stroke-width="0.9" />`,
      )
    }
  }

  return `<g class="chaos" filter="url(#rough)" fill="none" stroke="${INK}" stroke-linecap="round">${marks.join('')}</g>`
}

export function renderCard(evidence: Evidence, reading: Reading): string {
  const seed = `${evidence.target.resolvedPath}:${reading.score}`
  const nameLines = wrap(evidence.target.name.toUpperCase(), 22, 2)
  const tilt = Math.round(clamp(reading.score * -2.5, -15, 15))
  const chaos = chaosOf(reading)
  const attach = BAR_Y
  const flip = reading.orientation === 'reversed' ? `rotate(180 ${CX} 380)` : ''
  const stamp = reading.orientation === 'upright' ? 'UPRIGHT' : 'REVERSED'
  const confidence = Math.round(reading.confidence * 100)
  const hazards = evidence.hazards.length
  const risk =
    reading.risk === 'clear'
      ? 'NO HAZARDS'
      : `${hazards} HAZARD${hazards === 1 ? '' : 'S'} - ${reading.risk.toUpperCase()}`
  const swing = wobble(`${seed}:swing`, chaos * 10)
  const frameTilt = wobble(`${seed}:frame`, chaos * 2.6)
  const stampTilt = wobble(`${seed}:stamp`, chaos * 7)

  const nameText = nameLines
    .map(
      (line, index) =>
        `<text class="display" x="44" y="${(96 + index * 38).toFixed(1)}" font-size="34" letter-spacing="1" fill="${INK}">${esc(line)}</text>`,
    )
    .join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Dangle: ${esc(reading.verdict)} ${esc(evidence.target.name)}">
  <style>
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .display { font-family: 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif; font-weight: 700; }
  </style>
  <defs>
    <filter id="rough" x="-12%" y="-12%" width="124%" height="124%">
      <feTurbulence type="fractalNoise" baseFrequency="${(0.017 + chaos * 0.055).toFixed(4)}" numOctaves="2" seed="${hash(seed) % 97}" result="noise" />
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="${(2.1 + chaos * 11).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" />
    </filter>
    <filter id="wobble" x="-12%" y="-12%" width="124%" height="124%">
      <feTurbulence type="fractalNoise" baseFrequency="0.019" numOctaves="2" seed="${hash(seed) % 97}" result="wobble" />
      <feDisplacementMap in="SourceGraphic" in2="wobble" scale="2.2" xChannelSelector="R" yChannelSelector="G" />
    </filter>
    <pattern id="grain" width="7" height="7" patternUnits="userSpaceOnUse">
      <circle cx="1.2" cy="1.2" r="0.9" fill="${INK}" fill-opacity="${(0.055 + chaos * 0.11).toFixed(3)}" />
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="${PAPER}" />
  <rect width="${W}" height="${H}" fill="url(#grain)" />
  <g filter="url(#rough)" fill="none" stroke="${INK}">
    <rect x="16" y="16" width="${W - 32}" height="${H - 32}" stroke-width="2.6" transform="rotate(${frameTilt.toFixed(2)} ${CX} ${H / 2})" />
    <rect x="26" y="26" width="${W - 52}" height="${H - 52}" stroke-width="1.1" stroke-opacity="0.5" transform="rotate(${(-frameTilt * 1.6).toFixed(2)} ${CX} ${H / 2})" />
  </g>

  <text class="mono" x="44" y="58" font-size="11" letter-spacing="6" fill="${INK}">DANGLE</text>
  <text class="mono" x="${W - 44}" y="58" font-size="8.5" letter-spacing="1.5" text-anchor="end" fill="${PENCIL}">NO. - A VERDICT, FREE OF CHARGE</text>

  ${nameText}
  <line x1="44" y1="${STAGE_FLOOR}" x2="${W - 44}" y2="${STAGE_FLOOR}" stroke="${INK}" stroke-width="1" stroke-opacity="0.35" />
  <text class="mono" x="44" y="${STAGE_FLOOR + 18}" font-size="9" letter-spacing="1.6" fill="${PENCIL}" transform="rotate(${stampTilt.toFixed(1)} 44 ${STAGE_FLOOR + 18})">${stamp} - SCORE ${esc(signed(reading.score))} - ${confidence}% CONFIDENCE</text>
  <text class="mono" x="${W - 44}" y="${STAGE_FLOOR + 18}" font-size="9" letter-spacing="1.2" text-anchor="end" fill="${reading.risk === 'clear' ? PENCIL : '#7a2a20'}">${esc(risk)}</text>

  <g class="mono" fill="${GRAPHITE}">
    <g transform="${flip}">
      <g filter="url(#rough)">
        <path d="M${CX - 132} ${BAR_Y} C${CX - 62} ${BAR_Y - 7} ${CX + 62} ${BAR_Y + 5} ${CX + 132} ${BAR_Y}" stroke="${INK}" stroke-width="3.4" fill="none" stroke-linecap="round" />
        <path d="M${CX - 74} ${BAR_Y - 4} L${CX - 92} ${BAR_Y - 22} M${CX + 58} ${BAR_Y + 4} L${CX + 78} ${BAR_Y - 12}" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round" />
      </g>
      <g filter="url(#wobble)" transform="translate(${CX} ${attach}) scale(1.35) rotate(${swing.toFixed(1)})" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round">
        ${figureMarkup(tilt, chaos)}
      </g>
    </g>
  </g>

  ${verdictMarkup(reading, seed, chaos)}
  ${weeklyMarkup(evidence, seed, chaos)}
  ${ledgerMarkup(reading, seed, chaos)}
  ${chaosMarkup(seed, chaos)}

  <line x1="44" y1="${FOOTER_RULE}" x2="${W - 44}" y2="${FOOTER_RULE}" stroke="${INK}" stroke-width="1" stroke-opacity="0.35" />
  <text class="mono" x="44" y="936" font-size="9" fill="${GRAPHITE}">${esc(truncate(evidence.target.resolvedPath, 78))}</text>
  <text class="mono" x="${W - 44}" y="936" font-size="9" text-anchor="end" fill="${PENCIL}">${esc(reading.measuredAt.slice(0, 19))}Z</text>
  <text class="mono" x="44" y="952" font-size="9" fill="${PENCIL}">${esc(evidence.env.platform)}/${esc(evidence.env.arch)} - ${esc(evidence.env.runtime)}</text>
</svg>`
}

export function renderReport(evidence: Evidence, reading: Reading): string {
  const card = renderCard(evidence, reading)
  const rows = reading.signals
    .map(
      (signal) => `<tr>
        <td class="w">${esc(signed(signal.weight))}</td>
        <td class="l">${esc(signal.label)}</td>
        <td>${esc(signal.measured)}</td>
      </tr>`,
    )
    .join('')
  const payload = esc(JSON.stringify({ reading, evidence }, null, 2))

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Dangle - ${esc(evidence.target.name)}</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #ffffff; color: #111111; font-family: 'Nunito', ui-sans-serif, system-ui, sans-serif; }
  main { display: flex; flex-wrap: wrap; gap: 40px; padding: 40px; align-items: flex-start; }
  .card { flex: 0 0 auto; box-shadow: 0 5px 0 0 #111111; border: 2px solid #111111; background: #f3f2ee; line-height: 0; }
  .card svg { display: block; max-width: 100%; height: auto; }
  .read { flex: 1 1 380px; min-width: 320px; max-width: 720px; }
  h1 { font-family: 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif; font-size: 40px; margin: 0 0 6px; letter-spacing: 0.5px; }
  .verdict { font-family: 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif; font-size: 26px; margin: 0 0 18px; }
  .headline { font-size: 17px; line-height: 1.55; margin: 0 0 26px; }
  table { border-collapse: collapse; width: 100%; font-size: 14px; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid #d6d4ce; vertical-align: top; }
  th { font-size: 10px; letter-spacing: 0.16em; color: #8d8b85; text-transform: uppercase; border-bottom-color: #111111; }
  td.w { width: 56px; font-variant-numeric: tabular-nums; }
  td.l { width: 120px; color: #5f5e5a; }
  details { margin-top: 28px; }
  summary { cursor: pointer; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: #5f5e5a; }
  pre { overflow: auto; background: #f3f2ee; border: 1px solid #d6d4ce; padding: 16px; font-size: 12px; line-height: 1.5; }
  .meta { font-size: 12px; color: #8d8b85; margin-top: 22px; }
</style>
</head>
<body>
<main>
  <div class="card">${card}</div>
  <div class="read">
    <h1>${esc(evidence.target.name)}</h1>
    <p class="verdict">${esc(reading.verdict)} &nbsp;/&nbsp; ${reading.orientation} &nbsp;/&nbsp; score ${esc(signed(reading.score))} &nbsp;/&nbsp; ${Math.round(reading.confidence * 100)}% confidence</p>
    <p class="headline">${esc(reading.headline)}</p>
    <table>
      <thead><tr><th>Weight</th><th>Signal</th><th>Measurement</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <details>
      <summary>Payload</summary>
      <pre>${payload}</pre>
    </details>
    <p class="meta">${esc(evidence.target.resolvedPath)} &middot; ${esc(evidence.env.platform)}/${esc(evidence.env.arch)} &middot; ${esc(evidence.env.runtime)} &middot; measured ${esc(reading.measuredAt)}</p>
  </div>
</main>
</body>
</html>`
}
