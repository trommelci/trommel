// What native code reads leaves no event of its own (DECISIONS 66 item 17).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { esbuildRequests } from '../src/bundlers.ts';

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

/** A packet as esbuild's library writes it: its length, its id, then one tagged value. */
function packet(id: number, value: unknown, response = false): Buffer {
  const size = (n: number): Buffer => {
    const out = Buffer.alloc(4);
    out.writeUInt32LE(n);
    return out;
  };
  const text = (t: string): Buffer => Buffer.concat([size(Buffer.byteLength(t)), Buffer.from(t)]);
  const tagged = (v: unknown): Buffer => {
    const of = (tag: number, ...rest: Buffer[]): Buffer => Buffer.concat([Buffer.from([tag]), ...rest]);
    if (v === null) return of(0);
    if (typeof v === 'boolean') return of(1, Buffer.from([Number(v)]));
    if (typeof v === 'number') return of(2, size(v));
    if (typeof v === 'string') return of(3, text(v));
    if (v instanceof Uint8Array) return of(4, size(v.length), Buffer.from(v));
    if (Array.isArray(v)) return of(5, size(v.length), ...v.map(tagged));
    const entries = Object.entries(v as object);
    return of(6, size(entries.length), ...entries.flatMap(([key, item]) => [text(key), tagged(item)]));
  };
  const body = Buffer.concat([size((id << 1) | Number(response)), tagged(value)]);
  return Buffer.concat([size(body.length), body]);
}

describe('the requests of an esbuild service', () => {
  const root = tmpdir();
  const request = (over: object = {}): object => ({
    command: 'build',
    key: 0,
    entries: [['', 'a.js']],
    flags: ['--bundle'],
    stdinContents: null,
    absWorkingDir: root,
    context: false,
    ...over,
  });
  const read = (chunks: readonly Uint8Array[]): { builds: unknown[]; reads: string[]; pending: boolean } => {
    const builds: unknown[] = [];
    const reads: string[] = [];
    const reader = esbuildRequests(
      (entries) => builds.push(entries),
      (path) => reads.push(path),
    );
    for (const chunk of chunks) {
      reader.write(chunk);
    }
    return { builds, reads, pending: reader.pending() };
  };

  it('are read however the writes are split or joined', () => {
    const two = Buffer.concat([packet(0, request()), packet(1, request({ entries: [['out', 'b.js']] }))]);
    const expected = { builds: [[join(root, 'a.js')], [join(root, 'b.js')]], reads: [], pending: false };
    expect(read([two])).toEqual(expected);
    expect(read([...two].map((byte) => Buffer.from([byte])))).toEqual(expected);
    expect(read([two.subarray(0, 9)])).toEqual({ builds: [], reads: [], pending: true });
  });

  it('count as a build of unknown files when they cannot be read, or their command is not known', () => {
    const unknown = (value: unknown): unknown[] => read([packet(0, value)]).builds;
    expect(unknown(request({ stdinContents: Buffer.from('x') }))).toEqual([null]);
    expect(unknown(request({ context: true }))).toEqual([null]);
    expect(unknown(request({ flags: ['--inject:a.js'] }))).toEqual([null]);
    expect(unknown(request({ entries: 'a.js' }))).toEqual([null]);
    expect(unknown({ command: 'serve', key: 0 })).toEqual([null]);
    expect(unknown({ command: 'resolve', key: 0 })).toEqual([null]);
    expect(unknown('build')).toEqual([null]);
    const broken = packet(0, request());
    broken[8] = 99;
    expect(read([broken]).builds).toEqual([null]);
  });

  it('read no file for a transform, a message or a metafile, nor in an answer to the service', () => {
    const quiet = [{ command: 'transform', inputFS: false }, { command: 'format-msgs' }, { command: 'analyze-metafile' }, { command: 'error' }];
    expect(read(quiet.map((value, id) => packet(id, value)))).toEqual({ builds: [], reads: [], pending: false });
    expect(read([packet(0, request(), true)]).builds).toEqual([]);
    // A large input goes through a file.
    const big = { command: 'transform', inputFS: true, input: Buffer.from(join(root, 'big.js')) };
    expect(read([packet(0, big)])).toEqual({ builds: [], reads: [join(root, 'big.js')], pending: false });
  });
});
