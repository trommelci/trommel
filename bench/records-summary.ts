#!/usr/bin/env node
// What a `trommel record` run produced: records, flags and closure sizes.
//
//   node bench/records-summary.ts [--config <file>] <records> <report>
//
// It runs in the recorded repository. The static analysis is built as `trommel graph` builds it, at the commit
// the records name (HEAD when they are fresh), with that commit's config or with the file that
// `trommel record --config` was given. Another config would give wrong counts without a sign, so it is refused.
// Prints canonical JSON; record results under bench/results/.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import {
  analyzeStatic,
  canonicalJsonPretty,
  flagDetails,
  isLexed,
  isStylesheet,
  parseRecords,
  readBlobs,
  repoRoot,
  summarizeRecords,
  type RunReport,
} from '@trommel/core';

import { configOf, snapshotAt } from '../packages/cli/src/cli.ts';
import { CONFIG_FILE, discoverTests, parseConfig, rulesOf } from '../packages/cli/src/config.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { config: { type: 'string' } } });
const [recordsPath, reportPath] = positionals;
if (recordsPath === undefined || reportPath === undefined) {
  throw new Error('usage: node bench/records-summary.ts [--config <file>] <records> <report>');
}
const records = parseRecords(readFileSync(recordsPath, 'utf8'));
const report = JSON.parse(readFileSync(reportPath, 'utf8')) as RunReport;
const commits = [...new Set(records.records.map((record) => record.snapshot.commit))];
if (commits.length !== 1) {
  throw new Error(`the records must name one commit, not ${commits.length}`);
}

const snapshot = await snapshotAt(await repoRoot(process.cwd()), commits[0]!);
const oid = snapshot.config?.oid;
const given = values.config === undefined ? undefined : readFileSync(values.config);
const bytes = given ?? (oid === undefined ? undefined : (await readBlobs(snapshot.root, [oid])).get(oid)!);
const hash = bytes === undefined ? null : createHash('sha256').update(bytes).digest('hex');
const used = new Set(records.records.map((record) => record.config));
if (used.size !== 1 || !used.has(hash)) {
  throw new Error(
    `the records were made with config ${[...used].join(', ')}, and ${values.config ?? `the commit's ${CONFIG_FILE}`} is ${hash ?? 'none'}`,
  );
}
const config = given === undefined ? configOf(snapshot) : parseConfig(given.toString('utf8'));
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
  config:
    given === undefined
      ? (oid ?? null)
      : createHash(snapshot.objectFormat).update(`blob ${given.byteLength}\0`).update(given).digest('hex'),
  aliases: rules.aliases,
});

process.stdout.write(
  canonicalJsonPretty({ ...summarizeRecords(records, report, analysis), flagDetails: flagDetails(records, 20) }),
);
