import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Pin } from '../src/pins.ts';
import { fetchPin, goldenCommit, TreeError, verifyPin } from '../src/tree.ts';
import { makeRepo, removeDir } from './repo.ts';

const made: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'golden-tree-'));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) {
    removeDir(dir);
  }
});

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const FILES = { 'src/a.ts': 'export const a = 1;\n', 'package.json': '{"name":"widget"}\n' };
const CONFIG = new TextEncoder().encode('{"entries":["src/a.ts"]}\n');

/** A source clone at <clones>/acme__widget, and the pin that names its commit. */
function fixture(files: Record<string, string> = FILES): { clones: string; cache: string; pin: Pin; source: string } {
  const clones = scratch();
  const source = join(clones, 'acme__widget');
  const { commit, tree } = makeRepo(files, source);
  const pin: Pin = { name: 'acme/widget', url: 'https://github.com/acme/widget.git', commit, tree, objectFormat: 'sha1' };
  return { clones, cache: join(scratch(), 'cache'), pin, source };
}

describe('fetchPin', () => {
  it('fetches from local clones and verifies the tree', async () => {
    const { clones, cache, pin } = fixture();
    const dir = await fetchPin(pin, cache, clones);
    expect(dir).toBe(join(cache, 'acme__widget'));
    expect(git(dir, 'rev-parse', `${pin.commit}^{tree}`)).toBe(pin.tree);
  });

  it('does not fetch again', async () => {
    const { clones, cache, pin, source } = fixture();
    await fetchPin(pin, cache, clones);
    removeDir(source);
    expect(await fetchPin(pin, cache, clones)).toBe(join(cache, 'acme__widget'));
  });

  it("refuses a tree that is not the pin's", async () => {
    const { clones, cache, pin } = fixture();
    const wrong = { ...pin, tree: 'f'.repeat(40) };
    const error = await fetchPin(wrong, cache, clones).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TreeError);
    expect((error as Error).message).toContain('acme/widget');
    expect((error as Error).message).toContain(pin.tree);
    expect((error as Error).message).toContain('f'.repeat(40));
  });

  it('names the repository and commit when the source lacks it', async () => {
    const { clones, cache, pin } = fixture();
    const missing = { ...pin, commit: 'e'.repeat(40) };
    const error = await fetchPin(missing, cache, clones).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TreeError);
    expect((error as Error).message).toMatch(/acme\/widget/);
    expect((error as Error).message).toMatch(/e{40}/);
  });

  it('repairs a cache entry that is not a repository', async () => {
    const { clones, cache, pin } = fixture();
    const target = join(cache, 'acme__widget');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'junk.txt'), 'not a repository');
    await fetchPin(pin, cache, clones);
    expect(git(target, 'rev-parse', `${pin.commit}^{tree}`)).toBe(pin.tree);
    expect(existsSync(join(target, 'junk.txt'))).toBe(false);
  });

  // On Windows a directory cannot be removed while another process has its working directory inside
  // it, and rmSync throws EPERM; fetchPin must wait for it. Elsewhere the removal works at once.
  it('repairs a cache entry that another process is still using', async () => {
    const { clones, cache, pin } = fixture();
    const target = join(cache, 'acme__widget');
    mkdirSync(join(target, 'held'), { recursive: true });
    const holder = spawn(process.execPath, ['-e', "process.stdout.write('ready'); setTimeout(() => {}, 500);"], {
      cwd: join(target, 'held'),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(holder, 'exit');
    await once(holder.stdout, 'data');
    try {
      await fetchPin(pin, cache, clones);
    } finally {
      await exited;
    }
    expect(git(target, 'rev-parse', `${pin.commit}^{tree}`)).toBe(pin.tree);
    expect(existsSync(join(target, 'held'))).toBe(false);
  });

  it('never writes to the source', async () => {
    const { clones, cache, pin, source } = fixture();
    const snapshot = (): string[] => [git(source, 'for-each-ref'), git(source, 'count-objects', '-v'), git(source, 'status', '--porcelain')];
    const before = snapshot();
    await fetchPin(pin, cache, clones);
    expect(snapshot()).toEqual(before);
  });
});

describe('goldenCommit', () => {
  it('makes the same golden commit everywhere', async () => {
    const { clones, pin } = fixture();
    const first = await fetchPin(pin, join(scratch(), 'one'), clones);
    const second = await fetchPin(pin, join(scratch(), 'two'), clones);
    const a = await goldenCommit(first, pin, CONFIG);
    const b = await goldenCommit(second, pin, CONFIG);
    expect(a.commit).toBe(b.commit);
    expect(a.tree).toBe(b.tree);
    expect(git(first, 'show', `${a.commit}:trommel.config.json`)).toBe(new TextDecoder().decode(CONFIG).trim());
    const hashed = execFileSync('git', ['hash-object', '--stdin'], { input: CONFIG, encoding: 'utf8' }).trim();
    expect(a.configBlob).toBe(hashed);
    const entries = (tree: string): string[] => git(first, 'ls-tree', tree).split('\n').filter((line) => !line.endsWith('\ttrommel.config.json'));
    expect(entries(a.tree)).toEqual(entries(pin.tree));
    expect(git(first, 'ls-tree', a.tree)).toContain('trommel.config.json');
  });

  it('refuses a pinned tree that has trommel.config.json', async () => {
    const { clones, cache, pin } = fixture({ ...FILES, 'trommel.config.json': '{}\n' });
    const dir = await fetchPin(pin, cache, clones);
    const error = await goldenCommit(dir, pin, CONFIG).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TreeError);
    expect((error as Error).message).toContain('acme/widget');
  });
});

describe('verifyPin', () => {
  it('gives the directory of a cache that holds the pin, and null for none or another tree', async () => {
    const { clones, cache, pin } = fixture();
    expect(await verifyPin(pin, cache)).toBeNull();
    await fetchPin(pin, cache, clones);
    expect(await verifyPin(pin, cache)).toBe(join(cache, 'acme__widget'));
    expect(await verifyPin({ ...pin, tree: 'f'.repeat(40) }, cache)).toBeNull();
    expect(existsSync(join(cache, 'acme__widget'))).toBe(true);
  });
});
