// Two records files of one commit, such as those of two operating systems (design §9.3): what differs, and in how
// many tests.
import type { Flag, RecordsFile, TestRecord } from '@trommel/core';

export interface TestComparison {
  /** Nodes that only one side's closure holds. */
  readonly onlyA: readonly string[];
  readonly onlyB: readonly string[];
  /** Nodes that both hold, with different hashes. */
  readonly changed: readonly string[];
  readonly flagsA: readonly Flag[];
  readonly flagsB: readonly Flag[];
}

export interface Comparison {
  /** `project\0test` keys with a record on one side only. */
  readonly onlyA: readonly string[];
  readonly onlyB: readonly string[];
  /** By the key of each test with a record on both sides. */
  readonly tests: Readonly<Record<string, TestComparison>>;
  /** Each node that differs in some test, with its number of tests, the most common first. */
  readonly byNode: readonly (readonly [node: string, tests: number])[];
}

const keyOf = (record: TestRecord): string => `${record.project}\0${record.test}`;

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareRecordFiles(a: RecordsFile, b: RecordsFile): Comparison {
  const snapshots = new Set([...a.records, ...b.records].map(({ snapshot }) => `${snapshot.commit} (tree ${snapshot.tree})`));
  if (snapshots.size > 1) {
    throw new Error(`the records are of different commits or trees: ${[...snapshots].join(', ')}`);
  }
  const [recordsA, recordsB] = [a, b].map((file) => new Map(file.records.map((record) => [keyOf(record), record])));
  const only = (own: ReadonlyMap<string, unknown>, other: ReadonlyMap<string, unknown>): readonly string[] =>
    [...own.keys()].filter((key) => !other.has(key)).sort(byText);

  const tests: Record<string, TestComparison> = {};
  const counts = new Map<string, number>();
  for (const [key, recordA] of [...recordsA!].sort((x, y) => byText(x[0], y[0]))) {
    const recordB = recordsB!.get(key);
    if (recordB === undefined) {
      continue;
    }
    const [closureA, closureB] = [new Map(recordA.closure), new Map(recordB.closure)];
    const compared: TestComparison = {
      onlyA: only(closureA, closureB),
      onlyB: only(closureB, closureA),
      changed: [...closureA.keys()].filter((node) => closureB.has(node) && closureA.get(node) !== closureB.get(node)).sort(byText),
      flagsA: recordA.flags,
      flagsB: recordB.flags,
    };
    tests[key] = compared;
    for (const node of [...compared.onlyA, ...compared.onlyB, ...compared.changed]) {
      counts.set(node, (counts.get(node) ?? 0) + 1);
    }
  }
  return {
    onlyA: only(recordsA!, recordsB!),
    onlyB: only(recordsB!, recordsA!),
    tests,
    byNode: [...counts].sort((x, y) => y[1] - x[1] || byText(x[0], y[0])),
  };
}
