import { describe, expect, it } from 'vitest';

import { buildRecords } from '../../src/record/build.ts';
import type { RunEvidence } from '../../src/record/evidence.ts';
import { summarizeRecords } from '../../src/record/summary.ts';
import { makeBuildContext, runEvidence } from './run.ts';

function summarize(run: RunEvidence) {
  const ctx = makeBuildContext();
  const { file, report } = buildRecords(run, ctx);
  return { file, summary: summarizeRecords(file, report, ctx.analysis) };
}

function median(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

describe('summarizeRecords', () => {
  it('counts the test files, records and unflagged records', () => {
    const { file, summary } = summarize(runEvidence());
    expect(summary.testFiles).toBe(2);
    expect(summary.records).toBe(2);
    expect(summary.unflagged).toBe(2);
    expect(summary.flagged).toEqual({});
    expect(summary.unrecorded).toEqual({});
    const sizes = file.records.map((record) => record.closure.length);
    expect(summary.closure).toEqual({ median: median(sizes), max: Math.max(...sizes) });
    const dynamic = file.records.map((record) => record.sources.dynamic);
    expect(summary.dynamicOnly).toEqual({ total: dynamic[0]! + dynamic[1]!, median: median(dynamic) });
  });

  it('counts each record once for each flag kind it has', () => {
    const base = runEvidence();
    const windows = base.windows.map((window, i) =>
      i === 0
        ? { ...window, children: [{ command: 'git', allowed: false }, { command: 'node', allowed: false }] }
        : window,
    );
    const { file, summary } = summarize({ ...base, windows });
    expect(file.records.flatMap((record) => record.flags)).toHaveLength(2);
    expect(summary.flagged).toEqual({ subprocess: 1 });
    expect(summary.unflagged).toBe(1);
  });

  it('counts the unrecorded tests by reason, and still counts their files', () => {
    const base = runEvidence();
    const outcomes = base.outcomes.map((outcome, i) => (i === 0 ? { ...outcome, state: 'fail' as const } : outcome));
    const { summary } = summarize({ ...base, outcomes });
    expect(summary.testFiles).toBe(2);
    expect(summary.records).toBe(1);
    expect(summary.unrecorded).toEqual({ failed: 1 });
  });

  it('counts a cleared cause under its kind, and its u: node as uncertain only statically', () => {
    const { summary } = summarize(runEvidence());
    expect(summary.cleared).toEqual({ 'non-literal': 1 });
    expect(summary.reachUncertain).toEqual({ static: 1, recorded: 0 });
  });

  it('counts a record that did not clear its u: node', () => {
    const { summary } = summarize(runEvidence({ clearing: false }));
    expect(summary.cleared).toEqual({});
    expect(summary.reachUncertain).toEqual({ static: 1, recorded: 1 });
  });
});
