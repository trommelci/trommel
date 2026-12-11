import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mapGraph } from '@trommel/core';
import type { TrommelMap } from '@trommel/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildGolden } from '../src/build.ts';
import type { Pin } from '../src/pins.ts';
import { EDIT_LINE, editCommit, pickEditTarget, planSelected, sameStructure, T6Error } from '../src/t6.ts';
import { goldenCommit } from '../src/tree.ts';
import type { Golden } from '../src/tree.ts';
import { makeRepo, removeDir } from './repo.ts';

const made: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'golden-t6-'));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) {
    removeDir(dir);
  }
});

type HandMap = Pick<TrommelMap, 'nodes' | 'edges' | 'tests' | 'snapshot'>;

/** A map by hand: `files` maps each file to the files it imports. Edges run from dependent to dependency. */
function mapOf(files: Record<string, string[]>, extra: { uncertain?: string[]; modes?: Record<string, string>; tests: string[] }): HandMap {
  const nodes: Record<string, string> = {};
  const edges: Record<string, Record<string, number>> = {};
  for (const [file, imports] of Object.entries(files)) {
    nodes[`f:${file}`] = 'hash';
    if (imports.length > 0) {
      edges[`f:${file}`] = Object.fromEntries(imports.map((to) => [`f:${to}`, 1]));
    }
  }
  for (const file of extra.uncertain ?? []) {
    nodes[`u:${file}`] = 'hash';
  }
  const snapshot = Object.keys(files)
    .sort()
    .map((path) => [extra.modes?.[path] ?? '100644', '0'.repeat(40), path] as const);
  return { nodes, edges, tests: extra.tests, snapshot };
}

describe('pickEditTarget', () => {
  it('picks the certain lexed file that the most tests reach', () => {
    const map = mapOf(
      { 'src/core.ts': [], 'src/a.ts': ['src/core.ts'], 'src/a.test.ts': ['src/a.ts'], 'src/b.test.ts': ['src/core.ts'] },
      { tests: ['src/a.test.ts', 'src/b.test.ts'] },
    );
    expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
  });

  it('skips an uncertain file however many tests reach it', () => {
    // src/odd.ts is reached by three tests, src/core.ts by two.
    const map = mapOf(
      {
        'src/core.ts': [],
        'src/odd.ts': [],
        'src/a.test.ts': ['src/core.ts', 'src/odd.ts'],
        'src/b.test.ts': ['src/core.ts', 'src/odd.ts'],
        'src/c.test.ts': ['src/odd.ts'],
      },
      { uncertain: ['src/odd.ts'], tests: ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'] },
    );
    expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
  });

  it('skips files the engine does not lex and files that are not regular', () => {
    // The three skipped files are reached by three tests, src/core.ts by two, each test by itself.
    const skipped = ['src/data.json', 'src/types.d.ts', 'src/link.ts'];
    const map = mapOf(
      {
        'src/data.json': [],
        'src/types.d.ts': [],
        'src/link.ts': [],
        'src/core.ts': [],
        'src/a.test.ts': [...skipped, 'src/core.ts'],
        'src/b.test.ts': [...skipped, 'src/core.ts'],
        'src/c.test.ts': skipped,
      },
      { modes: { 'src/link.ts': '120000' }, tests: ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'] },
    );
    expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
  });

  it('breaks a tie with the smaller path', () => {
    const map = mapOf(
      { 'src/core.ts': [], 'src/base.ts': [], 'src/a.test.ts': ['src/core.ts', 'src/base.ts'], 'src/b.test.ts': ['src/core.ts', 'src/base.ts'] },
      { tests: ['src/a.test.ts', 'src/b.test.ts'] },
    );
    expect(pickEditTarget(map, mapGraph(map)).path).toBe('src/base.ts');
  });

  it('refuses a map with no certain lexed file', () => {
    const map = mapOf({ 'package.json': [], 'src/odd.ts': [] }, { uncertain: ['src/odd.ts'], tests: [] });
    expect(() => pickEditTarget(map, mapGraph(map))).toThrow(T6Error);
    expect(() => pickEditTarget(map, mapGraph(map))).toThrow(/no certain lexed file/);
  });

  it('agrees with a map the CLI built', async () => {
    // Proves the key conventions above against the engine itself.
    const repo = makeRepo(
      {
        'package.json': '{"name":"widget","type":"module"}\n',
        'src/core.ts': 'export const core = 1;\n',
        'src/a.ts': "import { core } from './core.ts';\nexport const a = core;\n",
        'src/odd.ts': 'export const load = (name: string) => import(name);\n',
        'src/a.test.ts': "import { a } from './a.ts';\nimport { load } from './odd.ts';\n",
        'src/b.test.ts': "import { core } from './core.ts';\nimport { load } from './odd.ts';\n",
        'src/c.test.ts': "import { load } from './odd.ts';\n",
      },
      join(scratch(), 'repo'),
    );
    const { map } = await buildGolden(repo.dir, repo.commit, scratch());
    expect(Object.keys(map.uncertain)).toContain('u:src/odd.ts');
    expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
  });
});

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

async function withEnv<T>(vars: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const saved = Object.keys(vars).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, vars);
  try {
    return await run();
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, name);
      } else {
        process.env[name] = value;
      }
    }
  }
}

const FILES = {
  'package.json': '{"name":"widget"}\n',
  'src/deep dir/mod.ts': 'export const m = 1;', // no final newline
  'src/crlf.ts': 'export const c = 1;\r\n',
  'bin/run.ts': '#!/usr/bin/env node\n',
};
const CONFIG = new TextEncoder().encode('{}\n');

/** A repository with FILES, bin/run.ts executable, and its golden commit, whose id is the same everywhere. */
async function based(): Promise<{ dir: string; base: Golden }> {
  const repo = makeRepo(FILES, join(scratch(), 'repo'));
  git(repo.dir, 'update-index', '--chmod=+x', 'bin/run.ts');
  git(repo.dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'x');
  const pin: Pin = {
    name: 'acme/widget',
    url: 'https://example.invalid/w.git',
    commit: git(repo.dir, 'rev-parse', 'HEAD'),
    tree: git(repo.dir, 'rev-parse', 'HEAD^{tree}'),
    objectFormat: 'sha1',
  };
  return { dir: repo.dir, base: await goldenCommit(repo.dir, pin, CONFIG) };
}

describe('editCommit', () => {
  it('appends the edit line to the exact bytes and changes nothing else', async () => {
    const { dir, base } = await based();
    const edit = await editCommit(dir, base, 'src/deep dir/mod.ts');
    expect(git(dir, 'cat-file', 'blob', `${edit.commit}:src/deep dir/mod.ts`)).toBe('export const m = 1;\n// trommel-golden edit');
    expect(git(dir, 'rev-parse', `${edit.commit}^`)).toBe(base.commit);
    expect(git(dir, 'rev-parse', `${edit.commit}^{tree}`)).toBe(edit.tree);
    expect(git(dir, 'diff-tree', '-r', '--name-only', base.commit, edit.commit)).toBe('src/deep dir/mod.ts');
  });

  it('keeps CRLF bytes as they are', async () => {
    const { dir, base } = await based();
    const edit = await editCommit(dir, base, 'src/crlf.ts');
    const bytes = execFileSync('git', ['cat-file', 'blob', edit.blob], { cwd: dir });
    expect(bytes.toString('utf8')).toBe(`export const c = 1;\r\n${EDIT_LINE}`);
  });

  it('keeps the mode of an executable file', async () => {
    const { dir, base } = await based();
    const edit = await editCommit(dir, base, 'bin/run.ts');
    expect(git(dir, 'ls-tree', edit.commit, 'bin/run.ts')).toMatch(/^100755 blob /);
  });

  it('makes the same commit in two repositories', async () => {
    const a = await based();
    const b = await based();
    expect(a.base.commit).toBe(b.base.commit);
    expect((await editCommit(a.dir, a.base, 'src/crlf.ts')).commit).toBe((await editCommit(b.dir, b.base, 'src/crlf.ts')).commit);
  });

  it("keeps the caller's GIT_ variables out", async () => {
    const plain = await based();
    const expected = (await editCommit(plain.dir, plain.base, 'src/crlf.ts')).commit;
    const decoy = makeRepo({ 'x.txt': 'x\n' }, join(scratch(), 'decoy'));
    const index = join(scratch(), 'decoy-index');
    const before = git(decoy.dir, 'count-objects', '-v');
    const { dir, base } = await based();
    const vars = { GIT_DIR: join(decoy.dir, '.git'), GIT_INDEX_FILE: index, GIT_AUTHOR_DATE: '2001-01-01T00:00:00Z' };
    const edit = await withEnv(vars, () => editCommit(dir, base, 'src/crlf.ts'));
    expect(edit.commit).toBe(expected);
    expect(git(dir, 'cat-file', '-t', edit.commit)).toBe('commit');
    expect(git(decoy.dir, 'count-objects', '-v')).toBe(before);
    expect(existsSync(index)).toBe(false);
  });

  it('refuses a path that is not a file of the base', async () => {
    const { dir, base } = await based();
    await expect(editCommit(dir, base, 'src/missing.ts')).rejects.toThrow(T6Error);
    await expect(editCommit(dir, base, 'src/missing.ts')).rejects.toThrow(/src\/missing\.ts/);
    await expect(editCommit(dir, base, 'src/deep dir')).rejects.toThrow(T6Error);
  });
});

describe('sameStructure', () => {
  const base = { nodes: { 'f:a.ts': '1', 'f:b.ts': '2' }, edges: { 'f:a.ts': { 'f:b.ts': 1 } } };

  it('ignores node hashes', () => {
    expect(sameStructure(base, { ...base, nodes: { 'f:a.ts': '9', 'f:b.ts': '8' } })).toBe(true);
  });

  it('sees a node added', () => {
    expect(sameStructure(base, { ...base, nodes: { ...base.nodes, 'f:c.ts': '3' } })).toBe(false);
  });

  it('sees an edge added or its provenance changed', () => {
    expect(sameStructure(base, { ...base, edges: { 'f:a.ts': { 'f:b.ts': 1 }, 'f:b.ts': { 'f:a.ts': 1 } } })).toBe(false);
    expect(sameStructure(base, { ...base, edges: { 'f:a.ts': { 'f:b.ts': 2 } } })).toBe(false);
  });
});

describe('planSelected', () => {
  it('gives the number of tests static reachability would run', () => {
    expect(planSelected('{\n  "wouldRun": 12,\n  "wouldSkip": ["x.test.ts"]\n}\n')).toBe(12);
  });

  it('refuses a plan that fell back to running everything', () => {
    const out = '{"fallback": "the map was built by engine \\"trommel-static-5\\", expected trommel-static-6", "wouldRun": 3}';
    expect(() => planSelected(out)).toThrow(T6Error);
    expect(() => planSelected(out)).toThrow(/trommel-static-5/);
  });

  it('refuses a plan that runs every test at L3, and keeps one with an L1 escalation', () => {
    // selectStatic's runAll: a changed trommel.config.json, a lockfile of another kind, an undecodable path.
    const l3 = '{"escalations": [{"level": "L3", "cause": "a path in the repository is not valid UTF-8"}], "wouldRun": 5}';
    expect(() => planSelected(l3)).toThrow(T6Error);
    expect(() => planSelected(l3)).toThrow(/not valid UTF-8/);
    expect(planSelected('{"escalations": [{"level": "L1", "scope": "", "cause": "x changed and no test reaches it"}], "wouldRun": 5}')).toBe(5);
  });

  it('refuses output that is not a plan report', () => {
    expect(() => planSelected('trommel plan: oops')).toThrow(/not a plan report/);
    expect(() => planSelected('{"wouldSkip": []}')).toThrow(/not a plan report/);
  });
});
