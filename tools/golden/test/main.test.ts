import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJsonPretty } from '@trommel/core';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAccepted } from '../src/accepted.ts';
import type { Accepted } from '../src/accepted.ts';
import type { Disagreement } from '../src/check.ts';
import { main, report } from '../src/main.ts';
import type { PinResult } from '../src/run.ts';
import type { Summary } from '../src/summary.ts';
import { makeRepo, removeDir } from './repo.ts';

const made: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'golden-main-'));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) {
    removeDir(dir);
  }
});

const FILES = {
  'package.json': '{"name":"widget"}\n',
  'src/a.ts': "import { b } from './b.ts';\nexport const a = b;\n",
  'src/b.ts': 'export const b = 1;\n',
  'src/a.test.ts': "import { a } from './a.ts';\nconsole.log(a);\n",
};
const CONFIG = '{"version":1,"projects":[{"name":"default","runner":"vitest","include":["src/**/*.test.ts"],"exclude":["**/node_modules/**"]}]}\n';

interface Setup {
  readonly root: string;
  readonly clones: string;
  readonly cache: string;
  readonly repoDir: string;
}

/** A root holding one pin of a fixture repository, its golden config and an empty accepted list. */
function setup(files: Record<string, string> = FILES, config = CONFIG): Setup {
  const base = scratch();
  const clones = join(base, 'clones');
  const { commit, tree } = makeRepo(files, join(clones, 'acme__widget'));
  const root = join(base, 'golden');
  const repoDir = join(root, 'repos', 'acme__widget');
  mkdirSync(repoDir, { recursive: true });
  const pin = { name: 'acme/widget', url: 'https://github.com/acme/widget.git', commit, tree, objectFormat: 'sha1' };
  writeFileSync(join(root, 'repos.json'), JSON.stringify({ repos: [pin] }));
  writeFileSync(join(repoDir, 'trommel.config.json'), config);
  writeFileSync(join(repoDir, 'accepted.json'), '[]\n');
  return { root, clones, cache: join(base, 'cache'), repoDir };
}

async function run(args: string[], cwd = tmpdir()): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(args, { cwd, stdout: (text) => (out += text), stderr: (text) => (err += text) });
  return { code, out, err };
}

const fetched = async (s: Setup): Promise<void> => {
  expect((await run(['fetch', '--from', s.clones, '--cache', s.cache, '--root', s.root])).code).toBe(0);
};
const update = (s: Setup, ...more: string[]) => run(['update', '--cache', s.cache, '--root', s.root, ...more]);
const check = (s: Setup, ...more: string[]) => run(['check', '--cache', s.cache, '--root', s.root, ...more]);
const summaryPath = (s: Setup): string => join(s.repoDir, 'summary.json');

describe('golden fetch, update and check', () => {
  it('fetches the pin from local clones', async () => {
    const s = setup();
    const result = await run(['fetch', '--from', s.clones, '--cache', s.cache, '--root', s.root]);
    expect(result.code).toBe(0);
    expect(existsSync(join(s.cache, 'acme__widget'))).toBe(true);
  });

  it('writes the summary of a fresh build, and check then passes', async () => {
    const s = setup();
    await fetched(s);
    const updated = await update(s);
    expect(updated.err).toBe('');
    expect(updated.code).toBe(0);
    const text = readFileSync(summaryPath(s), 'utf8');
    const summary = JSON.parse(text) as { repo: string; check: Record<string, number>; counts: { tests: number } };
    expect(text).toBe(canonicalJsonPretty(summary));
    expect(summary.repo).toBe('acme/widget');
    expect(summary.counts.tests).toBe(1);
    expect(summary.check).toMatchObject({ files: 3, unparsed: 0, sites: 2, disagreements: 0, accepted: 0, open: 0 });
    expect(summary.check['resolutions']).toBeGreaterThanOrEqual(2);
    expect(readFileSync(join(s.repoDir, 'accepted.json'), 'utf8')).toBe('[]\n');

    const checked = await check(s);
    expect(checked.err).toBe('');
    expect(checked.code).toBe(0);
  });

  it('fails check when a count in the summary was edited, and prints the diff line', async () => {
    const s = setup();
    await fetched(s);
    await update(s);
    const summary = JSON.parse(readFileSync(summaryPath(s), 'utf8')) as { check: { files: number } };
    summary.check.files = 4;
    writeFileSync(summaryPath(s), canonicalJsonPretty(summary));
    const result = await check(s);
    expect(result.code).toBe(1);
    expect(result.out).toContain('check.files: 4 → 3');
  });

  it('fails check when summary.json is missing, and says to run update', async () => {
    const s = setup();
    await fetched(s);
    const result = await check(s);
    expect(result.code).toBe(1);
    expect(result.out).toContain('run update');
  });

  it('fails on a stale accepted entry, in update and in check', async () => {
    const s = setup();
    await fetched(s);
    const entry = { check: 'resolution', file: 'src/a.ts', specifier: './gone.ts', mode: 'node16', expected: 'src/gone.ts', class: 'not-runtime', reason: 'nothing' };
    writeFileSync(join(s.repoDir, 'accepted.json'), JSON.stringify([entry]));
    const updated = await update(s);
    expect(updated.code).toBe(1);
    expect(updated.out).toContain('stale: resolution src/a.ts');
    expect(existsSync(summaryPath(s))).toBe(true);
    const checked = await check(s);
    expect(checked.code).toBe(1);
    expect(checked.out).toContain('stale: resolution src/a.ts');
    expect(readFileSync(join(s.repoDir, 'accepted.json'), 'utf8')).toBe(JSON.stringify([entry]));
  });

  it('says to run fetch first when the cache is gone', async () => {
    const s = setup();
    await fetched(s);
    removeDir(s.cache);
    for (const command of [update, check]) {
      const result = await command(s);
      expect(result.code).toBe(2);
      expect(result.err).toContain('run fetch first');
      expect(result.err).toContain('acme/widget');
    }
    expect(existsSync(s.cache)).toBe(false);
  });

  it('exits 2 naming the config the CLI rejects, and writes no summary', async () => {
    const s = setup(FILES, '{"version":1,"projects":[{"name":"x","runner":"bogus","include":["a"],"exclude":["b"]}]}\n');
    await fetched(s);
    const result = await update(s);
    expect(result.code).toBe(2);
    expect(result.err).toContain('acme/widget');
    expect(result.err).toContain(join('repos', 'acme__widget', 'trommel.config.json'));
    expect(result.err).toContain('exited with');
    expect(existsSync(summaryPath(s))).toBe(false);
  });

  it('exits 2 when a project names no exclude', async () => {
    const s = setup(FILES, '{"version":1,"projects":[{"name":"default","runner":"vitest","include":["src/**/*.test.ts"]}]}\n');
    await fetched(s);
    const result = await update(s);
    expect(result.code).toBe(2);
    expect(result.err).toContain(join('repos', 'acme__widget', 'trommel.config.json'));
    expect(result.err).toContain('exclude');
    expect(existsSync(summaryPath(s))).toBe(false);
  });

  it('exits 2 for an unknown --only name, and limits a run to the named pin', async () => {
    const s = setup();
    await fetched(s);
    const unknown = await update(s, '--only', 'nobody/nothing');
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('nobody/nothing');
    expect((await update(s, '--only', 'acme/widget')).code).toBe(0);
  });

  it('exits 2 for a usage error', async () => {
    const s = setup();
    expect((await run(['frobnicate', '--root', s.root])).code).toBe(2);
    expect((await run(['update', '--nope'])).code).toBe(2);
    expect((await run([])).code).toBe(2);
  });

  it('prints the same output on every run', async () => {
    const s = setup();
    await fetched(s);
    const first = await update(s);
    const second = await update(s);
    expect(second.out).toBe(first.out);
  });
});


describe('golden robustness', () => {
  it('reports a malformed committed summary as drift and still reports the other pins', async () => {
    const s = setup();
    await fetched(s);
    await update(s);
    writeFileSync(summaryPath(s), '<<<<<<< HEAD\n{}\n=======\n');
    const result = await check(s);
    expect(result.code).toBe(1);
    expect(result.out).toContain('differs');
    expect(result.out).toContain('run update');
    writeFileSync(summaryPath(s), '{"repo":"acme/widget"}');
    expect((await check(s)).code).toBe(1);
  });

  it('exits 2 when two workspace members share a name', async () => {
    const s = setup({
      ...FILES,
      'package.json': '{"name":"widget","workspaces":["packages/*"]}\n',
      'packages/one/package.json': '{"name":"same"}\n',
      'packages/two/package.json': '{"name":"same"}\n',
    });
    await fetched(s);
    const result = await update(s);
    expect(result.code).toBe(2);
    expect(result.err).toContain('acme/widget');
    expect(existsSync(summaryPath(s))).toBe(false);
  });

  it('fails fast on a bad project before building anything', async () => {
    const s = setup(FILES, '{"version":1,"projects":[{"name":"d","runner":"vitest","include":["a"]}]}\n');
    await fetched(s);
    const result = await update(s);
    expect(result.code).toBe(2);
    expect(result.err).toContain('exclude');
    expect(result.err).not.toContain('exited with');
  });
});

describe('golden as a program', () => {
  const entry = join(fileURLToPath(new URL('../src', import.meta.url)), 'main.ts');
  const spawn = (file: string) => spawnSync(process.execPath, [file], { encoding: 'utf8' });

  it('runs when executed directly', () => {
    const result = spawn(entry);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage');
  });

  it('runs when executed through a link to its directory', () => {
    const link = join(scratch(), 'link');
    symlinkSync(join(entry, '..'), link, 'junction');
    const result = spawn(join(link, 'main.ts'));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage');
  });

  // A git hook exports GIT_DIR. The engine and the oracle run git as well as tree.ts, so the program
  // clears every GIT_ variable before anything runs.
  it("keeps the caller's GIT_DIR from every git it runs", () => {
    const s = setup();
    const decoy = makeRepo({ 'x.txt': 'x\n' }, join(scratch(), 'decoy'));
    const objects = (): string => spawnSync('git', ['count-objects', '-v'], { cwd: decoy.dir, encoding: 'utf8' }).stdout;
    const before = objects();
    const env = { ...process.env, GIT_DIR: join(decoy.dir, '.git') };
    const program = (...args: string[]) => spawnSync(process.execPath, [entry, ...args, '--cache', s.cache, '--root', s.root], { encoding: 'utf8', env });
    for (const args of [['fetch', '--from', s.clones], ['update'], ['check']]) {
      const result = program(...args);
      expect(result.stderr, args[0]).toBe('');
      expect(result.status, args[0]).toBe(0);
    }
    expect(objects()).toBe(before);
  });
});

describe('report', () => {
  const finding = (file: string, specifier: string): Disagreement => ({ check: 'imports', file, line: 3, specifier, detail: 'missing' });
  const entry = (file: string, specifier: string, cls: Accepted['class']): Accepted => ({ check: 'imports', file, specifier, class: cls, reason: `why ${file}` });
  const resultOf = (found: Disagreement[], accepted: Accepted[]): PinResult => {
    const applied = applyAccepted(found, accepted);
    const check = { files: 3, unparsed: 0, sites: 4, resolutions: 5, disagreements: found.length, accepted: applied.accepted, open: applied.open };
    return { summary: { check } as unknown as Summary, rendered: '', found, accepted, applied };
  };
  const text = (result: PinResult): { failed: boolean; out: string } => {
    let out = '';
    const failed = report({ name: 'acme/widget' } as never, result, { cwd: '', stdout: (t) => (out += t), stderr: () => undefined });
    return { failed, out };
  };

  it('fails on an unaccepted finding and prints it', () => {
    const { failed, out } = text(resultOf([finding('src/b.ts', './c.ts')], []));
    expect(failed).toBe(true);
    expect(out).toContain('unaccepted: imports src/b.ts:3 ./c.ts: missing');
    expect(out).toContain('1 unaccepted');
  });

  it('prints an open entry with what it absorbed, and does not fail on it', () => {
    const open = entry('src/b.ts', './c.ts', 'open');
    const { failed, out } = text(resultOf([finding('src/b.ts', './c.ts')], [open]));
    expect(failed).toBe(false);
    expect(out).toContain('open: imports src/b.ts ./c.ts (open: why src/b.ts), absorbing 1 findings');
    expect(out).toContain('1 open');
  });

  it('fails on a stale entry and prints it', () => {
    const { failed, out } = text(resultOf([], [entry('src/gone.ts', './x.ts', 'oracle-error')]));
    expect(failed).toBe(true);
    expect(out).toContain('stale: imports src/gone.ts ./x.ts');
  });
});
