import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanEnv } from '../../packages/vitest/test/helpers/clean-env.ts';
import { fixtureRepo } from '../../packages/vitest/test/helpers/fixture-repo.ts';
import { vitestBin } from '../../packages/vitest/test/helpers/vitest-bin.ts';
import { modeOrder, outcomesOf, overheadOf, type TimedRun } from '../lib/overhead.ts';

const run = (mode: string, round: number, ms: number, outcomes: TimedRun['outcomes'] = { 'a.test.ts': 'passed:3' }): TimedRun => ({
  mode,
  round,
  ms,
  status: 0,
  outcomes,
});

// Two timed rounds. The warm-up, round 0, is slow and does not count.
const runs = [
  run('plain', 0, 900),
  run('binary', 0, 9000),
  run('binary', 1, 110),
  run('plain', 1, 98),
  run('plain', 2, 102),
  run('binary', 2, 130),
];
const replaced = (at: number, outcomes: TimedRun['outcomes']): TimedRun[] => runs.map((entry, i) => (i === at ? { ...entry, outcomes } : entry));

describe('overheadOf', () => {
  it('compares the medians of the timed rounds with those of the baseline', () => {
    expect(overheadOf(runs, 2, 'plain')).toEqual({ median: { plain: 100, binary: 120 }, overhead: { binary: 0.2 } });
    const odd = [...runs, run('plain', 3, 5000), run('binary', 3, 120)];
    expect(overheadOf(odd, 3, 'plain').median).toEqual({ plain: 102, binary: 120 });
  });

  it('gives no number when a run ends with another exit code, although every test passed', () => {
    const ended = runs.map((entry, i) => (i === 3 ? { ...entry, status: 1 } : entry));
    expect(() => overheadOf(ended, 2, 'plain')).toThrow(/mode plain, round 1.*exit 1.*exit 0/);
  });

  it('gives no number when a test fails, in one run or in all of them', () => {
    expect(() => overheadOf(replaced(3, { 'a.test.ts': 'failed:2' }), 2, 'plain')).toThrow(/a\.test\.ts/);
    const failing = runs.map((entry) => ({ ...entry, outcomes: { 'a.test.ts': 'passed:3', 'b.test.ts': 'failed:2' } }));
    expect(() => overheadOf(failing, 2, 'plain')).toThrow(/b\.test\.ts/);
  });

  it('gives no number when a run lacks a file, has one more, or has another count, the warm-up included', () => {
    const both = { 'a.test.ts': 'passed:3', 'b.test.ts': 'passed:1' };
    const all = runs.map((entry) => ({ ...entry, outcomes: both }));
    expect(() => overheadOf(all.map((entry, i) => (i === 5 ? run('binary', 2, 130) : entry)), 2, 'plain')).toThrow(/b\.test\.ts/);
    expect(() => overheadOf(replaced(0, both), 2, 'plain')).toThrow(/b\.test\.ts/);
    expect(() => overheadOf(replaced(4, { 'a.test.ts': 'passed:2' }), 2, 'plain')).toThrow(/a\.test\.ts/);
  });

  it('gives no number without tests, without a round, or without the baseline', () => {
    expect(() => overheadOf(runs.map((entry) => ({ ...entry, outcomes: {} })), 2, 'plain')).toThrow(/no test/);
    expect(() => overheadOf(runs, 3, 'plain')).toThrow(/3 timed runs/);
    expect(() => overheadOf(runs, 2, 'other')).toThrow(/other/);
    expect(() => overheadOf([], 2, 'plain')).toThrow(/plain/);
  });
});

describe('modeOrder', () => {
  it('rotates by one each round', () => {
    const modes = ['plain', 'binary', 'count'];
    expect(modeOrder(modes, 0)).toEqual(modes);
    expect(modeOrder(modes, 1)).toEqual(['binary', 'count', 'plain']);
    expect(modeOrder(modes, 4)).toEqual(['binary', 'count', 'plain']);
  });
});

describe('outcomesOf', () => {
  const file = (name: string, status: string, ...cases: readonly string[]) => ({
    name,
    status,
    assertionResults: cases.map((entry) => ({ status: entry })),
  });

  it('counts the cases of each file by outcome, and keeps the runs of a file in several projects apart', () => {
    const report = {
      testResults: [
        file('/r/b.test.ts', 'passed', 'passed', 'skipped', 'passed'),
        file('/r/a.test.ts', 'failed', 'failed'),
        file('/r/a.test.ts', 'passed', 'passed'),
      ],
    };
    const expected = {
      'a.test.ts': 'failed: 1 failed | passed: 1 passed',
      'b.test.ts': 'passed: 2 passed, 1 skipped',
    };
    expect(outcomesOf(report, (name) => name.slice(3))).toEqual(expected);
    expect(outcomesOf({ testResults: [...report.testResults].reverse() }, (name) => name.slice(3))).toEqual(expected);
  });
});

describe('bench/record-overhead.ts', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('times each mode in every round, and the closure step of the binary runs', { timeout: 240_000 }, () => {
    const repo = fixtureRepo('basic', { extra: { '.gitignore': 'node_modules\n.trommel\n' }, installed: true });
    dirs.push(repo);
    const script = join(import.meta.dirname, '..', '..', 'bench', 'record-overhead.ts');
    const args = ['--rounds', '1', '--also', 'one-worker=--maxWorkers=1', '--', 'node', vitestBin(), 'run', '--config', 'fixture.config.ts'];
    const timed = spawnSync(process.execPath, [script, ...args], { cwd: repo, env: cleanEnv(), encoding: 'utf8' });
    expect(timed.status, timed.stderr).toBe(0);
    const report = JSON.parse(timed.stdout) as {
      testFiles: number;
      modes: Record<string, { warmUp: number; ms: number[]; median: number }>;
      overhead: Record<string, number>;
      closureStep: { ms: number[] };
      evidenceBytes: number[];
    };
    expect(report.testFiles).toBe(2);
    expect(Object.keys(report.modes).sort()).toEqual(['binary', 'count', 'one-worker', 'plain']);
    for (const { warmUp, ms, median } of Object.values(report.modes)) {
      expect(ms).toEqual([median]);
      expect(Math.min(warmUp, median)).toBeGreaterThan(0);
    }
    expect(Object.keys(report.overhead).sort()).toEqual(['binary', 'count', 'one-worker']);
    expect(report.closureStep.ms).toHaveLength(1);
    expect(report.evidenceBytes[0]).toBeGreaterThan(1000);
  });

  it('gives no number when a test fails', { timeout: 240_000 }, () => {
    const repo = fixtureRepo('basic', { installed: true });
    dirs.push(repo);
    const script = join(import.meta.dirname, '..', '..', 'bench', 'record-overhead.ts');
    const args = ['--rounds', '1', '--', 'node', vitestBin(), 'run', '--config', 'fixture.config.ts'];
    const timed = spawnSync(process.execPath, [script, ...args], { cwd: repo, env: { ...cleanEnv(), FAIL_B: '1' }, encoding: 'utf8' });
    expect(timed.status).toBe(1);
    expect(timed.stderr).toContain('test/b.test.ts');
    expect(timed.stdout).toBe('');
  });
});
