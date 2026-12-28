// The closure check (DECISIONS 67): a test must give its recorded outcomes with every tracked file that its record
// does not hold overwritten with nonsense. A file whose nonsense changes the outcome is a dependency the record
// misses. bench/record-closure-check.ts runs it on a real checkout.
import type { RecordsFile, TestRecord } from '@trommel/core';

/** No program, JSON, stylesheet or template that means anything. */
export const SPOILED = '}{ spoiled by the closure check\n';

/** The tracked files whose content the record does not hold. */
export function filesToSpoil(record: TestRecord, tracked: readonly string[]): readonly string[] {
  const held = new Set(record.closure.map(([node]) => node));
  return tracked.filter((path) => !held.has(`f:${path}`));
}

/** `size` unflagged records in the order of the file, the same ones for the same seed. A flagged one supports no skip. */
export function sampleRecords(file: RecordsFile, size: number, seed: number): readonly TestRecord[] {
  const unflagged = file.records.filter((record) => record.flags.length === 0);
  let state = seed >>> 0;
  const random = (): number => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const picked = unflagged
    .map((record, i) => ({ record, i, key: random() }))
    .sort((a, b) => a.key - b.key || a.i - b.i)
    .slice(0, size);
  return picked.sort((a, b) => a.i - b.i).map(({ record }) => record);
}

export type Verdict =
  | { readonly kind: 'holds' }
  /** The test does not give its recorded outcomes with nothing spoiled, so its record cannot be judged. */
  | { readonly kind: 'unstable' }
  | { readonly kind: 'miss'; readonly file: string };

/** `run` says whether the test gave its recorded outcomes with those files spoiled, and the others as they were. */
export function checkRecord(
  record: TestRecord,
  io: { readonly tracked: readonly string[]; run(spoil: readonly string[]): boolean },
): Verdict {
  if (!io.run([])) {
    return { kind: 'unstable' };
  }
  let suspects = filesToSpoil(record, io.tracked);
  if (suspects.length === 0 || io.run(suspects)) {
    return { kind: 'holds' };
  }
  while (suspects.length > 1) {
    const half = suspects.slice(0, Math.ceil(suspects.length / 2));
    suspects = io.run(half) ? suspects.slice(half.length) : half;
  }
  return { kind: 'miss', file: suspects[0]! };
}
