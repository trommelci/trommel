#!/usr/bin/env node
// The golden graphs command line (spec §6, §7, §9):
//
//   node tools/golden/src/main.ts fetch  [--from <dir>] [--cache <dir>] [--only <name>] [--root <dir>]
//   node tools/golden/src/main.ts update [--cache <dir>] [--only <name>] [--root <dir>]
//   node tools/golden/src/main.ts check  [--cache <dir>] [--only <name>] [--root <dir>]
//
// Exit 0 when clean, 1 on drift, an unaccepted disagreement or a stale accepted entry, 2 on a usage
// or setup error. Only `fetch` touches the network or a source clone.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { repoRoot } from '@trommel/core';
import { parseAccepted } from './accepted.ts';
import type { Accepted } from './accepted.ts';
import { dirName, parsePins, PinError } from './pins.ts';
import type { Pin } from './pins.ts';
import { analyzePin, SetupError } from './run.ts';
import type { PinResult } from './run.ts';
import { diffSummaries } from './summary.ts';
import type { Summary } from './summary.ts';
import { CONFIG_NAME, fetchPin, TreeError, verifyPin, withoutGitVariables } from './tree.ts';

export interface Io {
  readonly cwd: string;
  stdout(text: string): void;
  stderr(text: string): void;
}

const USAGE = `usage: golden <fetch|update|check> [--root <dir>] [--cache <dir>] [--only <name>] [--from <dir>]
  fetch   bring the pinned trees into the cache (--from: a directory of local clones; fetch only)
  update  rebuild summary.json of each repository
  check   compare a fresh build with the committed summaries and the accepted lists
`;

class UsageError extends Error {
  override readonly name = 'UsageError';
}

/** One finding or accepted entry on a line: what it is about, then its detail. */
function describe(item: { check: string; file: string; line?: number; specifier: string | null; mode?: string; expected?: string }, tail: string): string {
  const at = item.line !== undefined && item.line > 0 ? `${item.file}:${item.line}` : item.file;
  const mode = item.mode === undefined ? '' : ` [${item.mode}]`;
  const expected = item.expected === undefined ? '' : ` -> ${item.expected}`;
  return `${item.check} ${at} ${item.specifier ?? '(no specifier)'}${mode}${expected}${tail}`;
}

const describeEntry = (entry: Accepted): string => describe(entry, ` (${entry.class}: ${entry.reason})`);

function readAccepted(path: string, name: string): Accepted[] {
  if (!existsSync(path)) {
    return [];
  }
  try {
    return parseAccepted(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new SetupError(`${name}: ${path}: ${(error as Error).message}`);
  }
}

interface Selection {
  readonly root: string;
  readonly cache: string;
  readonly pins: Pin[];
}

async function select(values: { root?: string; cache?: string; only?: string }, io: Io): Promise<Selection> {
  const root = values.root === undefined ? join(import.meta.dirname, '..') : resolve(io.cwd, values.root);
  const file = join(root, 'repos.json');
  if (!existsSync(file)) {
    throw new UsageError(`${file} does not exist`);
  }
  const all = parsePins(readFileSync(file, 'utf8'));
  const pins = values.only === undefined ? all : all.filter((pin) => pin.name === values.only);
  if (pins.length === 0) {
    throw new UsageError(`--only ${values.only ?? ''}: no such repository in ${file} (${all.map((pin) => pin.name).join(', ')})`);
  }
  let cache: string;
  if (values.cache === undefined) {
    try {
      cache = join(await repoRoot(root), '.trommel', 'golden');
    } catch {
      throw new UsageError(`${root} is not inside a git repository, so --cache is needed`);
    }
  } else {
    cache = resolve(io.cwd, values.cache);
  }
  return { root, cache, pins };
}

async function fetchAll(selection: Selection, from: string | null, io: Io): Promise<number> {
  let failed = false;
  for (const pin of selection.pins) {
    try {
      await fetchPin(pin, selection.cache, from);
      io.stdout(`${pin.name}: ${pin.commit} ready\n`);
    } catch (error) {
      if (!(error instanceof TreeError)) {
        throw error;
      }
      failed = true;
      io.stderr(`golden: ${error.message}\n`);
    }
  }
  return failed ? 2 : 0;
}

/** The results of every selected pin, or the setup errors found: nothing is written on an error. */
async function analyzeAll(selection: Selection, io: Io): Promise<{ pin: Pin; dir: string; result: PinResult }[] | null> {
  const results: { pin: Pin; dir: string; result: PinResult }[] = [];
  let failed = false;
  for (const pin of selection.pins) {
    const dir = join(selection.root, 'repos', dirName(pin));
    const configPath = join(dir, CONFIG_NAME);
    try {
      const repo = await verifyPin(pin, selection.cache);
      if (repo === null) {
        throw new SetupError(`${pin.name}: no verified tree of ${pin.commit} in ${selection.cache}; run fetch first`);
      }
      if (!existsSync(configPath)) {
        throw new SetupError(`${pin.name}: ${configPath} does not exist`);
      }
      const accepted = readAccepted(join(dir, 'accepted.json'), pin.name);
      results.push({ pin, dir, result: await analyzePin(pin, repo, readFileSync(configPath), configPath, accepted) });
    } catch (error) {
      if (!(error instanceof SetupError)) {
        throw error;
      }
      failed = true;
      io.stderr(`golden: ${error.message}\n`);
    }
  }
  return failed ? null : results;
}

/** Prints what a person has to act on or know; returns whether anything is unaccepted or stale. */
export function report(pin: Pin, result: PinResult, io: Io): boolean {
  const { summary, applied } = result;
  const { check } = summary;
  io.stdout(
    `${pin.name}: ${check.files} files, ${check.unparsed} unparsed, ${check.sites} sites, ${check.resolutions} resolutions, ` +
      `${check.disagreements} disagreements (${check.accepted} accepted, ${check.open} open, ${applied.unaccepted.length} unaccepted), ${applied.stale.length} stale\n`,
  );
  for (const finding of applied.unaccepted) {
    io.stdout(`  unaccepted: ${describe(finding, `: ${finding.detail}`)}\n`);
  }
  for (const entry of applied.stale) {
    io.stdout(`  stale: ${describeEntry(entry)}\n`);
  }
  result.accepted.forEach((entry, i) => {
    if (entry.class === 'open' && applied.absorbed[i]! > 0) {
      io.stdout(`  open: ${describeEntry(entry)}, absorbing ${applied.absorbed[i]!} findings\n`);
    }
  });
  return applied.unaccepted.length > 0 || applied.stale.length > 0;
}

/** The diff lines of a committed summary text; a text that is no summary (conflict markers, an older shape) has none. */
function diffLines(committed: string, current: Summary): string[] {
  try {
    return diffSummaries(JSON.parse(committed) as Summary, current);
  } catch {
    return ['the committed summary.json cannot be read as a summary'];
  }
}

export async function main(argv: readonly string[], io: Io): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: { root: { type: 'string' }, cache: { type: 'string' }, only: { type: 'string' }, from: { type: 'string' } },
    });
    const [command, ...extra] = positionals;
    if ((command !== 'fetch' && command !== 'update' && command !== 'check') || extra.length > 0) {
      throw new UsageError('expected one command: fetch, update or check');
    }
    if (values.from !== undefined && command !== 'fetch') {
      throw new UsageError('--from belongs to fetch only: update and check never fetch');
    }
    const selection = await select(values, io);
    if (command === 'fetch') {
      return await fetchAll(selection, values.from === undefined ? null : resolve(io.cwd, values.from), io);
    }

    const analyzed = await analyzeAll(selection, io);
    if (analyzed === null) {
      return 2;
    }
    let failed = false;
    for (const { pin, dir, result } of analyzed) {
      const summaryPath = join(dir, 'summary.json');
      failed = report(pin, result, io) || failed;
      if (command === 'update') {
        mkdirSync(dirname(summaryPath), { recursive: true });
        writeFileSync(summaryPath, result.rendered);
      } else if (!existsSync(summaryPath)) {
        io.stdout(`  ${summaryPath} is missing; run update\n`);
        failed = true;
      } else {
        const committed = readFileSync(summaryPath, 'utf8');
        if (committed !== result.rendered) {
          failed = true;
          io.stdout(`  summary.json differs from a fresh build; run update and review the diff\n`);
          for (const line of diffLines(committed, result.summary)) {
            io.stdout(`    ${line}\n`);
          }
        }
      }
    }
    return failed ? 1 : 0;
  } catch (error) {
    const usage = error instanceof UsageError || (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS') === true;
    if (usage || error instanceof PinError) {
      io.stderr(`golden: ${(error as Error).message}\n${usage ? USAGE : ''}`);
      return 2;
    }
    throw error;
  }
}

/** Whether this file is the program being run. Node builds import.meta.url from the realpath of the
 * main module and leaves process.argv[1] as given, so both are resolved through links to compare them. */
function isEntry(): boolean {
  const given = process.argv[1];
  return given !== undefined && realpathSync(given) === realpathSync(fileURLToPath(import.meta.url));
}

if (isEntry()) {
  // The engine and the oracle run git with this process's environment, so the caller's GIT_
  // variables leave it before anything runs: a hook's GIT_DIR would point them at another repository.
  const kept = withoutGitVariables(process.env);
  for (const name of Object.keys(process.env)) {
    if (!(name in kept)) {
      Reflect.deleteProperty(process.env, name);
    }
  }
  process.exitCode = await main(process.argv.slice(2), {
    cwd: process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
