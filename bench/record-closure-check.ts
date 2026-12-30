#!/usr/bin/env node
// Whether a record's closure holds every file its test needs: the test runs again with each tracked file that the
// record does not hold overwritten with nonsense, and must give the same outcomes (DECISIONS 68).
//
//   node bench/record-closure-check.ts <records> [--sample <n>] [--seed <n>] [--shard <i>/<n>] -- <vitest command>
//
// It checks the unflagged records, all of them or a seeded sample. The command is the recorded one without its
// `--project` options, such as `node node_modules/vitest/vitest.mjs run`; the test file, its project and a JSON
// report are added to it. It overwrites tracked files, so it runs only in a copy of the repository made for it:
// the checkout must be at the records' commit, hold a file called `.trommel-check`, and have no tracked change. Its
// node_modules must be its own, with links that lead to its own workspace members.
//
// It does not cover folder listings, files that are absent, or packages: only the content of tracked files.
// Symlinks and submodules are left as they are. A test that fails with nothing overwritten is `unstable`, which
// says nothing about its record. For a miss, the file is found by halving, so where only two files together change
// the outcome, it names one of them.
//
// Prints canonical JSON, and exits 1 on a miss, or when nothing was checked.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { canonicalJson, canonicalJsonPretty, parseRecords, repoRoot, toRepoPath, type TestRecord } from '@trommel/core';

import { checkRecord, copyProblem, sampleRecords, spoil } from '../scripts/lib/closure-check.ts';

const USAGE =
  'usage: node bench/record-closure-check.ts <records> [--sample <n>] [--seed <n>] [--shard <i>/<n>] -- <vitest command>';
const MARKER = '.trommel-check';
/** What Vite and Vitest keep between runs, in the node_modules of a package. */
const CACHES = ['.vite', '.vitest-cache', '.experimental-vitest-cache'];
const RUN_LIMIT_MS = 300_000;

interface JsonReport {
  readonly testResults: readonly {
    readonly name: string;
    readonly status: string;
    readonly message?: string;
    readonly assertionResults: readonly {
      readonly fullName: string;
      readonly status: string;
      readonly failureMessages?: readonly string[] | null;
    }[];
  }[];
}

const dashes = process.argv.indexOf('--');
const [program, ...programArgs] = dashes < 0 ? [] : process.argv.slice(dashes + 1);
const { values, positionals } = parseArgs({
  args: process.argv.slice(2, dashes < 0 ? undefined : dashes),
  allowPositionals: true,
  options: { sample: { type: 'string' }, seed: { type: 'string', default: '1' }, shard: { type: 'string', default: '1/1' } },
});
const shard = /^([1-9]\d*)\/([1-9]\d*)$/.exec(values.shard);
const size = values.sample === undefined ? Infinity : Number(values.sample);
const seed = Number(values.seed);
if (program === undefined || positionals.length !== 1 || shard === null || !(size >= 1) || !Number.isInteger(seed)) {
  throw new Error(USAGE);
}
const file = parseRecords(readFileSync(positionals[0]!, 'utf8'));
const cwd = process.cwd();
const root = await repoRoot(cwd);
const git = (...args: readonly string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

if (!existsSync(join(root, MARKER))) {
  throw new Error(`${root} has no ${MARKER}: this check overwrites files, so it runs only in a copy made for it`);
}
const dirty = git('status', '--porcelain', '--untracked-files=no');
if (dirty !== '') {
  throw new Error(`${root} has tracked changes, which this check would overwrite:\n${dirty}`);
}
const head = git('rev-parse', 'HEAD').trim();
if (file.records.some(({ snapshot }) => snapshot.commit !== head)) {
  throw new Error(`${root} is at ${head}, which is not the commit of every record`);
}

const tracked = git('ls-files', '--stage', '-z')
  .split('\0')
  .flatMap((entry) => /^100(?:644|755) [0-9a-f]+ 0\t(.*)$/s.exec(entry)?.[1] ?? []);
const manifests = tracked.filter((path) => /(?:^|\/)package\.json$/.test(path));
const problem = copyProblem(root, manifests);
if (problem !== null) {
  throw new Error(problem);
}
const packageDirs = manifests.map((path) => join(root, dirname(path)));
const caches = [...new Set([root, cwd, ...packageDirs])].flatMap((dir) => CACHES.map((name) => join(dir, 'node_modules', name)));

/** What the test did, and why it failed if it did. */
interface Ran {
  readonly outcomes: string;
  readonly passed: boolean;
  readonly reason: string;
}

const scratch = mkdtempSync(join(tmpdir(), 'trommel-closure-check-'));
// Git reads the attributes of the work tree, and those decide the line endings of what it writes.
const attributes = tracked.filter((path) => /(?:^|\/)\.gitattributes$/.test(path));
const restore = (): void => {
  for (const paths of [attributes, ['.']]) {
    if (paths.length > 0) {
      git('checkout', '--quiet', '--force', 'HEAD', '--', ...paths);
    }
  }
};

function runWith(record: TestRecord, spoiled: readonly string[]): Ran {
  restore();
  for (const cache of caches) {
    rmSync(cache, { recursive: true, force: true });
  }
  for (const path of spoiled) {
    spoil(root, path);
  }
  const reportPath = join(scratch, 'report.json');
  rmSync(reportPath, { force: true });
  const args = [
    ...programArgs,
    resolve(root, record.test),
    ...(record.project === '' ? [] : ['--project', record.project]),
    '--reporter=json',
    `--outputFile.json=${reportPath}`,
  ];
  const child = spawnSync(program!, args, { cwd, encoding: 'utf8', timeout: RUN_LIMIT_MS, maxBuffer: 1 << 28 });
  const report = existsSync(reportPath) ? (JSON.parse(readFileSync(reportPath, 'utf8')) as JsonReport) : { testResults: [] };
  // The path is a filter that other files may match too, and one of those may be overwritten.
  const own = report.testResults.filter(({ name }) => toRepoPath(root, name) === record.test);
  const status = own.length === report.testResults.length ? child.status : null;
  const cases = own.flatMap(({ assertionResults }) => assertionResults);
  const failure =
    own.find(({ message }) => message !== undefined && message !== '')?.message ??
    cases.find(({ failureMessages }) => (failureMessages?.length ?? 0) > 0)?.failureMessages?.[0];
  return {
    outcomes: canonicalJson([
      status,
      own.map((entry) => entry.status).sort(),
      cases.map((entry) => `${entry.fullName}\0${entry.status}`).sort(),
    ]),
    passed: own.length > 0 && own.every((entry) => entry.status === 'passed') && (status === null || status === 0),
    reason: (failure ?? `exit ${child.status ?? child.signal ?? 'unknown'}: ${child.stderr.trim()}`).slice(0, 600),
  };
}

const picked = sampleRecords(file, size, seed).filter((_, i) => i % Number(shard[2]) === Number(shard[1]) - 1);
const verdicts = { holds: 0, miss: 0, unstable: 0 };
const misses: { project: string; test: string; file: string; reason: string }[] = [];
const unstable: { project: string; test: string; reason: string }[] = [];
let runs = 0;
try {
  for (const [i, record] of picked.entries()) {
    const started = performance.now();
    const { project, test } = record;
    let recorded = '';
    let reason = '';
    const verdict = checkRecord(record, {
      tracked,
      run: (spoiled) => {
        runs++;
        const ran = runWith(record, spoiled);
        // A record is of a test that passed, so what the test does now with nothing overwritten stands for its pass.
        if (spoiled.length === 0) {
          recorded = ran.outcomes;
        }
        const same = ran.passed && ran.outcomes === recorded;
        if (!same) {
          ({ reason } = ran);
        }
        return same;
      },
    });
    verdicts[verdict.kind]++;
    if (verdict.kind === 'miss') {
      misses.push({ project, test, file: verdict.file, reason });
    } else if (verdict.kind === 'unstable') {
      unstable.push({ project, test, reason });
    }
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    process.stderr.write(`${i + 1}/${picked.length} ${verdict.kind} ${project} ${test} ${seconds} s\n`);
  }
} finally {
  restore();
  rmSync(scratch, { recursive: true, force: true });
}

process.stdout.write(
  canonicalJsonPretty({
    records: file.records.length,
    unflagged: file.records.filter((record) => record.flags.length === 0).length,
    sample: values.sample === undefined ? null : { size, seed },
    shard: values.shard,
    checked: picked.length,
    runs,
    trackedFiles: tracked.length,
    verdicts,
    misses,
    unstable,
  }),
);
process.exitCode = misses.length > 0 || picked.length === 0 ? 1 : 0;
