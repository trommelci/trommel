import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../../src/canonical-json.ts';
import { parseNpmLockfile, type NpmLockfile } from '../../src/lockfile/npm.ts';
import { fileHash, isLexed, readLockfile, sha256, type StaticInput } from '../../src/graph/static.ts';
import { dialectOf, lexImportsFromBytes } from '../../src/lex/ts.ts';
import { matchGlobs } from '../../src/resolve/glob.ts';
import { Resolver } from '../../src/resolve/resolver.ts';
import { mapGraph } from '../../src/graph/map.ts';
import { selectStatic, type HeadState, type PlanRules, type Selection } from '../../src/select/plan.ts';
import { decodeSmap, encodeSmap } from '../../src/smap/smap.ts';
import { fakeRepo, type FakeRepo } from '../graph/fake-repo.ts';
import { headOf, isTest, mapOf, materialize, PATHS, randomRepo, type Files } from './repos.ts';

const globNode = (patterns: readonly string[]) => `g:glob:${sha256(canonicalJson(patterns))}`;

function plan(base: Files, head: Files, rules: PlanRules = {}, mapOptions: Partial<StaticInput> = {}, headOptions: Partial<HeadState> = {}): Selection {
  return selectStatic(mapOf(fakeRepo(base), mapOptions), headOf(fakeRepo(head), headOptions), rules);
}

const selected = (selection: Selection) => [...selection.affected.map((a) => a.test), ...selection.forced.map((f) => f.test)].sort();

const LOCK = (lodash: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/lodash': { version: '4', integrity: lodash }, ...extra } });

const BASE: Files = {
  'package.json': '{"name":"app"}',
  'package-lock.json': LOCK('sha512-1'),
  'src/a.ts': "import { b } from './b';\n",
  'src/b.ts': 'export const b = 1;\n',
  'src/c.ts': "import _ from 'lodash';\n",
  'test/a.test.ts': "import '../src/a';\n",
  'test/c.test.ts': "import '../src/c';\n",
  'test/plain.test.ts': '',
};

describe('selectStatic', () => {
  it('selects nothing when nothing changed', () => {
    const selection = plan(BASE, BASE);
    expect(selection).toMatchObject({ changed: [], escalations: [], affected: [], forced: [] });
    expect(selection.wouldSkip).toEqual(['test/a.test.ts', 'test/c.test.ts', 'test/plain.test.ts']);
  });

  it('selects the tests that reach a changed file, with a why-path from the test to the change', () => {
    const selection = plan(BASE, { ...BASE, 'src/b.ts': 'export const b = 2;\n' });
    expect(selection.changed).toEqual(['f:src/b.ts']);
    expect(selection.affected).toEqual([{ test: 'test/a.test.ts', path: ['f:test/a.test.ts', 'r:src/a', 'f:src/a.ts', 'r:src/b', 'f:src/b.ts'] }]);
    expect(selection.wouldSkip).toEqual(['test/c.test.ts', 'test/plain.test.ts']);
  });

  it('takes the graph it is handed, such as the one a SMAP file decodes to', () => {
    const map = mapOf(fakeRepo(BASE));
    const head = headOf(fakeRepo({ ...BASE, 'src/b.ts': 'export const b = 2;\n' }));
    const decoded = decodeSmap(encodeSmap(map));
    expect(selectStatic(decoded.map, head, {}, decoded.graph)).toEqual(selectStatic(map, head, {}));
    // It is used, not rebuilt: a graph without the edge from src/a.ts to its import selects otherwise.
    const { 'r:src/b': _dropped, ...rest } = map.edges['f:src/a.ts']!;
    const cut = mapGraph({ ...map, edges: { ...map.edges, 'f:src/a.ts': rest } });
    expect(selectStatic(map, head, {}, cut).affected).toEqual([]);
    expect(selectStatic(map, head, {}).affected.map((a) => a.test)).toEqual(['test/a.test.ts']);
  });

  it('counts a mode change as a change', () => {
    const base = fakeRepo(BASE);
    const head = fakeRepo({ ...BASE, 'src/b.ts': { mode: '100755' as const, content: BASE['src/b.ts']! } });
    expect(selectStatic(mapOf(base), headOf(head), {}).changed).toEqual(['f:src/b.ts']);
  });

  it('selects importers of a probe that appears, which may shadow the old target', () => {
    const selection = plan(BASE, { ...BASE, 'src/b/index.ts': '' });
    expect(selection.changed).toEqual(['r:src/b']);
    expect(selection.escalations).toEqual([]);
    expect(selection.affected).toEqual([{ test: 'test/a.test.ts', path: ['f:test/a.test.ts', 'r:src/a', 'f:src/a.ts', 'r:src/b'] }]);
  });

  it('selects importers of a file that appears at a probed path, without escalating, though it is no module', () => {
    const selection = plan(BASE, { ...BASE, 'src/b.json': '{}' });
    expect(selection.changed).toEqual(['r:src/b']);
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/a.test.ts']);
  });

  it('selects importers of a symlink whose missing target appears', () => {
    const base = { ...BASE, 'src/b.ts': "import './link.ts';\n", 'src/link.ts': { mode: '120000' as const, content: 'real.ts' } };
    const repo = (files: typeof base) => fakeRepo(files);
    const selection = selectStatic(mapOf(repo(base)), headOf(repo({ ...base, 'src/real.ts': '' } as typeof base)), {});
    expect(selection.changed).toEqual(['r:src/link.ts']);
    expect(selected(selection)).toEqual(['test/a.test.ts']);
  });

  it('selects the files of a directory whose config chain changes, without escalating', () => {
    const selection = plan(BASE, { ...BASE, 'src/tsconfig.json': '{}' });
    expect(selection.changed).toEqual(['c:src']);
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/a.test.ts', 'test/c.test.ts']);
  });

  it('selects the files of a directory whose config changes, through its c: hub', () => {
    const base = { ...BASE, 'tsconfig.json': '{}' };
    const selection = plan(base, { ...base, 'tsconfig.json': '{"compilerOptions":{"strict":true}}' });
    expect(selection.changed).toEqual(['f:tsconfig.json']);
    expect(selection.affected.find((a) => a.test === 'test/plain.test.ts')?.path).toEqual(['f:test/plain.test.ts', 'c:test', 'f:tsconfig.json']);
  });

  it('always selects tests that reach an uncertain file', () => {
    const base = { ...BASE, 'src/b.ts': "import './nowhere';\n" };
    const selection = plan(base, base);
    expect(selection.uncertain).toEqual(['u:src/b.ts']);
    expect(selection.affected).toEqual([{ test: 'test/a.test.ts', path: ['f:test/a.test.ts', 'r:src/a', 'f:src/a.ts', 'r:src/b', 'f:src/b.ts', 'u:src/b.ts'] }]);
  });

  it('selects importers of a package whose lockfile entry changed', () => {
    const selection = plan(BASE, { ...BASE, 'package-lock.json': LOCK('sha512-2') });
    expect(selection.changed).toEqual(['p:npm:node_modules/lodash']);
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/c.test.ts']);
  });

  it('leaves a lockfile change to the package nodes when an untested script names the root directory', () => {
    // A directory URL depends on every file below it (DECISIONS 26), so the lockfile is a file node that no test reaches.
    const base = { ...BASE, 'rollup.config.js': "export const root = new URL('.', import.meta.url);\n" };
    expect(Object.hasOwn(mapOf(fakeRepo(base)).nodes, 'f:package-lock.json')).toBe(true);
    const selection = plan(base, { ...base, 'package-lock.json': LOCK('sha512-2') });
    expect(selection.changed).toEqual(['f:package-lock.json', 'p:npm:node_modules/lodash']);
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/c.test.ts']);
  });

  it('still selects every test that reaches the lockfile file itself', () => {
    const base = { ...BASE, 'src/root.ts': "export const root = new URL('../', import.meta.url);\n", 'test/root.test.ts': "import '../src/root';\n" };
    const selection = plan(base, { ...base, 'package-lock.json': LOCK('sha512-2') });
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/c.test.ts', 'test/root.test.ts']);
  });

  it('selects importers of every copy of a package when a new copy is installed elsewhere', () => {
    const head = { ...BASE, 'package-lock.json': LOCK('sha512-1', { 'node_modules/x/node_modules/lodash': { version: '3', integrity: 'sha512-3' } }) };
    const selection = plan(BASE, head);
    // The new location also changes the lockfile node's list of locations (DECISIONS 45).
    expect(selection.changed).toEqual(['p:npm:#lockfile', 'p:npm:node_modules/lodash']);
    expect(selected(selection)).toEqual(['test/c.test.ts']);
  });

  it('does not count the ⊥ node of a name the head lockfile misses as a new install location', () => {
    const lock = (extra: Record<string, unknown>) =>
      LOCK('sha512-1', { 'node_modules/x': { version: '1', integrity: 'sha512-x', dependencies: { foo: '1' } }, 'node_modules/x/node_modules/foo': { version: '1', integrity: 'sha512-f' }, ...extra });
    const base = { ...BASE, 'package-lock.json': lock({}), 'src/d.ts': "import 'x';\n", 'test/d.test.ts': "import '../src/d';\n" };
    // w is new and declares foo, which nothing installs at the root: head has a ⊥ node p:npm:node_modules/foo, and x's own copy of foo is not shadowed by it.
    // w itself is a new install location, which any installed package may load undeclared: the lockfile node changes, and every test that reaches a package runs (DECISIONS 45).
    const head = { ...base, 'package-lock.json': lock({ 'node_modules/w': { version: '1', integrity: 'sha512-w', dependencies: { foo: '1' } } }) };
    const selection = plan(base, head);
    expect(selection.changed).toEqual(['p:npm:#lockfile']);
    expect(selected(selection)).toEqual(['test/c.test.ts', 'test/d.test.ts']);
  });

  it('selects bare importers when the workspace packages change', () => {
    const base = { ...BASE, 'package.json': '{"name":"app","workspaces":["pkgs/*"]}', 'pkgs/p/package.json': '{"name":"p"}', 'pkgs/p/index.js': '', 'src/a.ts': "import 'p';\n" };
    const selection = plan(base, { ...base, 'pkgs/q/package.json': '{"name":"q"}' });
    expect(selection.changed).toContain('g:workspaces');
    expect(selected(selection)).toContain('test/a.test.ts');
  });

  it('selects importers of a glob when a new file matches it', () => {
    const base = { ...BASE, 'src/a.ts': "import.meta.glob('./pages/*.ts');\n", 'src/pages/x.ts': '' };
    const selection = plan(base, { ...base, 'src/pages/y.ts': '' });
    expect(selection.changed).toContain(globNode(['src/pages/*.ts']));
    expect(selected(selection)).toEqual(['test/a.test.ts']);
  });

  it.each([
    ['array first lexically', 'src/a.ts', 'src/c.ts'],
    ['bar first lexically', 'src/c.ts', 'src/a.ts'],
  ] as const)('selects the multi-pattern glob test without collision when another glob holds "|" (%s, L2 probe 9)', (_order, multiFile, barFile) => {
    const multiMod = multiFile.replace('src/', '').replace('.ts', '');
    const barMod = barFile.replace('src/', '').replace('.ts', '');
    const base: Files = {
      ...BASE,
      [multiFile]: "import.meta.glob(['./p/*.ts', './q/*.ts']);\n",
      [barFile]: "import.meta.glob('./p/*.ts|src/q/*.ts');\n",
      'test/a.test.ts': `import '../src/${multiMod}';\n`,
      'test/c.test.ts': `import '../src/${barMod}';\n`,
    };
    const selection = plan(base, { ...base, 'src/p/a.ts': 'export const a = 1;\n' });
    expect(selection.changed).toEqual([globNode(['src/p/*.ts', 'src/q/*.ts'])]);
    expect(selected(selection)).toEqual(['test/a.test.ts']);
  });

  it('still shares one g:glob node between identical pattern lists and selects every importer', () => {
    const base: Files = {
      ...BASE,
      'src/a.ts': "import.meta.glob('./pages/*.ts');\n",
      'src/sub/c.ts': "import.meta.glob('../pages/*.ts');\n",
      'src/pages/x.ts': '',
      'test/a.test.ts': "import '../src/a';\n",
      'test/c.test.ts': "import '../src/sub/c';\n",
    };
    const key = globNode(['src/pages/*.ts']);
    expect(Object.keys(mapOf(fakeRepo(base)).globs)).toEqual([key]);
    const selection = plan(base, { ...base, 'src/pages/y.ts': '' });
    expect(selection.changed).toEqual([key]);
    expect(selected(selection)).toEqual(['test/a.test.ts', 'test/c.test.ts']);
  });

  describe('a directory named by new URL(…, import.meta.url)', () => {
    const base = { ...BASE, 'src/a.ts': "export const data = new URL('./data/', import.meta.url);\n", 'src/data/x.json': '1', 'src/data/deep/y.json': '1' };

    it('is a dependency, not an uncertainty', () => {
      expect(mapOf(fakeRepo(base)).uncertain).toEqual({});
      expect(selected(plan(base, base))).toEqual([]);
    });

    it('selects its importers when a file below it changes', () => {
      const selection = plan(base, { ...base, 'src/data/deep/y.json': '2' });
      expect(selection.affected).toEqual([{ test: 'test/a.test.ts', path: ['f:test/a.test.ts', 'r:src/a', 'f:src/a.ts', 'f:src/data/deep/y.json'] }]);
      expect(selection.escalations).toEqual([]);
    });

    it('selects its importers when a file appears below it, which needs no escalation', () => {
      const selection = plan(base, { ...base, 'src/data/z.json': '1' });
      expect(selection.changed).toContain(globNode(['src/data/**']));
      expect(selection.escalations).toEqual([]);
      expect(selected(selection)).toEqual(['test/a.test.ts']);
    });

    it('still escalates a new file that no glob in the map matches (L1)', () => {
      const selection = plan(base, { ...base, 'src/other.json': '1' });
      expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'src/other.json was added and is not in the graph' }]);
    });

    it('selects its importers when it appears, having been missing', () => {
      const missing = { ...BASE, 'src/a.ts': "export const data = new URL('./data/', import.meta.url);\n" };
      const selection = plan(missing, { ...missing, 'src/data/x.json': '1' });
      expect(selection.affected.find((a) => a.test === 'test/a.test.ts')?.path).toEqual(['f:test/a.test.ts', 'r:src/a', 'f:src/a.ts', 'd:src/data']);
    });
  });

  it('runs new tests, and tests named by alwaysRun', () => {
    const selection = plan(BASE, { ...BASE, 'test/new.test.ts': '' }, { alwaysRun: ['test/plain.*'] });
    expect(selection.forced).toEqual([
      { test: 'test/new.test.ts', reason: 'new test file' },
      { test: 'test/plain.test.ts', reason: 'alwaysRun' },
    ]);
  });

  describe("a project's declared configs (DECISIONS 67)", () => {
    // docs/ is another project: its config is uncertain, and no test here runs with it.
    const base: Files = { ...BASE, 'vitest.config.ts': "import './tools/plugin';\n", 'tools/plugin.ts': '', 'docs/vite.config.ts': "import './nowhere';\n" };
    const names = { match: '**/{vite,vitest}.config.*', affects: '**', on: 'names' } as const;
    const declared = [{ match: 'vitest.config.ts', affects: '**', on: 'required' } as const, names];
    const all = ['test/a.test.ts', 'test/c.test.ts', 'test/plain.test.ts'];

    it('keep an uncertain config of another project from running every test', () => {
      const change = { ...base, 'src/b.ts': 'export const b = 2;\n' };
      expect(selected(plan(base, change, {}, { global: ['**/{vite,vitest}.config.*'] }))).toEqual(all);
      expect(selected(plan(base, change, {}, { declared }))).toEqual(['test/a.test.ts']);
    });

    it('run every test when a declared config changes, or a file it imports', () => {
      expect(selected(plan(base, { ...base, 'vitest.config.ts': "import './tools/plugin';\nexport {};\n" }, {}, { declared }))).toEqual(all);
      expect(selected(plan(base, { ...base, 'tools/plugin.ts': 'export {};\n' }, {}, { declared }))).toEqual(all);
    });

    it('run every test when a runner config appears or goes, which the runner may now pick up or miss', () => {
      const appears = plan(base, { ...base, 'vitest.config.mts': '' }, {}, { declared });
      expect(appears.affected.map(({ path }) => path.at(-1))).toEqual(all.map(() => 'g:names:**/{vite,vitest}.config.*'));
      const head = { ...base };
      delete head['docs/vite.config.ts'];
      expect(selected(plan(base, head, {}, { declared }))).toEqual(all);
    });

    it('leave an edit to a config that no project names to the rule for unreached files', () => {
      const selection = plan(base, { ...base, 'docs/vite.config.ts': "import './elsewhere';\n" }, {}, { declared });
      expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'docs/vite.config.ts changed and no test reaches it' }]);
    });
  });

  describe('unmapped inputs (L1, ADR-0005)', () => {
    const WORKSPACES: Files = {
      ...BASE,
      'package.json': '{"name":"app","workspaces":["pkgs/*"]}',
      'pkgs/db/package.json': '{"name":"db","main":"src/index.ts"}',
      'pkgs/db/src/index.ts': 'export const db = 1;\n',
      'pkgs/db/migrations/001.sql': 'create table t ();\n',
      'pkgs/db/test/db.test.ts': "import '../src/index';\n",
      'pkgs/api/package.json': '{"name":"api"}',
      'pkgs/api/src/handler.ts': "import 'db';\n",
      'pkgs/api/test/api.test.ts': "import '../src/handler';\n",
      'pkgs/cli/package.json': '{"name":"cli"}',
      'pkgs/cli/src/main.ts': "import 'api';\n",
      'pkgs/cli/test/cli.test.ts': '',
      'pkgs/cli/test/fixtures/repo/package.json': '{"name":"fixture"}',
      'pkgs/cli/test/fixtures/repo/data.json': '1',
    };

    it('makes every node of the owning package changed, so the escalation follows dependencies into other packages', () => {
      const selection = plan(WORKSPACES, { ...WORKSPACES, 'pkgs/db/migrations/001.sql': 'create table u ();\n' });
      const cause = 'pkgs/db/migrations/001.sql was modified and is not in the graph';
      expect(selection.escalations).toEqual([{ level: 'L1', scope: 'pkgs/db', cause }]);
      expect(selection.forced.map(({ test, reason }) => ({ test, reason }))).toEqual([
        { test: 'pkgs/api/test/api.test.ts', reason: `L1: ${cause}` },
        { test: 'pkgs/db/test/db.test.ts', reason: `L1: ${cause}` },
      ]);
      // The why-path crosses into the escalated package; where it ends there is a tie-break among
      // that package's nodes (a hub sorts after the files).
      const [api, db] = selection.forced;
      expect(api!.path!.slice(0, 3)).toEqual(['f:pkgs/api/test/api.test.ts', 'r:pkgs/api/src/handler', 'f:pkgs/api/src/handler.ts']);
      expect(api!.path!.at(-1)).toMatch(/^[fdrc]:pkgs\/db\//);
      expect(db!.path).toEqual(['f:pkgs/db/test/db.test.ts']);
      expect(selection.wouldSkip).toEqual(['pkgs/cli/test/cli.test.ts', 'test/a.test.ts', 'test/c.test.ts', 'test/plain.test.ts']);
    });

    it('takes the owning package from the workspace members, not from a fixture package.json', () => {
      const selection = plan(WORKSPACES, { ...WORKSPACES, 'pkgs/cli/test/fixtures/repo/data.json': '2' });
      expect(selection.escalations).toEqual([{ level: 'L1', scope: 'pkgs/cli', cause: 'pkgs/cli/test/fixtures/repo/data.json was modified and is not in the graph' }]);
      expect(selected(selection)).toEqual(['pkgs/cli/test/cli.test.ts']);
    });

    it('treats a changed module that no test reaches as an unmapped input', () => {
      const selection = plan(WORKSPACES, { ...WORKSPACES, 'pkgs/cli/src/main.ts': "import 'api';\nimport 'db';\n" });
      const cause = 'pkgs/cli/src/main.ts changed and no test reaches it';
      expect(selection.escalations).toEqual([{ level: 'L1', scope: 'pkgs/cli', cause }]);
      expect(selection.forced).toEqual([{ test: 'pkgs/cli/test/cli.test.ts', reason: `L1: ${cause}`, path: ['f:pkgs/cli/test/cli.test.ts'] }]);
    });

    it('treats a changed hub that no test reaches as an unmapped input of the package its path lies in', () => {
      const base = { ...WORKSPACES, 'pkgs/cli/src/main.ts': "import 'api';\nimport './helpers';\n", 'pkgs/cli/src/helpers.ts': '' };
      const selection = plan(base, { ...base, 'pkgs/cli/src/helpers.js': '' });
      expect(selection.escalations).toEqual([{ level: 'L1', scope: 'pkgs/cli', cause: 'r:pkgs/cli/src/helpers changed and no test reaches it' }]);
      expect(selected(selection)).toEqual(['pkgs/cli/test/cli.test.ts']);
    });

    it('runs everything when the unreached module belongs to the root', () => {
      const base = { ...BASE, 'scripts/seed.ts': '' };
      const selection = plan(base, { ...base, 'scripts/seed.ts': 'export {};\n' });
      expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'scripts/seed.ts changed and no test reaches it' }]);
      expect(selection.wouldSkip).toEqual([]);
    });

    it('treats a package that no test reaches as an unmapped input when its lockfile entry changes', () => {
      const eslint = (integrity: string) => ({ 'node_modules/eslint': { version: '10', integrity } });
      const selection = plan({ ...BASE, 'package-lock.json': LOCK('sha512-1', eslint('sha512-e1')) }, { ...BASE, 'package-lock.json': LOCK('sha512-1', eslint('sha512-e2')) });
      expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'p:npm:node_modules/eslint changed and no test reaches it' }]);
      expect(selection.wouldSkip).toEqual([]);
    });

    describe('a glob that no test reaches', () => {
      const glob = globNode(['scripts/templates/*.ts']);
      // A script that names the repository root depends on every file below it: the glob `**` (DECISIONS 26).
      const ANYTHING: Files = { ...WORKSPACES, '.changeset/config.json': '{}', 'scripts/run.mjs': "const root = new URL('..', import.meta.url);\n" };

      const ROOT_TESTS = ['test/a.test.ts', 'test/c.test.ts', 'test/plain.test.ts'];

      it('escalates the package a new file is in, which is the root for a file outside every member', () => {
        const base = { ...BASE, 'scripts/gen.ts': "import.meta.glob('./templates/*.ts');\n" };
        const selection = plan(base, { ...base, 'scripts/templates/b.ts': '' });
        expect(selection.changed).toEqual([glob]);
        expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'scripts/templates/b.ts was added, and a glob that no test reaches matches it' }]);
        expect(selection.wouldSkip).toEqual([]);
      });

      it("runs the tests that reach the new module's package and the root's own, which may start the script, and no others", () => {
        const selection = plan(ANYTHING, { ...ANYTHING, 'pkgs/db/src/new.ts': '' });
        const cause = 'pkgs/db/src/new.ts was added, and a glob that no test reaches matches it';
        expect(selection.changed).toEqual([globNode(['**'])]);
        expect(selection.escalations).toEqual([{ level: 'L1', scope: 'pkgs/db', cause }, { level: 'L1', scope: '', testsOnly: true, cause: `${cause} (from scripts/run.mjs)` }]);
        expect(selected(selection)).toEqual(['pkgs/api/test/api.test.ts', 'pkgs/db/test/db.test.ts', ...ROOT_TESTS]);
        expect(selection.wouldSkip).toEqual(['pkgs/cli/test/cli.test.ts']);
        expect(selection.forced.find(({ test }) => test === 'test/plain.test.ts')).toEqual({ test: 'test/plain.test.ts', reason: `L1: ${cause} (from scripts/run.mjs)`, path: ['f:test/plain.test.ts'] });
      });

      it('escalates the package of every script that leads to the glob, whose tests may start it', () => {
        const base: Files = {
          ...WORKSPACES,
          'pkgs/db/plugins/x.mjs': '',
          'pkgs/db/plugins.mjs': "import.meta.glob('./plugins/*.mjs');\n",
          'pkgs/cli/bin.mjs': "import '../db/plugins.mjs';\n",
        };
        const cause = 'pkgs/db/plugins/y.mjs was added, and a glob that no test reaches matches it';
        const selection = plan(base, { ...base, 'pkgs/db/plugins/y.mjs': '' });
        expect(selection.escalations).toEqual([{ level: 'L1', scope: 'pkgs/db', cause }, { level: 'L1', scope: 'pkgs/cli', cause: `${cause} (from pkgs/cli/bin.mjs)` }]);
        expect(selected(selection)).toEqual(['pkgs/api/test/api.test.ts', 'pkgs/cli/test/cli.test.ts', 'pkgs/db/test/db.test.ts']);
      });

      it('escalates a new file that is no module, which the glob would otherwise hide', () => {
        const selection = plan(ANYTHING, { ...ANYTHING, 'pkgs/db/migrations/002.sql': '' });
        expect(selection.escalations[0]).toEqual({ level: 'L1', scope: 'pkgs/db', cause: 'pkgs/db/migrations/002.sql was added, and a glob that no test reaches matches it' });
      });

      it('exempts and lists a new file that inputs.ignore covers', () => {
        const selection = plan(ANYTHING, { ...ANYTHING, '.changeset/odd-cats.md': '' }, { ignore: ['**/*.md'] });
        expect(selection.escalations).toEqual([]);
        expect(selection.ignored).toEqual(['.changeset/odd-cats.md']);
        expect(selected(selection)).toEqual([]);
      });

      it('escalates the package of a deleted module, though a test reached it', () => {
        const head = { ...ANYTHING };
        delete head['src/b.ts'];
        const selection = plan(ANYTHING, head);
        expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'src/b.ts was deleted, and a glob that no test reaches matches it' }]);
      });

      it('names a file once that also escalates for another reason', () => {
        const head = { ...ANYTHING };
        delete head['pkgs/db/migrations/001.sql'];
        delete head['pkgs/cli/src/main.ts'];
        expect(plan(ANYTHING, head).escalations).toEqual([
          { level: 'L1', scope: 'pkgs/cli', cause: 'pkgs/cli/src/main.ts changed and no test reaches it' },
          { level: 'L1', scope: 'pkgs/db', cause: 'pkgs/db/migrations/001.sql changed and no test reaches it' },
          { level: 'L1', scope: '', testsOnly: true, cause: 'pkgs/cli/src/main.ts was deleted, and a glob that no test reaches matches it (from scripts/run.mjs)' },
        ]);
      });

      it('keeps the root for the workspace list, which has no patterns', () => {
        const base: Files = { 'package.json': '{"workspaces":["pkgs/*"]}', 'package-lock.json': LOCK('sha512-1'), 'scripts/x.ts': "import 'lodash';\n", 'test/plain.test.ts': '' };
        const selection = plan(base, { ...base, 'pkgs/n/package.json': '{"name":"n"}' });
        expect(selection.escalations).toContainEqual({ level: 'L1', scope: '', cause: 'g:workspaces changed and no test reaches it' });
        expect(selection.wouldSkip).toEqual([]);
      });
    });

    it('lets inputs.ignore cover unreached nodes and files outside the graph, and lists what it ignored', () => {
      const base = { ...BASE, 'scripts/seed.ts': '', 'package-lock.json': LOCK('sha512-1', { 'node_modules/eslint': { integrity: 'sha512-e1' } }) };
      const head = { ...base, 'scripts/seed.ts': 'export {};\n', 'README.md': '# hi', 'package-lock.json': LOCK('sha512-1', { 'node_modules/eslint': { integrity: 'sha512-e2' } }) };
      const selection = plan(base, head, { ignore: ['**/*.md', 'scripts/**', 'node_modules/eslint'] });
      expect(selection.escalations).toEqual([]);
      expect(selection.ignored).toEqual(['README.md', 'node_modules/eslint', 'scripts/seed.ts']);
      // c reaches lodash, and through the lockfile node the eslint bump: ignore exempts escalations only (DECISIONS 45).
      expect(selected(selection)).toEqual(['test/c.test.ts']);
    });

    it('does not escalate a deleted test, which reaches itself in the map', () => {
      const head = { ...BASE };
      delete head['test/plain.test.ts'];
      expect(plan(BASE, head).escalations).toEqual([]);
    });

    it('does not count an uncertain file that nothing reaches as a change', () => {
      const base = { ...BASE, 'fixtures/u.ts': "import './nowhere';\n" };
      const selection = plan(base, base);
      expect(selection.uncertain).toEqual(['u:fixtures/u.ts']);
      expect(selection.escalations).toEqual([]);
      expect(selected(selection)).toEqual([]);
    });
  });

  it('seeds every u: node, even one a damaged map lists no causes for', () => {
    const base = { ...BASE, 'src/b.ts': "import './nowhere';\n" };
    const map = mapOf(fakeRepo(base));
    const selection = selectStatic({ ...map, uncertain: {} }, headOf(fakeRepo(base)), {});
    expect(selection.uncertain).toEqual(['u:src/b.ts']);
    expect(selected(selection)).toEqual(['test/a.test.ts']);
  });

  it('ignores changes that match the ignore patterns, and new modules nothing could have loaded', () => {
    const selection = plan(BASE, { ...BASE, 'README.md': '# hi', 'docs/x.txt': 'x', 'src/new.ts': '' }, { ignore: ['**/*.md', 'docs/**'] });
    expect(selection.escalations).toEqual([]);
    expect(selection.ignored).toEqual(['README.md', 'docs/x.txt']);
    expect(selected(selection)).toEqual([]);
  });

  it.each([
    ['the config changed', {}, { config: 'b'.repeat(40) }, 'trommel.config.json changed'],
    ['the object format differs', {}, { objectFormat: 'sha256' as const }, 'the map is for sha1 objects, the repository uses sha256'],
  ])('runs everything when %s (L3)', (_name, mapOptions, headOptions, cause) => {
    const selection = plan(BASE, BASE, {}, { config: 'a'.repeat(40), ...mapOptions }, { config: 'a'.repeat(40), ...headOptions });
    expect(selection.escalations).toEqual([{ level: 'L3', cause }]);
    expect(selection.forced.map((f) => f.test)).toEqual(['test/a.test.ts', 'test/c.test.ts', 'test/plain.test.ts']);
    expect(selection.affected).toEqual([]);
    expect(selection.wouldSkip).toEqual([]);
  });

  it('runs everything when a lockfile it cannot parse changed, but not when it did not', () => {
    const base: Files = { ...BASE, 'pnpm-lock.yaml': 'a: 1\n' };
    delete base['package-lock.json'];
    expect(plan(base, base).escalations).toEqual([]);
    expect(plan(base, { ...base, 'pnpm-lock.yaml': 'a: 2\n' }).escalations).toEqual([{ level: 'L3', cause: "pnpm-lock.yaml changed and cannot be parsed (lockfileVersion is missing or not a string, and only '9.0' is read)" }]);
  });

  it('runs everything when the lockfile setup changes', () => {
    const head = { ...BASE, 'yarn.lock': '' };
    expect(plan(BASE, head).escalations).toEqual([
      { level: 'L3', cause: 'package-lock.json, yarn.lock changed and cannot be parsed (more than one lockfile: package-lock.json, yarn.lock)' },
    ]);
    const shrinkwrap: Files = { ...BASE, 'npm-shrinkwrap.json': BASE['package-lock.json']! };
    delete shrinkwrap['package-lock.json'];
    expect(plan(BASE, shrinkwrap).escalations).toEqual([{ level: 'L3', cause: 'the lockfile changed from npm package-lock.json to npm npm-shrinkwrap.json' }]);
  });
});

// pnpm and yarn lockfiles (spec §6.3, §6.4, §8.3): two workspace packages, a and b, whose
// tests import foo. a declares foo@^1.0.0 and b declares foo@~1.0.0, so one lockfile can resolve
// them to different versions.
describe('pnpm and yarn lockfiles', () => {
  type Flavour = 'pnpm' | 'yarn-berry' | 'yarn-classic';
  const lockName = (flavour: Flavour) => (flavour === 'pnpm' ? 'pnpm-lock.yaml' : 'yarn.lock');
  const dependency = (name: string, range: string) => JSON.stringify({ name, dependencies: { foo: range } });
  const pnpmDocument = (pnpm = '12.0.0') =>
    `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    configDependencies: {}\n    packageManagerDependencies:\n      pnpm:\n        specifier: ${pnpm}\n        version: ${pnpm}\n\npackages:\n\n  pnpm@${pnpm}:\n    resolution: {integrity: sha512-pnpm}\n\nsnapshots:\n\n  pnpm@${pnpm}: {}\n`;

  /** The lockfile in which a resolves foo to `a` and b resolves it to `b`. */
  function lockOf(flavour: Flavour, a: string, b: string): string {
    const versions = [...new Set([a, b])].sort();
    if (flavour === 'pnpm') {
      const importer = (dir: string, range: string, version: string) => `  ${dir}:\n    dependencies:\n      foo:\n        specifier: ${range}\n        version: ${version}\n`;
      return [
        "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n",
        importer('packages/a', '^1.0.0', a),
        importer('packages/b', '~1.0.0', b),
        'packages:\n',
        ...versions.map((v) => `  foo@${v}:\n    resolution: {integrity: sha512-foo${v}}\n`),
        'snapshots:\n',
        ...versions.map((v) => `  foo@${v}: {}\n`),
      ].join('\n');
    }
    const resolves = (v: string) => [a === v ? '^1.0.0' : null, b === v ? '~1.0.0' : null].filter((range) => range !== null);
    if (flavour === 'yarn-classic') {
      const entries = versions.map((v) => `${resolves(v).map((range) => `foo@${range}`).join(', ')}:\n  version "${v}"\n  resolved "https://registry.yarnpkg.com/foo/-/foo-${v}.tgz#x"\n  integrity sha512-foo${v}\n`);
      return `# yarn lockfile v1\n\n\n${entries.join('\n')}`;
    }
    const entries = versions.map((v) => `"${resolves(v).map((range) => `foo@npm:${range}`).join(', ')}":\n  version: ${v}\n  resolution: "foo@npm:${v}"\n  checksum: 10c0/x${v}\n  languageName: node\n  linkType: hard\n`);
    const workspace = (name: string, dir: string, deps: string) => `"${name}@workspace:${dir}":\n  version: 0.0.0-use.local\n  resolution: "${name}@workspace:${dir}"\n${deps}  languageName: unknown\n  linkType: soft\n`;
    return [
      '__metadata:\n  version: 8\n  cacheKey: 8\n',
      ...entries,
      workspace('a', 'packages/a', '  dependencies:\n    foo: "npm:^1.0.0"\n'),
      workspace('app', '.', ''),
      workspace('b', 'packages/b', '  dependencies:\n    foo: "npm:~1.0.0"\n'),
    ].join('\n');
  }

  const repo = (flavour: Flavour, lock: string): Files => ({
    'package.json': '{"name":"app","workspaces":["packages/*"]}',
    [lockName(flavour)]: lock,
    'packages/a/package.json': dependency('a', '^1.0.0'),
    'packages/a/index.ts': "import 'foo';\n",
    'packages/a/a.test.ts': "import './index';\n",
    'packages/b/package.json': dependency('b', '~1.0.0'),
    'packages/b/index.ts': "import 'foo';\n",
    'packages/b/b.test.ts': "import './index';\n",
  });

  // Before the lockfile node (DECISIONS 45) b's test was a would-skip: package-level selection. Any
  // package b loads may load foo without declaring it, so b's test now runs through that node.
  it.each(['pnpm', 'yarn-berry', 'yarn-classic'] as const)("a lockfile-only bump in packages/a selects a's tests through a's lookup, and b's through the lockfile node (%s)", (flavour) => {
    const base = repo(flavour, lockOf(flavour, '1.0.0', '1.0.0'));
    const selection = plan(base, repo(flavour, lockOf(flavour, '1.1.0', '1.0.0')));
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['packages/a/a.test.ts', 'packages/b/b.test.ts']);
    const prefix = flavour === 'pnpm' ? 'p:pnpm:' : 'p:yarn:';
    const pathOf = (test: string) => selection.affected.find((a) => a.test === test)!.path;
    expect(pathOf('packages/a/a.test.ts')).toContain('p:npm:packages/a/node_modules/foo');
    expect(pathOf('packages/a/a.test.ts')).not.toContain(`${prefix}#lockfile`);
    expect(pathOf('packages/b/b.test.ts')).toContain(`${prefix}#lockfile`);
  });

  // A package that loads a name it does not declare (a phantom dependency, golden-graphs spec §8.2):
  // x, which a declares, loads y, which b declares, by hoisting, through pnpm's .pnpm/node_modules or
  // Plug'n'Play's fallback. The lockfile does not record it, and in classic yarn a peer is the same
  // case (spec §6.7). A bump of y reaches b's test directly, so nothing escalates; before the lockfile
  // node a's test was a would-skip.
  describe('a phantom dependency', () => {
    type Kind = 'npm' | Flavour;
    const declaring = (name: string, dependency: string) => JSON.stringify({ name, dependencies: { [dependency]: '^1.0.0' } });
    function phantomLock(kind: Kind, y: string): [string, string] {
      switch (kind) {
        case 'npm':
          return [
            'package-lock.json',
            JSON.stringify({
              lockfileVersion: 3,
              packages: {
                '': { name: 'app', workspaces: ['packages/*'] },
                'packages/a': { name: 'a', dependencies: { x: '^1.0.0' } },
                'packages/b': { name: 'b', dependencies: { y: '^1.0.0' } },
                'node_modules/a': { resolved: 'packages/a', link: true },
                'node_modules/b': { resolved: 'packages/b', link: true },
                'node_modules/x': { version: '1.0.0', integrity: 'sha512-x' },
                'node_modules/y': { version: y, integrity: `sha512-y${y}` },
              },
            }),
          ];
        case 'pnpm':
          return [
            'pnpm-lock.yaml',
            `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/a:\n    dependencies:\n      x:\n        specifier: ^1.0.0\n        version: 1.0.0\n\n  packages/b:\n    dependencies:\n      y:\n        specifier: ^1.0.0\n        version: ${y}\n\npackages:\n\n  x@1.0.0:\n    resolution: {integrity: sha512-x}\n\n  y@${y}:\n    resolution: {integrity: sha512-y${y}}\n\nsnapshots:\n\n  x@1.0.0: {}\n\n  y@${y}: {}\n`,
          ];
        case 'yarn-berry': {
          const workspace = (name: string, dir: string, deps: string) => `"${name}@workspace:${dir}":\n  version: 0.0.0-use.local\n  resolution: "${name}@workspace:${dir}"\n${deps}  languageName: unknown\n  linkType: soft\n`;
          return [
            'yarn.lock',
            [
              '__metadata:\n  version: 8\n  cacheKey: 8\n',
              workspace('a', 'packages/a', '  dependencies:\n    x: "npm:^1.0.0"\n'),
              workspace('app', '.', ''),
              workspace('b', 'packages/b', '  dependencies:\n    y: "npm:^1.0.0"\n'),
              '"x@npm:^1.0.0":\n  version: 1.0.0\n  resolution: "x@npm:1.0.0"\n  checksum: 10c0/x\n  languageName: node\n  linkType: hard\n',
              `"y@npm:^1.0.0":\n  version: ${y}\n  resolution: "y@npm:${y}"\n  checksum: 10c0/y${y}\n  languageName: node\n  linkType: hard\n`,
            ].join('\n'),
          ];
        }
        case 'yarn-classic':
          return [
            'yarn.lock',
            `# yarn lockfile v1\n\n\nx@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/x/-/x-1.0.0.tgz#x"\n  integrity sha512-x\n\ny@^1.0.0:\n  version "${y}"\n  resolved "https://registry.yarnpkg.com/y/-/y-${y}.tgz#y"\n  integrity sha512-y${y}\n`,
          ];
      }
    }
    const phantomRepo = (kind: Kind, y: string): Files => {
      const [path, text] = phantomLock(kind, y);
      return {
        'package.json': '{"name":"app","workspaces":["packages/*"]}',
        [path]: text,
        'packages/a/package.json': declaring('a', 'x'),
        'packages/a/index.ts': "import 'x';\n",
        'packages/a/a.test.ts': "import './index';\n",
        'packages/b/package.json': declaring('b', 'y'),
        'packages/b/b.test.ts': "import 'y';\n",
      };
    };

    it.each([
      ['npm', 'p:npm:#lockfile'],
      ['pnpm', 'p:pnpm:#lockfile'],
      ['yarn-berry', 'p:yarn:#lockfile'],
      ['yarn-classic', 'p:yarn:#lockfile'],
    ] as const)('a bump of the name it loads selects the test that reaches the package (%s)', (kind, node) => {
      const selection = plan(phantomRepo(kind, '1.0.0'), phantomRepo(kind, '1.1.0'));
      expect(selection.escalations).toEqual([]);
      expect(selected(selection)).toEqual(['packages/a/a.test.ts', 'packages/b/b.test.ts']);
      const path = selection.affected.find((a) => a.test === 'packages/a/a.test.ts')!.path;
      // test → … → x → the lockfile node → y's name node, or for npm y's install location.
      expect(path.slice(-2, -1)).toEqual([node]);
      expect(path.at(-1)).toMatch(kind === 'npm' ? /^p:npm:node_modules\/y$/ : /^p:(pnpm|yarn):y@\*$/);
    });
  });

  // HANDOFF §10 item 18 (DECISIONS 45): spec §8.2 expected the root escalation for a bumped package that
  // no test reaches to stop, since the lockfile node reaches every package from any test that reaches
  // one. It still fires: the unmapped-input rule (DECISIONS 29) judges reach without the lockfile node,
  // so it guards what is loaded outside the graph exactly as before, until Ojas answers item 18.
  it('a bump that only the lockfile node reaches still escalates the root, and tests that reach a package run through that node', () => {
    const lock = (espree: string) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      eslint:\n        specifier: ^9.0.0\n        version: 9.0.0\n\n  packages/a:\n    dependencies:\n      foo:\n        specifier: ^1.0.0\n        version: 1.0.0\n\n  packages/b: {}\n\npackages:\n\n  eslint@9.0.0:\n    resolution: {integrity: sha512-eslint}\n\n  espree@${espree}:\n    resolution: {integrity: sha512-espree${espree}}\n\n  foo@1.0.0:\n    resolution: {integrity: sha512-foo}\n\nsnapshots:\n\n  eslint@9.0.0:\n    dependencies:\n      espree: ${espree}\n\n  espree@${espree}: {}\n\n  foo@1.0.0: {}\n`;
    const files = (espree: string): Files => ({ ...repo('pnpm', lock(espree)), 'packages/b/index.ts': '' });
    // Only espree moves: eslint's root lookup keeps its hash, and eslint's entry changes with its dependency.
    const selection = plan(files('1.0.0'), files('1.1.0'));
    expect(selection.changed).not.toContain('p:npm:node_modules/eslint');
    expect(selection.escalations).toEqual([
      { level: 'L1', scope: '', cause: 'p:pnpm:eslint@9.0.0 changed and no test reaches it' },
      { level: 'L1', scope: '', cause: 'p:pnpm:espree@1.0.0 changed and no test reaches it' },
    ]);
    expect(selection.affected.map((a) => a.test)).toEqual(['packages/a/a.test.ts']);
    expect(selection.affected[0]!.path).toContain('p:pnpm:#lockfile');
    expect(selection.forced.map((f) => f.test)).toEqual(['packages/b/b.test.ts']);
    expect(selection.wouldSkip).toEqual([]);
  });

  it('a bump of a transitive dependency selects the tests that reach it', () => {
    const lock = (bar: string) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/a:\n    dependencies:\n      foo:\n        specifier: ^1.0.0\n        version: 1.0.0\n\n  packages/b: {}\n\npackages:\n\n  bar@${bar}:\n    resolution: {integrity: sha512-bar${bar}}\n\n  foo@1.0.0:\n    resolution: {integrity: sha512-foo}\n\nsnapshots:\n\n  bar@${bar}: {}\n\n  foo@1.0.0:\n    dependencies:\n      bar: ${bar}\n`;
    const files = (bar: string): Files => ({ ...repo('pnpm', lock(bar)), 'packages/b/index.ts': '' });
    const selection = plan(files('1.0.0'), files('1.0.1'));
    expect(selection.changed).toContain('p:pnpm:foo@1.0.0');
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['packages/a/a.test.ts']);
  });

  it('a test importing a root-declared name reruns when another copy of that name appears', () => {
    const lock = (extra: boolean) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      foo:\n        specifier: ^1.0.0\n        version: 1.0.0\n\n  packages/a: {}\n\n${extra ? '  packages/b:\n    dependencies:\n      foo:\n        specifier: ^2.0.0\n        version: 2.0.0\n' : '  packages/b: {}\n'}\npackages:\n\n  foo@1.0.0:\n    resolution: {integrity: sha512-foo1}\n${extra ? '\n  foo@2.0.0:\n    resolution: {integrity: sha512-foo2}\n' : ''}\nsnapshots:\n\n  foo@1.0.0: {}\n${extra ? '\n  foo@2.0.0: {}\n' : ''}`;
    const files = (extra: boolean): Files => ({ ...repo('pnpm', lock(extra)), 'packages/b/index.ts': '' });
    const selection = plan(files(false), files(true));
    expect(selection.changed).toContain('p:pnpm:foo@*');
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['packages/a/a.test.ts']);
  });

  it('adding a dependency to packages/b that the root also declares does not escalate the root', () => {
    const lock = (inB: boolean) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      typescript:\n        specifier: ^5.0.0\n        version: 5.0.0\n\n  packages/a: {}\n\n${inB ? '  packages/b:\n    dependencies:\n      typescript:\n        specifier: ^5.0.0\n        version: 5.0.0\n' : '  packages/b: {}\n'}\npackages:\n\n  typescript@5.0.0:\n    resolution: {integrity: sha512-ts}\n\nsnapshots:\n\n  typescript@5.0.0: {}\n`;
    const files = (inB: boolean): Files => ({ ...repo('pnpm', lock(inB)), 'packages/a/index.ts': '', 'packages/b/index.ts': '' });
    const selection = plan(files(false), files(true));
    expect(selection.escalations.filter((escalation) => escalation.scope === '')).toEqual([]);
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual([]);
  });

  it("pnpm's own document changing alone escalates the root", () => {
    const lock = (pnpm: string) => `${pnpmDocument(pnpm)}\n---\n${lockOf('pnpm', '1.0.0', '1.0.0')}`;
    const selection = plan(repo('pnpm', lock('12.0.0')), repo('pnpm', lock('12.0.1')));
    expect(selection.escalations).toEqual([{ level: 'L1', scope: '', cause: 'p:pnpm:#env changed and no test reaches it' }]);
    expect(selection.changed).toEqual(['p:pnpm:#env']);
  });

  it('a change of yarn lockfile flavour runs everything', () => {
    const selection = plan(repo('yarn-classic', lockOf('yarn-classic', '1.0.0', '1.0.0')), repo('yarn-berry', lockOf('yarn-berry', '1.0.0', '1.0.0')));
    expect(selection.escalations).toEqual([{ level: 'L3', cause: 'the lockfile changed from yarn-classic yarn.lock to yarn-berry yarn.lock' }]);
  });

  it.each([
    ['pnpm', 'pnpm pnpm-lock.yaml'],
    ['yarn-berry', 'yarn-berry yarn.lock'],
    ['yarn-classic', 'yarn-classic yarn.lock'],
  ] as const)('a %s map against a head with no lockfile runs everything', (flavour, described) => {
    const base = repo(flavour, lockOf(flavour, '1.0.0', '1.0.0'));
    const head = Object.fromEntries(Object.entries(base).filter(([path]) => path !== lockName(flavour)));
    expect(plan(base, head).escalations).toEqual([{ level: 'L3', cause: `the lockfile changed from ${described} to none` }]);
  });

  // Found by the whole-branch review (DECISIONS 37). packages/a imports foo, which the lockfile
  // does not know at B, and a root mock resolves the import: it is certain, and goes to case 3's ⊥
  // node p:npm:node_modules/foo (§6.4). At H, bar, which packages/b declares, depends on foo, so a
  // hoisted install puts foo at the root. npm's shadow rule sees that; so must pnpm and yarn.
  describe('a name left at ⊥ by case 3 that the head lockfile knows', () => {
    const files = (lockName: string, lock: string): Files => ({
      'package.json': '{"name":"app","workspaces":["packages/*"]}',
      [lockName]: lock,
      '__mocks__/foo.ts': 'export default 1;\n',
      'packages/a/package.json': '{"name":"a"}',
      'packages/a/index.ts': "import 'foo';\n",
      'packages/a/a.test.ts': "import './index';\n",
      'packages/b/package.json': JSON.stringify({ name: 'b', dependencies: { bar: '^1.0.0' } }),
      'packages/b/index.ts': "import 'bar';\n",
      'packages/b/b.test.ts': "import './index';\n",
    });
    const classic = (foo: boolean): string =>
      foo
        ? '# yarn lockfile v1\n\n\nbar@^1.0.0:\n  version "1.1.0"\n  resolved "https://registry.yarnpkg.com/bar/-/bar-1.1.0.tgz#x"\n  integrity sha512-bar110\n  dependencies:\n    foo "^1.0.0"\n\nfoo@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/foo/-/foo-1.0.0.tgz#x"\n  integrity sha512-foo100\n'
        : '# yarn lockfile v1\n\n\nbar@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/bar/-/bar-1.0.0.tgz#x"\n  integrity sha512-bar100\n';
    const pnpm = (foo: boolean): string => {
      const bar = foo ? '1.1.0' : '1.0.0';
      const importers = `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/a: {}\n\n  packages/b:\n    dependencies:\n      bar:\n        specifier: ^1.0.0\n        version: ${bar}\n`;
      const packages = `\npackages:\n\n  bar@${bar}:\n    resolution: {integrity: sha512-bar${bar}}\n${foo ? '\n  foo@1.0.0:\n    resolution: {integrity: sha512-foo100}\n' : ''}`;
      const snapshots = foo ? '\nsnapshots:\n\n  bar@1.1.0:\n    dependencies:\n      foo: 1.0.0\n\n  foo@1.0.0: {}\n' : '\nsnapshots:\n\n  bar@1.0.0: {}\n';
      return importers + packages + snapshots;
    };

    it.each([
      ['yarn-classic', 'yarn.lock', classic],
      ['pnpm', 'pnpm-lock.yaml', pnpm],
    ] as const)("selects packages/a's test (%s)", (_flavour, lockName, lock) => {
      const base = files(lockName, lock(false));
      const map = mapOf(fakeRepo(base));
      expect(map.nodes['p:npm:node_modules/foo']).toBeNull();
      expect(Object.keys(map.nodes).filter((key) => key.startsWith('u:'))).toEqual([]);
      const selection = plan(base, files(lockName, lock(true)));
      expect(selection.changed).toContain('p:npm:node_modules/foo');
      expect(selection.escalations).toEqual([]);
      expect(selection.forced).toEqual([]);
      expect(selection.affected.map((a) => a.test)).toEqual(['packages/a/a.test.ts', 'packages/b/b.test.ts']);
      expect(selection.wouldSkip).toEqual([]);
    });
  });

  it('inputs.ignore node_modules/eslint exempts an unreached eslint bump', () => {
    const lock = (eslint: string) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      eslint:\n        specifier: ^9.0.0\n        version: ${eslint}\n\n  packages/a: {}\n\n  packages/b: {}\n\npackages:\n\n  eslint@${eslint}:\n    resolution: {integrity: sha512-eslint${eslint}}\n\nsnapshots:\n\n  eslint@${eslint}: {}\n`;
    const files = (eslint: string): Files => ({ ...repo('pnpm', lock(eslint)), 'packages/a/index.ts': '', 'packages/b/index.ts': '' });
    const unignored = plan(files('9.0.0'), files('9.1.0'));
    expect(unignored.escalations.length).toBeGreaterThan(0);
    const selection = plan(files('9.0.0'), files('9.1.0'), { ignore: ['node_modules/eslint'] });
    expect(selection.escalations).toEqual([]);
    expect(selection.ignored).toEqual(['node_modules/eslint']);
    expect(selected(selection)).toEqual([]);
  });

  // The lockfile node's cost (DECISIONS 45): inputs.ignore exempts only what no test reaches. A test
  // that reaches any package reaches the eslint entry through the lockfile node, so it runs.
  it('inputs.ignore node_modules/eslint still exempts the escalation, but a test that reaches a package runs', () => {
    const lock = (eslint: string) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      eslint:\n        specifier: ^9.0.0\n        version: ${eslint}\n\n  packages/a:\n    dependencies:\n      foo:\n        specifier: ^1.0.0\n        version: 1.0.0\n\n  packages/b: {}\n\npackages:\n\n  eslint@${eslint}:\n    resolution: {integrity: sha512-eslint${eslint}}\n\n  foo@1.0.0:\n    resolution: {integrity: sha512-foo}\n\nsnapshots:\n\n  eslint@${eslint}: {}\n\n  foo@1.0.0: {}\n`;
    const files = (eslint: string): Files => ({ ...repo('pnpm', lock(eslint)), 'packages/b/index.ts': '' });
    const selection = plan(files('9.0.0'), files('9.1.0'), { ignore: ['node_modules/eslint'] });
    expect(selection.escalations).toEqual([]);
    expect(selection.ignored).toEqual(['node_modules/eslint']);
    expect(selection.affected.map((a) => a.test)).toEqual(['packages/a/a.test.ts']);
    expect(selection.affected[0]!.path).toContain('p:pnpm:#lockfile');
    expect(selection.wouldSkip).toEqual(['packages/b/b.test.ts']);
  });
});

// The foundation review's M6, probe 6: packages/app declares lib@^1.0.0 while the workspace package
// lib is 2.0.0, so app loads an installed copy. A lockfile-only bump of that copy must select app's
// test through the import's edge, not through an escalation of an unreached package node.
describe('a workspace package shadowed by an installed copy (M6, probe 6)', () => {
  type Flavour = 'npm' | 'pnpm' | 'yarn-berry' | 'yarn-classic';
  const lockName: Record<Flavour, string> = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', 'yarn-berry': 'yarn.lock', 'yarn-classic': 'yarn.lock' };

  /** The lockfile in which packages/app's lib@^1.0.0 resolves to the registry copy `version`. */
  function lockOf(flavour: Flavour, version: string): string {
    switch (flavour) {
      case 'npm':
        return JSON.stringify({
          lockfileVersion: 3,
          packages: {
            '': { name: 'root', workspaces: ['packages/*'] },
            'node_modules/lib': { resolved: 'packages/lib', link: true },
            'packages/app': { name: 'app', dependencies: { lib: '^1.0.0' } },
            'packages/app/node_modules/lib': { version, integrity: `sha512-lib${version}` },
            'packages/lib': { name: 'lib', version: '2.0.0' },
          },
        });
      case 'pnpm':
        return `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/app:\n    dependencies:\n      lib:\n        specifier: ^1.0.0\n        version: ${version}\n\n  packages/lib: {}\n\npackages:\n\n  lib@${version}:\n    resolution: {integrity: sha512-lib${version}}\n\nsnapshots:\n\n  lib@${version}: {}\n`;
      case 'yarn-berry': {
        const workspace = (name: string, dir: string, deps: string) => `"${name}@workspace:${dir}":\n  version: 0.0.0-use.local\n  resolution: "${name}@workspace:${dir}"\n${deps}  languageName: unknown\n  linkType: soft\n`;
        return [
          '__metadata:\n  version: 8\n  cacheKey: 10c0\n',
          workspace('app', 'packages/app', '  dependencies:\n    lib: "npm:^1.0.0"\n'),
          `"lib@npm:^1.0.0":\n  version: ${version}\n  resolution: "lib@npm:${version}"\n  checksum: 10c0/lib${version}\n  languageName: node\n  linkType: hard\n`,
          workspace('lib', 'packages/lib', ''),
          workspace('root', '.', ''),
        ].join('\n');
      }
      case 'yarn-classic':
        return `# yarn lockfile v1\n\n\nlib@^1.0.0:\n  version "${version}"\n  resolved "https://registry.yarnpkg.com/lib/-/lib-${version}.tgz#x"\n  integrity sha512-lib${version}\n`;
    }
  }

  const repo = (flavour: Flavour, version: string): Files => ({
    'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
    ...(flavour === 'pnpm' ? { 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n' } : {}),
    [lockName[flavour]]: lockOf(flavour, version),
    'packages/lib/package.json': '{"name":"lib","version":"2.0.0"}',
    'packages/lib/index.ts': 'export const lib = 2;\n',
    'packages/lib/lib.test.ts': "import './index';\n",
    'packages/app/package.json': '{"name":"app","dependencies":{"lib":"^1.0.0"}}',
    'packages/app/index.ts': "import 'lib';\n",
    'packages/app/app.test.ts': "import './index';\n",
  });

  it.each(['npm', 'pnpm', 'yarn-berry', 'yarn-classic'] as const)("a bump of the copy selects app's test through the import (%s)", (flavour) => {
    const selection = plan(repo(flavour, '1.0.0'), repo(flavour, '1.0.1'));
    expect(selection.escalations).toEqual([]);
    expect(selection.affected.map((a) => a.test)).toEqual(['packages/app/app.test.ts']);
    expect(selection.wouldSkip).toEqual(['packages/lib/lib.test.ts']);
  });

  // prettier's scripts/release/run.js: the root's own name, from a package scope with no name.
  it("a bump of the root's installed copy selects a test that imports the root's name from outside its scope", () => {
    const lock = (version: string) =>
      `__metadata:\n  version: 8\n  cacheKey: 10c0\n\n"app@npm:^1.0.0":\n  version: ${version}\n  resolution: "app@npm:${version}"\n  checksum: 10c0/app${version}\n  languageName: node\n  linkType: hard\n\n"app@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "app@workspace:."\n  dependencies:\n    app: "npm:^1.0.0"\n  languageName: unknown\n  linkType: soft\n`;
    const files = (version: string): Files => ({
      'package.json': '{"name":"app","version":"2.0.0","devDependencies":{"app":"^1.0.0"}}',
      'yarn.lock': lock(version),
      'src/index.ts': 'export const x = 1;\n',
      'src/index.test.ts': "import './index';\n",
      'scripts/release/package.json': '{"type":"module"}',
      'scripts/release/run.js': "await import('app/package.json');\n",
      'scripts/release/run.test.js': "import './run.js';\n",
    });
    const selection = plan(files('1.0.0'), files('1.0.1'));
    expect(selection.escalations).toEqual([]);
    expect(selection.affected.map((a) => a.test)).toEqual(['scripts/release/run.test.js']);
    expect(selection.wouldSkip).toEqual(['src/index.test.ts']);
  });
});

// Soundness of the whole static pipeline (builder, map, Δ and selection) against an oracle that
// shares none of the graph code: what a test loads, found by following resolution targets, the
// configs each file reads, lockfile packages and their dependencies, and the global inputs. If that
// differs between S and H, or anything in it is uncertain, the plan from S's map must select the
// test. Repositories are drawn from a small universe where shadowing probes, tsconfig paths,
// workspaces and nested package copies are common.
describe('static selection soundness (property)', () => {
  /** What `test` loads in `repo`, as sorted "kind path hash" lines, and whether any of it is uncertain. */
  const loads = (repo: FakeRepo, test: string, global: readonly string[]): { items: string; uncertain: boolean } => {
    const resolver = new Resolver(repo.vfs);
    const lock = readLockfile(repo.vfs);
    // The oracle reads the npm lockfile itself, not through the interface under test.
    const npm = lock.kind === 'parsed' ? (parseNpmLockfile(repo.vfs.read(lock.lockfile.path)!) as NpmLockfile) : null;
    const items = new Set<string>();
    let uncertain = false;
    const file = (path: string) => items.add(`file ${path} ${String(fileHash(repo.index, path))}`);
    const pkg = (location: string): void => {
      if (npm !== null && !items.has(`pkg ${location}`)) {
        items.add(`pkg ${location}`);
        items.add(`pkg ${location} ${npm.packages.get(location)!.hash}`);
        npm.dependencies(location).resolved.forEach(pkg);
      }
    };
    const queue = [test];
    for (const path of queue) {
      file(path);
      if (!isLexed(path)) {
        continue;
      }
      resolver.fileConfigs(path).configs.forEach(file);
      const lexed = lexImportsFromBytes(repo.sources.get(path)!, dialectOf(path));
      uncertain ||= lexed.uncertain;
      for (const record of lexed.imports.filter((r) => r.typeOnly !== true)) {
        const resolution = resolver.resolve({ from: path, specifier: record.specifier, kind: record.kind, patterns: record.patterns ?? null });
        uncertain ||= resolution.kind === 'unresolved' || resolution.uncertain === true;
        resolution.configs.forEach(file);
        for (const target of resolution.targets.filter((t) => !queue.includes(t))) {
          queue.push(target);
        }
        const names = resolution.packageNames ?? (resolution.packageName === undefined ? [] : [resolution.packageName]);
        for (const name of names) {
          const location = npm !== null ? npm.locate(name, path.slice(0, Math.max(0, path.lastIndexOf('/')))) : null;
          if (location !== null) {
            pkg(location);
          } else if (lock.kind === 'unparseable') {
            lock.paths.forEach(file);
          } else if (resolution.kind === 'external') {
            uncertain = true;
          }
        }
      }
    }
    matchGlobs(repo.vfs.files(), global).forEach(file);
    return { items: [...items].sort().join('\n'), uncertain };
  };

  it('selects every test whose loaded inputs changed or are uncertain', () => {
    fc.assert(
      fc.property(randomRepo, randomRepo, fc.subarray(PATHS, { minLength: 1, maxLength: 2 }), fc.boolean(), (s, other, edited, withGlobal) => {
        const h = Object.fromEntries(PATHS.map((path) => [path, edited.includes(path) ? other[path]! : s[path]!]));
        const global = withGlobal ? ['.env*'] : [];
        const sRepo = fakeRepo(materialize(s));
        const hRepo = fakeRepo(materialize(h));
        const selection = selectStatic(mapOf(sRepo, { global }), headOf(hRepo), {});
        const chosen = new Set(selected(selection));
        const both = sRepo.vfs.files().filter((path) => isTest(path) && hRepo.vfs.files().includes(path));
        for (const test of both) {
          const before = loads(sRepo, test, global);
          if (before.uncertain || before.items !== loads(hRepo, test, global).items) {
            expect(chosen.has(test), `${test} must run`).toBe(true);
          }
        }
      }),
      { numRuns: 2000 },
    );
  });
});

describe('glob dialect selection', () => {
  const GLOB_REPO: Files = {
    'package.json': '{"name":"app","type":"module"}\n',
    'src/plugins/a.ts': "export const a = 1;\n",
    'src/plugins/c.ts': "export const c = 1;\n",
    'src/plugins/d.ts': "export const d = 1;\n",
    'src/pages/base.ts': "export const m = import.meta.glob('./*.ts', { base: '/src/plugins', eager: true });\n",
    'src/pages/nested.ts': "export const m = import.meta.glob('../plugins/{a,{c,x}}.ts', { eager: true });\n",
    'src/pages/negclass.ts': "export const m = import.meta.glob('../plugins/[!a-c].ts', { eager: true });\n",
    'test/base.test.ts': "import '../src/pages/base';\n",
    'test/nested.test.ts': "import '../src/pages/nested';\n",
    'test/negclass.test.ts': "import '../src/pages/negclass';\n",
    'test/plugins.test.ts': "import '../src/plugins/a';\nimport '../src/plugins/c';\nimport '../src/plugins/d';\n",
  };

  it('selects tests when edited or added files match leading-slash base, nested braces, or [!...] globs', () => {
    const onD = selected(plan(GLOB_REPO, { ...GLOB_REPO, 'src/plugins/d.ts': 'export const d = 2;\n' }));
    expect(onD).toEqual(['test/base.test.ts', 'test/negclass.test.ts', 'test/plugins.test.ts']);

    const onC = selected(plan(GLOB_REPO, { ...GLOB_REPO, 'src/plugins/c.ts': 'export const c = 2;\n' }));
    expect(onC).toEqual(['test/base.test.ts', 'test/nested.test.ts', 'test/plugins.test.ts']);

    const onNewX = selected(plan(GLOB_REPO, { ...GLOB_REPO, 'src/plugins/x.ts': 'export const x = 1;\n' }));
    expect(onNewX).toEqual(['test/base.test.ts', 'test/negclass.test.ts', 'test/nested.test.ts']);
  });
});

// HANDOFF §8 item 8, DECISIONS 47: what a bump of a nested project's own lockfile reaches.
describe('a nested project lockfile', () => {
  const NESTED: Files = {
    ...BASE,
    'scripts/release/package.json': '{"private":true}',
    'scripts/release/yarn.lock': 'lodash@4:\n  version "4.0.0"\n',
    'scripts/release/run.js': "import _ from 'lodash';\n",
    'test/release.test.ts': "import '../scripts/release/run.js';\n",
  };

  it("runs a test that reaches a bare import below it on every plan, and a bump of it escalates nothing", () => {
    const bumped = { ...NESTED, 'scripts/release/yarn.lock': 'lodash@4:\n  version "4.1.0"\n' };
    const selection = plan(NESTED, bumped);
    expect(selection.changed).toEqual(['f:scripts/release/yarn.lock']);
    // A test reaches the nested lockfile through run.js, so its change is no unmapped input of the root.
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/release.test.ts']);
    // Uncertain, so it runs with nothing changed too, while the root lockfile's lodash is the other copy.
    expect(selected(plan(NESTED, NESTED))).toEqual(['test/release.test.ts']);
  });

  it('a bump of the root lockfile still selects the root project only through the root lockfile', () => {
    const selection = plan(NESTED, { ...NESTED, 'package-lock.json': LOCK('sha512-2') });
    expect(selected(selection)).toEqual(['test/c.test.ts', 'test/release.test.ts']);
    expect(selection.affected.find((a) => a.test === 'test/c.test.ts')!.path.at(-1)).toBe('p:npm:node_modules/lodash');
  });
});

describe('a file: or link: dependency outside the workspace (M6, probe 5)', () => {
  type Flavour = 'npm' | 'pnpm' | 'yarn-berry' | 'yarn-classic';
  const locator = 'locator=app%40workspace%3Apackages%2Fapp';
  const lockOf: Record<Flavour, [string, string]> = {
    npm: [
      'package-lock.json',
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { name: 'root', workspaces: ['packages/*'] },
          'node_modules/foo': { resolved: 'vendor/foo', link: true },
          'packages/app': { name: 'app', dependencies: { foo: 'link:../../vendor/foo' } },
          'vendor/foo': { name: 'foo', version: '1.0.0' },
        },
      }),
    ],
    pnpm: ['pnpm-lock.yaml', "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/app:\n    dependencies:\n      foo:\n        specifier: link:../../vendor/foo\n        version: link:../../vendor/foo\n"],
    'yarn-berry': [
      'yarn.lock',
      `__metadata:\n  version: 8\n  cacheKey: 10c0\n\n"app@workspace:packages/app":\n  version: 0.0.0-use.local\n  resolution: "app@workspace:packages/app"\n  dependencies:\n    foo: "link:../../vendor/foo::${locator}"\n  languageName: unknown\n  linkType: soft\n\n"foo@link:../../vendor/foo::${locator}":\n  version: 0.0.0-use.local\n  resolution: "foo@link:../../vendor/foo::${locator}"\n  languageName: unknown\n  linkType: soft\n`,
    ],
    'yarn-classic': ['yarn.lock', '# yarn lockfile v1\n\n\n'],
  };

  const repo = (flavour: Flavour, util: string): Files => ({
    'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
    ...(flavour === 'pnpm' ? { 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n' } : {}),
    [lockOf[flavour][0]]: lockOf[flavour][1],
    'vendor/foo/package.json': '{"name":"foo","version":"1.0.0","main":"index.js"}',
    'vendor/foo/index.js': "require('./util.js');\n",
    'vendor/foo/util.js': util,
    'packages/app/package.json': '{"name":"app","dependencies":{"foo":"link:../../vendor/foo"}}',
    'packages/app/index.ts': "import 'foo';\n",
    'packages/app/app.test.ts': "import './index';\n",
    'packages/lib/package.json': '{"name":"lib"}',
    'packages/lib/lib.test.ts': 'export {};\n',
  });

  it.each(['npm', 'pnpm', 'yarn-berry', 'yarn-classic'] as const)("an edit in the linked directory selects app's test through the import (%s)", (flavour) => {
    const selection = plan(repo(flavour, ''), repo(flavour, 'module.exports = 1;\n'));
    expect(selection.escalations).toEqual([]);
    expect(selection.affected.map((a) => a.test)).toEqual(['packages/app/app.test.ts']);
    expect(selection.wouldSkip).toEqual(['packages/lib/lib.test.ts']);
  });
});

describe('files that an import loads and the engine does not lex (DECISIONS 48)', () => {
  const STYLED: Files = {
    'package.json': '{"name":"app"}',
    'package-lock.json': LOCK('sha512-1'),
    'src/a.ts': "import './a.scss';\n",
    'src/a.scss': '@use "./vars";\n',
    'src/_vars.scss': '$a: 1;\n',
    'test/a.test.ts': "import '../src/a';\n",
    'test/plain.test.ts': '',
  };

  it('selects the test, with no escalation, when a partial that its stylesheet uses is edited', () => {
    const selection = plan(STYLED, { ...STYLED, 'src/_vars.scss': '$a: 2;\n' });
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/a.test.ts']);
    expect(selection.affected[0]!.path).toEqual(['f:test/a.test.ts', 'r:src/a', 'f:src/a.ts', 'f:src/a.scss', 'f:src/_vars.scss']);
  });

  it('selects it, with no escalation, when a candidate that Sass would pick first appears', () => {
    const selection = plan(STYLED, { ...STYLED, 'src/vars.scss': '$a: 3;\n' });
    expect(selection.escalations).toEqual([]);
    expect(selected(selection)).toEqual(['test/a.test.ts']);
  });

  it('always runs a test that loads a .vue file', () => {
    const base: Files = { ...BASE, 'src/v.ts': "import './App.vue';\n", 'src/App.vue': '<template/>\n', 'test/v.test.ts': "import '../src/v';\n" };
    const selection = plan(base, base);
    expect(selected(selection)).toEqual(['test/v.test.ts']);
    expect(selection.affected[0]!.path.at(-1)).toBe('u:src/App.vue');
  });
});

describe('runner aliases that trommel.config.json declares (DECISIONS 49)', () => {
  const VUE: Files = {
    'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
    'packages/vue/package.json': '{"name":"vue","main":"index.js"}',
    // A lockfile, since a workspace import without one is uncertain (DECISIONS 46).
    'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'root', workspaces: ['packages/*'] }, 'packages/vue': { name: 'vue' }, 'node_modules/vue': { resolved: 'packages/vue', link: true } } }),
    'packages/vue/index.js': 'module.exports = {};\n',
    'packages/vue/src/index.ts': 'export const h = 1;\n',
    'test/h.test.ts': "import { h } from 'vue';\n",
  };
  const edited: Files = { ...VUE, 'packages/vue/src/index.ts': 'export const h = 2;\n' };

  it('reaches the file an alias names, so an edit to it affects the test', () => {
    const aliases = [{ find: 'vue', replacement: './packages/vue/src/index.ts' }];
    const aliased = plan(VUE, edited, {}, { aliases });
    expect(selected(aliased)).toEqual(['test/h.test.ts']);
    expect(aliased.affected.map((a) => [a.test, a.path.at(-1)])).toEqual([['test/h.test.ts', 'f:packages/vue/src/index.ts']]);
    expect(aliased.escalations).toEqual([]);
    // Without the alias no test reaches the file: only the backstop for an unreached file runs the test.
    const bare = plan(VUE, edited);
    expect(bare.affected).toEqual([]);
    expect(bare.escalations).not.toEqual([]);
  });
});
