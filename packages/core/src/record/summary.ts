// Summarize a records file for a measurement: how many records are usable, what flags them and how big they are.
import type { StaticAnalysis } from '../graph/static.ts';
import type { RunReport } from './build.ts';
import { compareStrings } from './file.ts';
import type { FlagKind, RecordsFile, TestRecord } from './types.ts';

export interface RecordsSummary {
  readonly testFiles: number;
  readonly records: number;
  readonly unflagged: number;
  readonly unrecorded: Readonly<Record<string, number>>; // by reason
  readonly flagged: Readonly<Record<string, number>>; // records with each flag kind
  readonly closure: { readonly median: number; readonly max: number };
  readonly dynamicOnly: { readonly total: number; readonly median: number };
  readonly cleared: Readonly<Record<string, number>>; // discharged causes, by kind
  readonly reachUncertain: {
    readonly static: number; // test files
    readonly recorded: number; // records
    readonly recordedTests: number; // test files with such a record: a file may run in several projects
  };
}

/** The middle value, or the mean of the two middle values; 0 for no values. */
function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function tally(keys: Iterable<string>): Record<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].sort((a, b) => compareStrings(a[0], b[0])));
}

/** Whether the test's static closure reaches a `u:` node. */
function reachesUncertain(test: string, edges: StaticAnalysis['map']['edges']): boolean {
  const seen = new Set<string>([`f:${test}`]);
  for (const node of seen) {
    if (node.startsWith('u:')) {
      return true;
    }
    for (const next of Object.keys(Object.hasOwn(edges, node) ? edges[node]! : {})) {
      seen.add(next);
    }
  }
  return false;
}

/** Whether the closure holds a `u:` node with a cause the record did not discharge. */
function keepsUncertain(record: TestRecord, uncertain: StaticAnalysis['map']['uncertain']): boolean {
  const cleared = new Set(record.discharged.map(([node, cause]) => `${node}\0${cause}`));
  return record.closure.some(
    ([node]) => node.startsWith('u:') && !(uncertain[node]?.every((cause) => cleared.has(`${node}\0${cause}`)) ?? false),
  );
}

/** The kind of a discharged `[node, cause]` pair: that of the map's cause with the same text. */
function kindOf(node: string, cause: string, analysis: StaticAnalysis): string {
  const index = analysis.map.uncertain[node]?.indexOf(cause) ?? -1;
  const kind = analysis.causeKinds[node]?.[index];
  if (kind === undefined) {
    throw new Error(`summary: the analysis has no cause ${JSON.stringify(cause)} on ${JSON.stringify(node)}`);
  }
  return kind;
}

/** By flag kind, the details on the most records first, at most `limit` of them; ties by detail. */
export function flagDetails(
  file: RecordsFile,
  limit: number,
): Readonly<Record<string, readonly (readonly [detail: string, records: number])[]>> {
  const kinds = [...new Set(file.records.flatMap((record) => record.flags.map(([kind]) => kind)))].sort(compareStrings);
  const details = (kind: FlagKind): Iterable<string> =>
    file.records.flatMap((record) => [...new Set(record.flags.filter((flag) => flag[0] === kind).map((flag) => flag[1]))]);
  return Object.fromEntries(
    kinds.map((kind) => [
      kind,
      Object.entries(tally(details(kind)))
        .sort((a, b) => b[1] - a[1] || compareStrings(a[0], b[0]))
        .slice(0, limit),
    ]),
  );
}

/** `analysis` must be that of the snapshot the records were made from. */
export function summarizeRecords(file: RecordsFile, report: RunReport, analysis: StaticAnalysis): RecordsSummary {
  const tests = [...new Set([...file.records, ...file.unrecorded].map((entry) => entry.test))];
  const closures = report.tests.map((entry) => entry.closure);
  const dynamicOnly = report.tests.map((entry) => entry.dynamicOnly);
  const uncertain = file.records.filter((record) => keepsUncertain(record, analysis.map.uncertain));
  return {
    testFiles: tests.length,
    records: file.records.length,
    unflagged: file.records.filter((record) => record.flags.length === 0).length,
    unrecorded: tally(file.unrecorded.map((entry) => entry.reason)),
    flagged: tally(file.records.flatMap((record) => [...new Set(record.flags.map(([kind]) => kind))])),
    closure: { median: median(closures), max: closures.reduce((max, size) => Math.max(max, size), 0) },
    dynamicOnly: { total: dynamicOnly.reduce((sum, size) => sum + size, 0), median: median(dynamicOnly) },
    cleared: tally(
      file.records.flatMap((record) => record.discharged.map(([node, cause]) => kindOf(node, cause, analysis))),
    ),
    reachUncertain: {
      static: tests.filter((test) => reachesUncertain(test, analysis.map.edges)).length,
      recorded: uncertain.length,
      recordedTests: new Set(uncertain.map((record) => record.test)).size,
    },
  };
}
