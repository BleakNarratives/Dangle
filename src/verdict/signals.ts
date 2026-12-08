import type { Evidence, Signal } from './types.ts'

/*
  Every weight below is a threshold on a measurement, not a verdict. Change the
  evidence and the weights change with it; there is no branch here that returns
  an answer the measurements did not earn.

  One rule matters more than the rest: a fact is counted once. Commit recency
  used to arrive twice, as a count in a window and as an age in days, which let
  a quiet repository lose four points for being quiet. It is now one signal
  that weighs both readings into a single weight.
*/

const DAY = 86_400_000

/** Signals the card knows how to read. Confidence is measured against this. */
export const SIGNAL_SLOTS = 12

function daysSince(iso: string | null, now: number): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((now - t) / DAY))
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

export function computeSignals(evidence: Evidence, now = Date.now()): Signal[] {
  const signals: Signal[] = []
  const git = evidence.git
  const files = evidence.files
  const size = files.size

  if (git) {
    const recent = git.commitsLast14
    const quiet = daysSince(git.lastCommitAt, now)
    const weight =
      recent === 0
        ? quiet !== null && quiet > 180
          ? -3
          : -2
        : recent <= 2
          ? quiet !== null && quiet > 45
            ? 0
            : 1
          : recent <= 9
            ? 2
            : 3
    const age =
      quiet === null ? 'last commit undated' : quiet === 0 ? 'last one today' : `last one ${quiet} days ago`
    signals.push({
      id: 'momentum',
      label: 'momentum',
      weight,
      measured: `${plural(recent, 'commit', 'commits')} in 14 days, ${age}`,
      detail: { commitsLast14: recent, daysSinceCommit: quiet },
    })

    const total = git.commits
    signals.push({
      id: 'history',
      label: 'history',
      weight: total <= 1 ? -2 : total <= 5 ? 0 : total <= 40 ? 1 : 2,
      measured: total === 1 ? 'a single commit, nothing built on top' : `${total} commits of history`,
      detail: { commits: total, authors: git.authors ?? null },
    })

    const first = git.firstCommitLines
    if (total <= 1) {
      signals.push({
        id: 'grown',
        label: 'grown',
        weight: -2,
        measured: 'one import, no growth since it landed',
        detail: { commits: total, firstCommitLines: first ?? null },
      })
    } else if (first !== null && first !== undefined && size > 0 && files.measure === 'lines') {
      const grown = 1 - Math.min(1, first / size)
      signals.push({
        id: 'grown',
        label: 'grown',
        weight: grown > 0.7 ? 2 : grown > 0.3 ? 1 : grown > 0.05 ? 0 : -1,
        measured: `${Math.round(grown * 100)}% of the source arrived after the first commit`,
        detail: { grownShare: Number(grown.toFixed(3)), firstCommitLines: first, size },
      })
    }

    if (git.dirtyFiles !== undefined) {
      signals.push({
        id: 'dirty',
        label: 'dirty',
        weight: git.dirtyFiles > 0 ? 1 : 0,
        measured:
          git.dirtyFiles > 0
            ? `${plural(git.dirtyFiles, 'uncommitted path', 'uncommitted paths')}: work mid-line`
            : 'clean tree, nothing waiting',
        detail: { dirtyFiles: git.dirtyFiles },
      })
    }

    if (git.unmergedBranches !== undefined) {
      signals.push({
        id: 'sprawl',
        label: 'sprawl',
        weight: git.unmergedBranches > 5 ? -2 : git.unmergedBranches > 2 ? -1 : 0,
        measured: `${plural(git.unmergedBranches, 'unmerged branch', 'unmerged branches')} of ${git.branches}`,
        detail: { branches: git.branches, unmergedBranches: git.unmergedBranches },
      })
    }
  }

  if (size === 0) {
    signals.push({
      id: 'substance',
      label: 'substance',
      weight: -3,
      measured: files.sourceFiles === 0 ? 'no source files at all' : 'source files hold nothing',
      detail: { sourceFiles: files.sourceFiles, size, measure: files.measure },
    })
  } else if (files.measure === 'lines') {
    signals.push({
      id: 'substance',
      label: 'substance',
      weight: size < 100 ? -2 : size < 600 ? -1 : size < 3000 ? 1 : 2,
      measured: `${size} non-blank source lines across ${files.sourceFiles} files`,
      detail: { size, measure: 'lines', sourceFiles: files.sourceFiles },
    })
  } else {
    const kb = Math.round(size / 1024)
    signals.push({
      id: 'substance',
      label: 'substance',
      weight: size < 20_000 ? -2 : size < 150_000 ? -1 : size < 1_500_000 ? 1 : 2,
      measured: `${kb} KB of source across ${files.sourceFiles} files`,
      detail: { size, measure: 'bytes', sourceFiles: files.sourceFiles },
    })
  }

  if (files.measure === 'lines' && size > 0) {
    const debt = (files.todoMarkers / size) * 1000
    signals.push({
      id: 'loose-ends',
      label: 'loose ends',
      weight: files.todoMarkers === 0 ? 1 : debt < 3 ? 0 : debt < 8 ? -1 : -2,
      measured:
        files.todoMarkers === 0
          ? 'no TODO, FIXME or HACK markers'
          : `${files.todoMarkers} loose-end markers, ${debt.toFixed(1)} per 1000 lines`,
      detail: { todoMarkers: files.todoMarkers, perThousand: Number(debt.toFixed(2)) },
    })
  }

  signals.push({
    id: 'proof',
    label: 'proof',
    weight: files.testFiles === 0 ? -1 : files.testFiles <= 2 ? 0 : 1,
    measured:
      files.testFiles === 0
        ? 'nothing here can be checked automatically'
        : plural(files.testFiles, 'test file', 'test files'),
    detail: { testFiles: files.testFiles },
  })

  signals.push({
    id: 'front-door',
    label: 'front door',
    weight: files.readme ? 1 : -1,
    measured: files.readme ? 'a README at the root' : 'no README, nothing says what this is',
    detail: { readme: files.readme },
  })

  if (files.largestFile && size > 0) {
    const share = files.largestFile.size / size
    signals.push({
      id: 'monolith',
      label: 'monolith',
      weight: share > 0.5 ? -1 : 0,
      measured: `${files.largestFile.path} carries ${Math.round(share * 100)}% of it`,
      detail: { path: files.largestFile.path, share: Number(share.toFixed(3)) },
    })
  }

  if (files.sourceFiles > 1 && size > 0) {
    const average = size / files.sourceFiles
    signals.push({
      id: 'density',
      label: 'density',
      weight: average < (files.measure === 'lines' ? 20 : 600) ? -1 : 0,
      measured: files.measure === 'lines'
        ? `${average.toFixed(0)} lines per file on average`
        : `${Math.round(average / 1024)} KB per file on average`,
      detail: { average, measure: files.measure },
    })
  }

  return signals
}
