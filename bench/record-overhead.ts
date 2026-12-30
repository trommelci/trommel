#!/usr/bin/env node
// What recording a suite costs against running it plainly: T7 (at most 25% wall time), by the rules of the
// amendment of 2026-12-28 in bench/TARGETS.md.
//
//   node bench/record-overhead.ts [--config <file>] [--rounds <n>] [--also <mode>=<flags>]... [--baseline <mode>]
//     [--no-count] -- <vitest command>
//
// It runs in the measured repository, with nothing else running. Its modes are `plain`, the command as it is;
// `binary`, the command as `trommel record` runs it; `count`, the same with V8's exact call counts; and, for each
// `--also`, the plain command with more flags. `--baseline` names the plain mode that the others are compared with,
// `plain` by default. `--no-count` leaves `count` out, for a suite with a test that is too slow for its time limit there.
// Each round runs every mode once, the first round is a warm-up, and every run writes the same JSON report. The
// closure step is timed after each binary run: it reads the evidence and writes the records.
//
// Prints canonical JSON, or no number and the reason when a test fails or two runs differ.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { cpus, platform, release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { canonicalJsonPretty, repoRoot, toRepoPath } from '@trommel/core';

import { type Io } from '../packages/cli/src/cli.ts';
import { finishRecord, prepareRecord, readEvidence, spawnCommand } from '../packages/cli/src/record.ts';
import { medianOf, modeOrder, outcomeProblem, outcomesOf, overheadOf, type JsonReport, type TimedRun } from '../scripts/lib/overhead.ts';

const TARGET = 0.25;

const dashes = process.argv.indexOf('--');
const command = dashes < 0 ? [] : process.argv.slice(dashes + 1);
const { values } = parseArgs({
  args: process.argv.slice(2, dashes < 0 ? undefined : dashes),
  options: {
    config: { type: 'string' },
    rounds: { type: 'string', default: '5' },
    also: { type: 'string', multiple: true, default: [] },
    baseline: { type: 'string', default: 'plain' },
    'no-count': { type: 'boolean', default: false },
  },
});
const rounds = Number(values.rounds);
const recorded = values['no-count'] ? ['binary'] : ['binary', 'count'];
const plainModes = new Map<string, readonly string[]>([['plain', []]]);
for (const also of values.also) {
  const [, mode, flags] = /^([\w-]+)=(\S.*)$/.exec(also) ?? [];
  if (mode === undefined || flags === undefined || plainModes.has(mode) || ['binary', 'count'].includes(mode)) {
    throw new Error(`--also takes <mode>=<flags>, with a mode of its own: ${also}`);
  }
  plainModes.set(mode, flags.split(/\s+/));
}
if (command.length === 0 || !(rounds >= 1) || !Number.isInteger(rounds) || !plainModes.has(values.baseline)) {
  throw new Error(
    'usage: node bench/record-overhead.ts [--config <file>] [--rounds <n>] [--also <mode>=<flags>]... [--baseline <mode>] [--no-count] -- <vitest command>',
  );
}

const cwd = process.cwd();
const root = await repoRoot(cwd);
const git = (dir: string, ...args: readonly string[]): string => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
const commitOf = (dir: string): { commit: string; dirty: boolean } => ({
  commit: git(dir, 'rev-parse', 'HEAD'),
  dirty: git(dir, 'status', '--porcelain', '--untracked-files=no') !== '',
});

const scratch = mkdtempSync(join(tmpdir(), 'trommel-overhead-'));
const reportPath = join(scratch, 'report.json');
const measured = [...command, '--reporter=json', `--outputFile.json=${reportPath}`];
const io: Io = { cwd, env: process.env, stdout: () => undefined, stderr: (text) => process.stderr.write(text) };

/** Runs a command to its end, and gives its time and what each test file did. */
function time(mode: string, round: number, argv: readonly string[], env: Readonly<Record<string, string | undefined>>): TimedRun {
  rmSync(reportPath, { force: true });
  const started = performance.now();
  const { status } = spawnCommand(argv, { cwd, env, stdio: ['ignore', 'ignore', 'ignore'] });
  const ms = Math.round(performance.now() - started);
  if (!existsSync(reportPath)) {
    throw new Error(`no overhead: mode ${mode}, round ${round}, ended with ${status} and wrote no report`);
  }
  const outcomes = outcomesOf(JSON.parse(readFileSync(reportPath, 'utf8')) as JsonReport, (name) => toRepoPath(root, name) ?? name);
  process.stderr.write(`round ${round} ${mode}: ${ms} ms, exit ${status}\n`);
  return { mode, round, ms, status, outcomes };
}

const runs: TimedRun[] = [];
const closureMs: number[] = [];
const evidenceBytes: number[] = [];
let runner = '';

async function runMode(mode: string, round: number): Promise<void> {
  const flags = plainModes.get(mode);
  if (flags !== undefined) {
    runs.push(time(mode, round, [...measured, ...flags], process.env));
    return;
  }
  const out = join(scratch, 'records.json');
  const prepared = await prepareRecord({ name: 'record', out, config: values.config ?? null, command: measured }, io);
  try {
    const env = mode === 'count' ? { ...prepared.env, TROMMEL_RECORD_COVERAGE: 'count' } : prepared.env;
    runs.push(time(mode, round, prepared.argv, env));
    if (mode === 'binary' && round > 0) {
      evidenceBytes.push(readdirSync(prepared.dir).reduce((sum, name) => sum + statSync(join(prepared.dir, name)).size, 0));
      const started = performance.now();
      const evidence = readEvidence(prepared.dir);
      await finishRecord(prepared, evidence, io);
      closureMs.push(Math.round(performance.now() - started));
      ({ runner } = evidence);
    }
  } finally {
    rmSync(prepared.dir, { recursive: true, force: true });
  }
}

try {
  const modes = [...plainModes.keys(), ...recorded];
  for (let round = 0; round <= rounds; round++) {
    for (const mode of modeOrder(modes, round)) {
      await runMode(mode, round);
      // The study ends at the first run that rules a number out.
      const problem = outcomeProblem(runs);
      if (problem !== null) {
        throw new Error(`no overhead: ${problem}`);
      }
    }
  }
  const { median, overhead } = overheadOf(runs, rounds, values.baseline);
  const times = Object.fromEntries(
    modes.map((mode) => {
      const ms = runs.filter((run) => run.mode === mode && run.round > 0).map((run) => run.ms);
      const middle = median[mode]!;
      return [
        mode,
        {
          flags: plainModes.get(mode) ?? null,
          warmUp: runs.find((run) => run.mode === mode && run.round === 0)!.ms,
          ms,
          median: middle,
          // The furthest run from the median, as a share of it.
          spread: Math.round((Math.max(...ms.map((value) => Math.abs(value - middle))) / middle) * 1e4) / 1e4,
        },
      ];
    }),
  );
  process.stdout.write(
    canonicalJsonPretty({
      benchmark: 'record-overhead',
      environment: { node: process.version, os: `${platform()} ${release()}`, cpu: cpus()[0]?.model ?? 'unknown', cpus: cpus().length },
      trommel: commitOf(import.meta.dirname),
      repository: commitOf(root),
      runner,
      command,
      rounds,
      testFiles: Object.keys(runs[0]!.outcomes).length,
      baseline: values.baseline,
      modes: times,
      overhead,
      target: TARGET,
      met: overhead['binary']! <= TARGET,
      closureStep: { ms: closureMs, median: medianOf(closureMs) },
      evidenceBytes,
    }),
  );
} catch (error) {
  process.stderr.write(`record-overhead: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
