// What native code reads leaves no event of its own (DECISIONS 66 item 17).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type { Captured } from '../src/payload.ts';
import { cleanEnv } from './helpers/clean-env.ts';
import { installedAddon } from './helpers/installed.ts';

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
  const env = { ...cleanEnv(), NODE_NO_WARNINGS: '1' };
  const res = spawnSync(process.execPath, [CHILD, scenario, tmp], { env, encoding: 'utf8' });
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

describe('native addons', () => {
  const addons = (tmp: string): void => {
    const addon = installedAddon();
    for (const path of [
      'node_modules/sharp/a.node',
      'node_modules/@rolldown/binding-x/b.node',
      'node_modules/@rollup/rollup-x/c.node',
      'node_modules/fsevents/d.node',
      'node_modules/@rolldown/other/e.node',
      'native/f.node',
    ]) {
      fs.mkdirSync(dirname(join(tmp, path)), { recursive: true });
      fs.copyFileSync(addon, join(tmp, path));
    }
  };

  interface Out {
    readonly plain: unknown;
    readonly wrapped: unknown;
    readonly twice: readonly number[];
    readonly failed: string | null;
    readonly first: readonly { readonly reader: string; readonly allowed: boolean }[];
    readonly second: readonly unknown[];
  }

  it.each([
    { scenario: 'addons-main', exempt: ['@rolldown/binding-x', '@rollup/rollup-x', 'fsevents'] },
    { scenario: 'addons-worker', exempt: [] },
  ])('lists every addon a process loads, and allows only the three exemptions of the main one: $scenario', { timeout: 120_000 }, ({ scenario, exempt }) => {
    const tmp = makeTmp();
    addons(tmp);
    const out = runChild(scenario, tmp) as Out;
    expect(out.wrapped).toEqual(out.plain);
    expect(out.twice[0]).toBeGreaterThan(0);
    expect(out.twice[1]).toBe(out.twice[0]);
    expect(out.failed).not.toBeNull();
    const readers = new Map(out.first.map((n) => [n.reader.replaceAll('\\', '/'), n.allowed]));
    const names = ['sharp', '@rolldown/binding-x', '@rollup/rollup-x', 'fsevents', '@rolldown/other'];
    for (const name of names) {
      expect(readers.get(name), name).toBe(exempt.includes(name));
    }
    expect(readers.get(join(tmp, 'native', 'f.node').replaceAll('\\', '/'))).toBe(false);
    // A process or thread keeps what it loaded: each later window holds it too.
    expect(out.second).toEqual(out.first);
  });
});

describe('built-ins that open files themselves', () => {
  it('lists node:sqlite, node:wasi and node:ffi once loaded, by their exact names, and says when it cannot look', { timeout: 120_000 }, () => {
    const reader = (name: string): object => ({ reader: name, allowed: false });
    const out = runChild('builtins', makeTmp()) as Record<string, readonly { readonly reader: string }[]>;
    expect(out['start']).toEqual([]);
    // `internal/crypto/diffiehellman` contains "ffi" and is no `node:ffi`.
    expect(out['crypto']).toEqual([]);
    expect(out['wasi']).toEqual([reader('node:wasi')]);
    expect(out['sqlite']).toEqual([reader('node:sqlite'), reader('node:wasi')]);
    expect(out['missing']).toEqual([reader('process.moduleLoadList')]);
  });
});
