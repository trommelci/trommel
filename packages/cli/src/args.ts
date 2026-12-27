// Command-line parsing: node:util parseArgs per subcommand, so the CLI stays dependency-free.
import { parseArgs } from 'node:util';

import type { Mode } from './config.ts';

export type Command =
  | { readonly name: 'help'; readonly topic?: string }
  | { readonly name: 'version' }
  | { readonly name: 'graph'; readonly rev: string; readonly out: string | null }
  | { readonly name: 'diff'; readonly base: string; readonly head: string }
  // explain's `map` is null without --map: it then reads MAP_DIR at the repository root.
  | { readonly name: 'explain'; readonly test: string; readonly to: string | null; readonly map: string | null; readonly head: string; readonly json: boolean }
  | { readonly name: 'record'; readonly out: string; readonly config: string | null; readonly command: readonly string[] }
  | { readonly name: 'record-merge'; readonly files: readonly string[]; readonly out: string }
  | { readonly name: 'plan'; readonly mode: Mode | null; readonly static: boolean; readonly map: string; readonly head: string; readonly shards: number | null };

export class UsageError extends Error {
  override readonly name = 'UsageError';
}

const MODES: readonly string[] = ['safe', 'shadow', 'budget'];

/** The default --map. `plan` reads it from the current directory, `explain` from the repository root. */
export const MAP_DIR = '.trommel/map';

export const USAGE = `Usage: trommel <command> [options]

Commands:
  graph [--rev <rev>] [--out <file>]
      Build the static impact graph of a revision (default HEAD). With --out, write it to
      <file> as a SMAP map; without, print it as canonical JSON.
      Day-to-day: trommel graph --out .trommel/map/map.smap
  diff <base> <head>
      Print the snapshot difference between two revisions: files, directory listings and
      packages, as canonical JSON.
  plan --mode shadow --static [--map <dir>] [--head <rev>] [--shards <n>]
      Select the tests a change can affect, from <dir>/map.smap (default .trommel/map) to
      <head> (default HEAD). --shadow is short for --mode shadow. With GITHUB_OUTPUT set it
      writes the outputs matrix and count; with GITHUB_STEP_SUMMARY, a summary. Without a
      usable map it plans every test and exits 0.

      M1 has no test records, so no skip can be proven safe: every would-skip is unproven static
      reachability, --static runs in shadow mode only, and shadow mode runs every test.

  record [--out <file>] [--config <file>] -- <command…>
      Run Vitest with Trommel's recorder and write test records to <file> (default
      .trommel/records.json) and a run report beside it (.report.json). --config supplies
      a trommel.config.json when HEAD does not have one.
  record merge <file…> --out <file>
      Merge records files from shards into one. The result does not depend on the order of
      the files.

  explain <test> [--to <file|node>] [--map <dir>] [--head <rev>] [--json]
      Explain what the static plan decides for one test file, and why: every changed or
      uncertain node it reaches, with a path to each, or why it is forced or would be
      skipped. The plan is from <dir>/map.smap (default .trommel/map under the repository
      root) to <head> (default HEAD). --to prints the test's path to a file or a map node;
      name a directory as a node, d:<dir>. --json prints the explanation as canonical JSON.
      The test, a --to file and a --map given are relative to the current directory.

Options:
  -h, --help     Show this help (or a command's)
  --version      Print the version
`;

export function parseCommand(argv: readonly string[]): Command {
  const [name, ...rest] = argv;
  if (name === undefined || name === '-h' || name === '--help') {
    return { name: 'help' };
  }
  if (name === 'help') {
    return rest[0] === undefined ? { name: 'help' } : { name: 'help', topic: rest[0] };
  }
  if (name === '--version') {
    return { name: 'version' };
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    return { name: 'help', topic: name };
  }
  switch (name) {
    case 'graph': {
      const { values, positionals } = parse(rest, { rev: { type: 'string' }, out: { type: 'string' } });
      if (positionals.length > 0) {
        throw new UsageError('graph takes no arguments; use --rev <rev>');
      }
      return { name: 'graph', rev: values.rev ?? 'HEAD', out: values.out ?? null };
    }
    case 'diff': {
      const { positionals } = parse(rest, {});
      if (positionals.length !== 2) {
        throw new UsageError('diff takes two revisions: trommel diff <base> <head>');
      }
      return { name: 'diff', base: positionals[0]!, head: positionals[1]! };
    }
    case 'plan': {
      const { values, positionals } = parse(rest, {
        mode: { type: 'string' },
        shadow: { type: 'boolean' },
        static: { type: 'boolean' },
        map: { type: 'string' },
        head: { type: 'string' },
        shards: { type: 'string' },
      });
      if (positionals.length > 0) {
        throw new UsageError('plan takes no arguments');
      }
      if (values.mode !== undefined && !MODES.includes(values.mode)) {
        throw new UsageError('--mode must be safe, shadow or budget');
      }
      if (values.shadow === true && values.mode !== undefined && values.mode !== 'shadow') {
        throw new UsageError(`--shadow and --mode ${values.mode} contradict each other`);
      }
      let shards: number | null = null;
      if (values.shards !== undefined) {
        shards = Number(values.shards);
        if (!/^\d+$/.test(values.shards) || shards < 1 || shards > 256) {
          throw new UsageError('--shards must be an integer from 1 to 256');
        }
      }
      return {
        name: 'plan',
        mode: values.shadow === true ? 'shadow' : ((values.mode as Mode | undefined) ?? null),
        static: values.static === true,
        map: values.map ?? MAP_DIR,
        head: values.head ?? 'HEAD',
        shards,
      };
    }
    case 'explain': {
      const { values, positionals } = parse(rest, {
        to: { type: 'string' },
        map: { type: 'string' },
        head: { type: 'string' },
        json: { type: 'boolean' },
      });
      if (positionals.length !== 1) {
        throw new UsageError('explain takes one test file: trommel explain <test>');
      }
      return { name: 'explain', test: positionals[0]!, to: values.to ?? null, map: values.map ?? null, head: values.head ?? 'HEAD', json: values.json === true };
    }
    case 'record': {
      if (rest[0] === 'merge') {
        const { values, positionals } = parse(rest.slice(1), { out: { type: 'string' } });
        if (positionals.length === 0) {
          throw new UsageError('record merge takes at least one file: trommel record merge <file…> --out <file>');
        }
        if (values.out === undefined) {
          throw new UsageError('record merge needs --out <file>');
        }
        return { name: 'record-merge', files: positionals, out: values.out };
      }
      const sep = rest.indexOf('--');
      if (sep === -1) {
        throw new UsageError('trommel record needs -- before the command: trommel record [--out <file>] [--config <file>] -- <command…>');
      }
      const { values, positionals } = parse(rest.slice(0, sep), { out: { type: 'string' }, config: { type: 'string' } });
      if (positionals.length > 0) {
        throw new UsageError('record takes no arguments before --');
      }
      const cmd = rest.slice(sep + 1);
      if (cmd.length === 0) {
        throw new UsageError('record needs a command after --: trommel record [--out <file>] -- <command…>');
      }
      return { name: 'record', out: values.out ?? '.trommel/records.json', config: values.config ?? null, command: cmd };
    }
    default:
      throw new UsageError(`unknown command ${JSON.stringify(name)}`);
  }
}

/**
 * The mode a plan runs in. Kickoff gap 1: with no test records no skip can be proven safe
 * (ADR-0005), so a static plan is shadow only, and plans without --static do not exist yet.
 */
export function planMode(flags: { readonly mode: Mode | null; readonly static: boolean }, configured: Mode | undefined): 'shadow' {
  const mode = flags.mode ?? configured ?? 'shadow';
  if (!flags.static) {
    throw new UsageError('plan needs --static: selection from test records arrives with M2 and M3');
  }
  if (mode === 'safe') {
    throw new UsageError('--static cannot prove a skip safe: without test records every would-skip is unproven static reachability (ADR-0005). Use --mode shadow.');
  }
  if (mode === 'budget') {
    throw new UsageError('budget mode needs test records and durations (M7); use --mode shadow');
  }
  return mode;
}

function parse<T extends Record<string, { type: 'string' | 'boolean' }>>(args: readonly string[], options: T) {
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}
