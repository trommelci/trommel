#!/usr/bin/env node
// Two records files of one commit, compared test by test and node by node (design §9.3).
//
//   node bench/record-compare.ts <a> <b>
//
// Prints canonical JSON. A key of `tests` is the project and the test, with a NUL between them.
import { readFileSync } from 'node:fs';

import { canonicalJsonPretty, parseRecords } from '@trommel/core';

import { compareRecordFiles } from '../scripts/lib/record-compare.ts';

const [a, b] = process.argv.slice(2).map((path) => parseRecords(readFileSync(path, 'utf8')));
if (a === undefined || b === undefined) {
  throw new Error('usage: node bench/record-compare.ts <a> <b>');
}
process.stdout.write(canonicalJsonPretty(compareRecordFiles(a, b)));
