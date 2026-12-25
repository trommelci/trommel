// What native code reads leaves no event of its own (DECISIONS 66 item 17).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type { Captured } from '../src/payload.ts';
import { cleanEnv } from './helpers/clean-env.ts';

const CHILD = join(import.meta.dirname, 'helpers', 'native-child.ts');

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0, dirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTmp(files: Readonly<Record<string, string>> = {}): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'trommel-native-')));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(join(dir, name), text);
  }
  return dir;
}

function runChild(scenario: string, tmp: string): unknown {
  const res = spawnSync(process.execPath, [CHILD, scenario, tmp], { env: cleanEnv(), encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`native-child ${scenario} failed (${res.status}):\n${res.stderr}\n${res.stdout}`);
  }
  expect(res.stderr).toBe('');
  return JSON.parse(res.stdout) as unknown;
}

describe('process.loadEnvFile', () => {
  it('logs a read of each file it names, a missing one too, and behaves as before', { timeout: 120_000 }, () => {
    const tmp = makeTmp({ '.env': 'FROM_DEFAULT=1\n', 'a.env': 'FROM_A=2\n', 'b.env': 'FROM_B=3\n', 'c.env': 'FROM_C=4\n' });
    const out = runChild('load-env-file', tmp) as {
      plain: unknown;
      wrapped: unknown;
      loaded: readonly string[];
      captured: Captured;
    };
    expect(out.wrapped).toEqual(out.plain);
    expect(out.loaded).toEqual(['1', '2', '3', '4']);
    expect(out.captured.files.map((e) => [e.op, e.path, e.found])).toEqual([
      ['read', join(tmp, '.env'), 'file'],
      ['read', join(tmp, 'a.env'), 'file'],
      ['read', join(tmp, 'b.env'), 'file'],
      ['read', join(tmp, 'c.env'), 'file'],
      ['read', join(tmp, 'missing.env'), null],
    ]);
  });
});
