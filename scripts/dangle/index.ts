import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { renderCard, renderReport } from '../../src/verdict/card.ts'
import { read } from '../../src/verdict/read.ts'
import { collect } from './collect.ts'

/*
  Draw the card on a directory. The reading is computed from the directory every
  time; there is no cache and no stored answer.
*/

const USAGE = `dangle - draw the card on a repository

  dangle [directory] [--out <dir>] [--json] [--quiet]

  directory    what to read (default: the current directory)
  --out, -o    write <name>.svg, <name>.html and <name>.json into a directory
  --json       print the payload instead of the reading
  --quiet, -q  print only the verdict line
  --help, -h   this
`

type Options = { target: string; out: string | null; json: boolean; quiet: boolean }

function parse(argv: string[]): Options | null {
  const options: Options = { target: process.cwd(), out: null, json: false, quiet: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--out' || arg === '-o') {
      const value = argv[index + 1]
      if (!value) return null
      options.out = value
      index += 1
      continue
    }
    if (arg === '--json') {
      options.json = true
      continue
    }
    if (arg === '--quiet' || arg === '-q') {
      options.quiet = true
      continue
    }
    if (arg === '--help' || arg === '-h') return null
    if (!arg.startsWith('-')) {
      options.target = arg
      continue
    }
    return null
  }
  return options
}

function slug(value: string): string {
  const clean = value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return clean.length > 0 ? clean : 'reading'
}

function signed(weight: number): string {
  return weight > 0 ? `+${weight}` : String(weight)
}

const options = parse(process.argv.slice(2))
if (!options) {
  process.stdout.write(USAGE)
  process.exit(process.argv.includes('--help') || process.argv.includes('-h') ? 0 : 2)
}

const evidence = collect(options.target)
const reading = read(evidence)

if (options.json) {
  process.stdout.write(`${JSON.stringify({ reading, evidence }, null, 2)}\n`)
} else if (options.quiet) {
  process.stdout.write(`${reading.verdict} ${evidence.target.name}\n`)
} else {
  const lines: string[] = []
  lines.push(`DANGLE  ${evidence.target.name}`)
  lines.push(evidence.target.resolvedPath)
  lines.push('')
  lines.push(`${reading.verdict.toUpperCase().padEnd(9)} ${reading.orientation.padEnd(9)} score ${signed(reading.score).padStart(3)}  ${Math.round(reading.confidence * 100)}% confidence`)
  lines.push('')
  lines.push(`  ${reading.headline}`)
  lines.push('')
  lines.push(`  ${'W'.padStart(3)}  ${'SIGNAL'.padEnd(12)}  MEASUREMENT`)
  for (const signal of reading.signals) {
    lines.push(`  ${signed(signal.weight).padStart(3)}  ${signal.label.padEnd(12)}  ${signal.measured}`)
  }
  process.stdout.write(`${lines.join('\n')}\n`)
}

if (options.out) {
  const directory = resolve(options.out)
  mkdirSync(directory, { recursive: true })
  const base = slug(evidence.target.name)
  const svgPath = join(directory, `${base}.svg`)
  const htmlPath = join(directory, `${base}.html`)
  const jsonPath = join(directory, `${base}.json`)
  writeFileSync(svgPath, `${renderCard(evidence, reading)}\n`)
  writeFileSync(htmlPath, renderReport(evidence, reading))
  writeFileSync(jsonPath, `${JSON.stringify({ reading, evidence }, null, 2)}\n`)
  if (!options.json) {
    process.stdout.write(`\nwrote ${svgPath}\n      ${htmlPath}\n      ${jsonPath}\n`)
  }
}
