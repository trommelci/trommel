// Builds the map of a golden commit the way a user would: through the CLI's `graph` command, once
// for the canonical JSON and once for the SMAP file, so both are what the shipped engine writes.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '@trommel/cli/src/cli.ts';
import type { TrommelMap } from '@trommel/core';

export interface Built {
  readonly map: TrommelMap;
  /** The CLI's stdout without its final newline: `canonicalJson(map)`. */
  readonly json: string;
  readonly smap: Uint8Array;
}

async function cli(repoDir: string, argv: string[]): Promise<string> {
  let stdout = '';
  let stderr = '';
  const status = await run(argv, {
    cwd: repoDir,
    env: process.env,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  if (status !== 0) {
    throw new Error(`trommel ${argv.join(' ')} exited with ${status}: ${stderr.trim()}`);
  }
  return stdout;
}

export async function buildGolden(repoDir: string, commit: string, scratch: string): Promise<Built> {
  const out = await cli(repoDir, ['graph', '--rev', commit]);
  const json = out.endsWith('\n') ? out.slice(0, -1) : out;
  const file = join(scratch, 'golden.smap');
  await cli(repoDir, ['graph', '--rev', commit, '--out', file]);
  return { map: JSON.parse(json) as TrommelMap, json, smap: new Uint8Array(readFileSync(file)) };
}
