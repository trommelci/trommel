#!/usr/bin/env node
// Records against Vitest's own dependency store: every repository module Vitest saw a test file load
// must be in that test's closure (design §9.2). A missing one is a recorder bug.
//
//   node bench/record-crosscheck.ts <records> <store>
//
// <store> is the dependencies.json that `vitest run --experimental.recordDependencies` writes under Vite's
// cacheDir (Vitest 5.1); delete it first, so that it holds one run. The modules of a project's config and
// global setup are checked against every record of the project. Vitest leaves node_modules out of the
// store. A flagged record's misses are listed apart. Prints canonical JSON, and exits 1 when any record misses
// a module, flagged or not, or nothing was checked.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { canonicalJsonPretty, parseRecords, repoRoot, toRepoPath } from '@trommel/core';

interface Deps {
  readonly deps: readonly number[];
}

interface Store {
  readonly version: number;
  readonly projects: Readonly<
    Record<
      string,
      {
        readonly modules: readonly string[];
        readonly config?: Deps;
        readonly globalSetup?: Deps;
        readonly files: Readonly<Record<string, Deps>>;
      }
    >
  >;
}

const [recordsPath, storePath] = process.argv.slice(2);
if (recordsPath === undefined || storePath === undefined) {
  throw new Error('usage: node bench/record-crosscheck.ts <records> <store>');
}
const { records, unrecorded } = parseRecords(readFileSync(recordsPath, 'utf8'));
const store = JSON.parse(readFileSync(storePath, 'utf8')) as Store;
if (store.version !== 2) {
  throw new Error(`store version ${store.version} is not 2`);
}
const root = await repoRoot(process.cwd());

// The store's paths are relative to Vitest's root, which is this repository's root.
const repoPath = (file: string): string | null => toRepoPath(root, resolve(root, file));
const recorded = new Set(records.map((record) => `${record.project}\0${record.test}`));
const skipped = new Set(unrecorded.map((entry) => `${entry.project}\0${entry.test}`));
const inStore = new Set<string>();
const outside = new Set<string>();
const modules = new Set<string>();
const misses: { project: string; test: string; file: string }[] = [];
const flaggedMisses: { project: string; test: string; file: string; flags: readonly string[] }[] = [];
const storeWithoutRecord: string[] = [];
let testFiles = 0;
let checked = 0;

for (const [project, held] of Object.entries(store.projects)) {
  const shared = [...(held.config?.deps ?? []), ...(held.globalSetup?.deps ?? [])];
  for (const [file, { deps }] of Object.entries(held.files)) {
    testFiles++;
    const test = repoPath(file)!;
    const key = `${project}\0${test}`;
    inStore.add(key);
    if (!recorded.has(key) && !skipped.has(key)) {
      storeWithoutRecord.push(test);
    }
    for (const record of records.filter((entry) => entry.project === project && entry.test === test)) {
      const closure = new Set(record.closure.map(([node]) => node));
      for (const index of new Set([...deps, ...shared])) {
        const path = repoPath(held.modules[index]!);
        if (path === null) {
          outside.add(held.modules[index]!);
          continue;
        }
        modules.add(path);
        checked++;
        if (closure.has(`f:${path}`)) {
          continue;
        }
        if (record.flags.length === 0) {
          misses.push({ project, test, file: path });
        } else {
          flaggedMisses.push({ project, test, file: path, flags: [...new Set(record.flags.map(([kind]) => kind))] });
        }
      }
    }
  }
}

const recordsWithoutStore = records
  .filter((record) => !inStore.has(`${record.project}\0${record.test}`))
  .map((record) => record.test);

process.stdout.write(
  canonicalJsonPretty({
    records: records.length,
    storeTestFiles: testFiles,
    modules: modules.size,
    checked,
    misses,
    flaggedMisses,
    storeWithoutRecord,
    recordsWithoutStore,
    outsideRepository: [...outside].sort(),
  }),
);
process.exitCode = misses.length + flaggedMisses.length > 0 || checked === 0 ? 1 : 0;
