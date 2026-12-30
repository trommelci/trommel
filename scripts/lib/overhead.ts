// T7's arithmetic (bench/TARGETS.md, amendment of 2026-12-28): what a mode of running a suite costs against a
// baseline, or an error that says why there is no number. bench/record-overhead.ts does the runs.

export interface TimedRun {
  readonly mode: string;
  /** 0 is the warm-up, which is checked and not counted. */
  readonly round: number;
  readonly ms: number;
  /** The exit code. */
  readonly status: number;
  /** What each test file did, by its path. */
  readonly outcomes: Readonly<Record<string, string>>;
}

export interface Overhead {
  readonly median: Readonly<Record<string, number>>;
  /** `median / baseline median - 1`, to four decimals, for each mode but the baseline. */
  readonly overhead: Readonly<Record<string, number>>;
}

/** The modes, rotated by one each round, so that none always runs after the same other one. */
export function modeOrder(modes: readonly string[], round: number): readonly string[] {
  const first = round % modes.length;
  return [...modes.slice(first), ...modes.slice(0, first)];
}

/** Why these runs give no number: a test that failed, or an outcome or an exit code that is not the same in all. */
export function outcomeProblem(runs: readonly TimedRun[]): string | null {
  const [first] = runs;
  if (first === undefined || Object.keys(first.outcomes).length === 0) {
    return 'no test ran';
  }
  for (const { mode, round, outcomes, status } of runs) {
    for (const file of new Set([...Object.keys(first.outcomes), ...Object.keys(outcomes)])) {
      const [expected, found] = [first.outcomes[file] ?? 'missing', outcomes[file] ?? 'missing'];
      if (/\bfailed\b/.test(found)) {
        return `${file} in mode ${mode}, round ${round}: ${found}`;
      }
      if (found !== expected) {
        return `${file} in mode ${mode}, round ${round}: ${found}, and ${expected} in mode ${first.mode}, round ${first.round}`;
      }
    }
    if (status !== first.status) {
      return `mode ${mode}, round ${round}, ended with exit ${status}, and mode ${first.mode}, round ${first.round}, with exit ${first.status}`;
    }
  }
  return null;
}

/** The middle value, or the mean of the two middle values. */
export function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function overheadOf(runs: readonly TimedRun[], rounds: number, baseline: string): Overhead {
  const modes = [...new Set(runs.map(({ mode }) => mode))];
  if (!modes.includes(baseline)) {
    throw new Error(`no run of the baseline mode ${baseline}`);
  }
  const problem = outcomeProblem(runs);
  if (problem !== null) {
    throw new Error(`no overhead: ${problem}`);
  }
  const median: Record<string, number> = {};
  for (const mode of modes) {
    const timed = runs.filter((run) => run.mode === mode && run.round > 0);
    if (timed.length !== rounds) {
      throw new Error(`no overhead: mode ${mode} has ${timed.length}, not ${rounds} timed runs`);
    }
    median[mode] = medianOf(timed.map(({ ms }) => ms));
  }
  const overhead = modes
    .filter((mode) => mode !== baseline)
    .map((mode) => [mode, Math.round((median[mode]! / median[baseline]! - 1) * 1e4) / 1e4] as const);
  return { median, overhead: Object.fromEntries(overhead) };
}

export interface JsonReport {
  readonly testResults: readonly {
    readonly name: string;
    readonly status: string;
    readonly assertionResults: readonly { readonly status: string }[];
  }[];
}

const byKey = (a: readonly [string, unknown], b: readonly [string, unknown]): number => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

/** Each test file's outcome in Vitest's JSON report, which has one entry for each project that ran the file. */
export function outcomesOf(report: JsonReport, pathOf: (name: string) => string): Readonly<Record<string, string>> {
  const byFile = new Map<string, string[]>();
  for (const { name, status, assertionResults } of report.testResults) {
    const counts = new Map<string, number>();
    for (const { status: outcome } of assertionResults) {
      counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
    }
    const text = `${status}: ${[...counts].sort(byKey).map(([outcome, count]) => `${count} ${outcome}`).join(', ')}`;
    const file = pathOf(name);
    byFile.set(file, [...(byFile.get(file) ?? []), text]);
  }
  return Object.fromEntries([...byFile].sort(byKey).map(([file, texts]) => [file, texts.sort().join(' | ')]));
}
