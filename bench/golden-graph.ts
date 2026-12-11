#!/usr/bin/env node
// T6 on the golden-graph repositories (design: docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md).
//
//   node bench/golden-graph.ts [--cache <dir>] [--runs <n>] [--only <name>]
//
// For each pin of tools/golden/repos.json it times three fresh `trommel` processes per run, in the
// golden tree's cache repository: `graph` of the golden commit (cold), `graph` of a commit one edit
// later (incremental: a full rebuild while extraction is not cached, TARGETS.md's 2026-12-11
// amendment), and `plan` from the golden map to the edit. The edit appends a comment line to the
// certain lexed file that the most tests reach. It reads the verified trees of .trommel/golden only
// and never fetches: fill the cache with `node tools/golden/src/main.ts fetch --from <clones>`.
// Prints canonical JSON with the median of the runs (default 5); record it under bench/results/.
// Exits 2 on a usage or setup error.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { cpus, platform, release, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { canonicalJsonPretty, decodeSmap, ENGINE, isLexed, repoRoot } from '@trommel/core';
import type { Smap } from '@trommel/core';

import { dirName, parsePins, PinError } from '../tools/golden/src/pins.ts';
import type { Pin } from '../tools/golden/src/pins.ts';
import { removeDir } from '../tools/golden/src/remove.ts';
import { editCommit, pickEditTarget, planSelected, sameStructure, T6Error } from '../tools/golden/src/t6.ts';
import { CONFIG_NAME, goldenCommit, TreeError, verifyPin, withoutGitVariables } from '../tools/golden/src/tree.ts';

const ROOT = join(import.meta.dirname, '..');
const CLI = join(ROOT, 'packages', 'cli', 'src', 'main.ts');
const GOLDEN = join(ROOT, 'tools', 'golden');
const FETCH = 'node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones';

/** A usage or setup error: exit 2 with its message. */
class BenchError extends Error {
  override readonly name = 'BenchError';
}

/** What every process the bench starts sees: no `GIT_` variables, and no GitHub outputs to append to. */
const ENV = Object.fromEntries(Object.entries(withoutGitVariables(process.env)).filter(([name]) => !/^GITHUB_(OUTPUT|STEP_SUMMARY)$/i.test(name)));

const gitText = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', env: ENV }).trim();

/** One fresh `trommel` process in `cwd`, timed from spawn to exit. */
function trommel(cwd: string, args: string[]): { ms: number; stdout: string } {
  const start = performance.now();
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: ENV, maxBuffer: 1 << 28 });
  const ms = Math.round(performance.now() - start);
  if (result.status !== 0) {
    throw new Error(`trommel ${args.join(' ')} exited with ${result.status}: ${result.stderr.trim() || (result.error?.message ?? '')}`);
  }
  return { ms, stdout: result.stdout };
}

/** The median, rounded to a whole millisecond; an even count takes the mean of the middle two. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

const decode = (file: string): Smap => decodeSmap(new Uint8Array(readFileSync(file)));

async function measure(pin: Pin, repo: string, runs: number): Promise<Record<string, unknown>> {
  const golden = await goldenCommit(repo, pin, readFileSync(join(GOLDEN, 'repos', dirName(pin), CONFIG_NAME)));
  const scratch = mkdtempSync(join(tmpdir(), 'trommel-bench-golden-'));
  try {
    // Untimed: the golden map, the edit and its map, and the check that the edit kept the structure.
    const baseMap = join(scratch, 'base', 'map.smap');
    trommel(repo, ['graph', '--rev', golden.commit, '--out', baseMap]);
    const { map, graph } = decode(baseMap);
    const target = pickEditTarget(map, graph);
    const edit = await editCommit(repo, golden, target.path);
    const editMap = join(scratch, 'edit.smap');
    trommel(repo, ['graph', '--rev', edit.commit, '--out', editMap]);
    if (!sameStructure(map, decode(editMap).map)) {
      throw new T6Error(`the edit to ${target.path} changed the graph's nodes or edges`);
    }

    const samples = { cold: [] as number[], incremental: [] as number[], plan: [] as number[] };
    let selected = 0;
    for (let run = 0; run < runs; run++) {
      samples.cold.push(trommel(repo, ['graph', '--rev', golden.commit, '--out', join(scratch, 'cold.smap')]).ms);
      samples.incremental.push(trommel(repo, ['graph', '--rev', edit.commit, '--out', join(scratch, 'incremental.smap')]).ms);
      const plan = trommel(repo, ['plan', '--mode', 'shadow', '--static', '--map', join(scratch, 'base'), '--head', edit.commit]);
      samples.plan.push(plan.ms);
      selected = planSelected(plan.stdout);
    }

    const files = map.snapshot.filter(([mode]) => mode !== '040000');
    return {
      files: files.length,
      lexedFiles: files.filter(([, , path]) => isLexed(path)).length,
      nodes: Object.keys(map.nodes).length,
      edges: Object.values(map.edges).reduce((sum, out) => sum + Object.keys(out).length, 0),
      tests: map.tests.length,
      uncertainFiles: Object.keys(map.uncertain).length,
      mapBytes: statSync(baseMap).size,
      golden: golden.commit,
      edit: edit.commit,
      editedFile: target.path,
      testsReaching: target.testsReaching,
      selected,
      coldMs: median(samples.cold),
      incrementalMs: median(samples.incremental),
      planMs: median(samples.plan),
      runs,
      samplesMs: samples,
    };
  } finally {
    removeDir(scratch);
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { cache: { type: 'string' }, runs: { type: 'string' }, only: { type: 'string' } } });
  const runs = values.runs === undefined ? 5 : Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) {
    throw new BenchError(`--runs ${values.runs ?? ''}: expected a positive integer`);
  }
  const all = parsePins(readFileSync(join(GOLDEN, 'repos.json'), 'utf8'));
  const pins = values.only === undefined ? all : all.filter((pin) => pin.name === values.only);
  if (pins.length === 0) {
    throw new BenchError(`--only ${values.only ?? ''}: no such repository (${all.map((pin) => pin.name).join(', ')})`);
  }
  const cache = values.cache === undefined ? join(await repoRoot(ROOT), '.trommel', 'golden') : resolve(values.cache);

  const repos: Record<string, unknown> = {};
  for (const pin of pins) {
    const repo = await verifyPin(pin, cache);
    if (repo === null) {
      throw new BenchError(`${pin.name}: no verified tree of ${pin.commit} in ${cache}; run ${FETCH}`);
    }
    process.stderr.write(`${pin.name}: measuring ${runs} ${runs === 1 ? 'run' : 'runs'}\n`);
    try {
      repos[pin.name] = await measure(pin, repo, runs);
    } catch (error) {
      if (error instanceof T6Error) {
        throw new BenchError(`${pin.name}: ${error.message}`);
      }
      throw error;
    }
  }
  const report = {
    benchmark: 'golden-graph',
    engine: ENGINE,
    environment: { node: process.version, os: `${platform()} ${release()}`, cpu: cpus()[0]?.model ?? 'unknown', git: gitText(ROOT, ['--version']) },
    // Untracked files are not the code under test, and the results file this run writes is one of them.
    trommel: { commit: gitText(ROOT, ['rev-parse', 'HEAD']), dirty: gitText(ROOT, ['status', '--porcelain', '--untracked-files=no']) !== '' },
    runs,
    repos,
  };
  process.stdout.write(canonicalJsonPretty(report));
}

try {
  await main();
} catch (error) {
  // A TreeError names its repository already (goldenCommit's message starts with it). Bad arguments
  // and a malformed repos.json are usage errors, as in tools/golden/src/main.ts.
  const usage = (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS') === true || error instanceof PinError;
  if (!(usage || error instanceof BenchError || error instanceof TreeError)) {
    throw error;
  }
  process.stderr.write(`golden-graph: ${(error as Error).message}\n`);
  process.exitCode = 2;
}
