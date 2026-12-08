/*
  Dangle — the shape of a reading.

  Nothing here is decorative: every field is either a measurement taken off a
  real source (a directory, or a forge API) or a weight derived from those
  measurements. The card is a rendering of the payload, not the other way round.
*/

/** One measured fact and the weight it carried in the reading. */
export type Signal = {
  id: string
  label: string
  /** Weight in the reading. Negative argues for "No.", positive for "Not yet." */
  weight: number
  /** A sentence built from the measurement, never a canned phrase. */
  measured: string
  detail: Record<string, number | string | boolean | null>
}

export type GitEvidence = {
  commits: number
  firstCommitAt: string | null
  lastCommitAt: string | null
  /** Absent when the source cannot count contributors. */
  authors?: number
  commitsLast14: number
  /** Twelve buckets, oldest first, each covering seven days. */
  weekly: { weekStart: string; commits: number }[]
  branches: number
  /** Local checkouts only: a forge cannot tell you about an unpushed edit. */
  dirtyFiles?: number
  /** Local checkouts only. */
  unmergedBranches?: number
  /** Local checkouts only: lines added by the root commit. */
  firstCommitLines?: number | null
}

/**
 * A tree measured in lines (a local checkout) or in bytes (a forge API, which
 * will not hand over every blob). The measure travels with the numbers so no
 * signal can compare a byte count against a line threshold.
 */
export type FileEvidence = {
  measure: 'lines' | 'bytes'
  /** Non-blank source lines, or source bytes when measure is 'bytes'. */
  size: number
  sourceFiles: number
  testFiles: number
  todoMarkers: number
  readme: boolean
  largestFile: { path: string; size: number } | null
  languages: { ext: string; files: number; size: number }[]
  isEmpty: boolean
  /** Files walked but skipped for size, permission or a binary-looking read. */
  skipped: number
}

/**
 * Something the repository does that a line count cannot show: a script that
 * runs on install, a key that is already committed, a blob nobody can read.
 */
export type Hazard = {
  id: string
  label: string
  severity: 'high' | 'medium' | 'low'
  /** The path, script or dependency that earned it. */
  measured: string
}

export type Evidence = {
  target: { name: string; path: string; resolvedPath: string }
  env: { platform: string; arch: string; runtime: string }
  /** Where the numbers came from. A reading knows its own provenance. */
  source: 'filesystem' | 'github'
  git: GitEvidence | null
  files: FileEvidence
  /** What it does when you run it. Empty is a measurement, not a gap. */
  hazards: Hazard[]
}

export type Reading = {
  card: 'Dangle'
  orientation: 'upright' | 'reversed'
  verdict: 'Not yet.' | 'No.'
  score: number
  /** Signals measurable out of the ones the card can use, 0–1. */
  confidence: number
  signals: Signal[]
  headline: string
  /** Kept apart from the score: a tidy repository can still bite. */
  risk: 'clear' | 'caution' | 'danger'
  measuredAt: string
}

/** Payload the card, the manager and the extension all consume. */
export type Dangle = {
  reading: Reading
  evidence: Evidence
}
