#!/usr/bin/env node
// What a `trommel record` run of this repository produced: records, flags and closure sizes.
//
//   node bench/records-summary.ts <records> <report>
//
// The static analysis is built as `trommel graph` builds it, at the commit the records name (HEAD when
// they are fresh). Prints canonical JSON; record results under bench/results/.
import { readFileSync } from 'node:fs';

import {
  analyzeStatic,
  canonicalJsonPretty,
  isLexed,
  isStylesheet,
  parseRecords,
  readBlobs,
  repoRoot,
  summarizeRecords,
  type RunReport,
} from '@trommel/core';

import { configOf, snapshotAt } from '../packages/cli/src/cli.ts';
import { discoverTests, rulesOf } from '../packages/cli/src/config.ts';

const [recordsPath, reportPath] = process.argv.slice(2);
if (recordsPath === undefined || reportPath === undefined) {
  throw new Error('usage: node bench/records-summary.ts <records> <report>');
}
const records = parseRecords(readFileSync(recordsPath, 'utf8'));
const report = JSON.parse(readFileSync(reportPath, 'utf8')) as RunReport;
const commits = [...new Set(records.records.map((record) => record.snapshot.commit))];
if (commits.length !== 1) {
  throw new Error(`the records must name one commit, not ${commits.length}`);
}

const snapshot = await snapshotAt(await repoRoot(process.cwd()), commits[0]!);
const config = configOf(snapshot);
const rules = rulesOf(config);
const files = snapshot.vfs.files();
const read = [...files.filter(isLexed), ...files.filter(isStylesheet)];
const blobs = await readBlobs(snapshot.root, read.map((path) => snapshot.vfs.oid(path)!));
const analysis = analyzeStatic({
  objectFormat: snapshot.objectFormat,
  index: snapshot.index,
  vfs: snapshot.vfs,
  sources: new Map(read.map((path) => [path, blobs.get(snapshot.vfs.oid(path)!)!])),
  tests: discoverTests(files, config).tests,
  global: rules.global,
  declared: rules.declared,
  config: snapshot.config?.oid ?? null,
  aliases: rules.aliases,
});

process.stdout.write(canonicalJsonPretty(summarizeRecords(records, report, analysis)));
