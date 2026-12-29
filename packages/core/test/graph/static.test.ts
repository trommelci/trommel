import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../../src/canonical-json.ts';
import { DECLARED, STATIC } from '../../src/graph/graph.ts';
import { buildStaticMap, globHash, isLexed, isModule, listingHash, sha256, type TrommelMap, type StaticInput } from '../../src/graph/static.ts';
import { selectStatic } from '../../src/select/plan.ts';
import { headOf, mapOf } from '../select/repos.ts';
import { fakeRepo, type FakeRepo } from './fake-repo.ts';

const globNode = (patterns: readonly string[]) => `g:glob:${sha256(canonicalJson(patterns))}`;

const LOCK = JSON.stringify({
  lockfileVersion: 3,
  packages: {
    '': { name: 'app' },
    'node_modules/lodash': { version: '4.17.21', integrity: 'sha512-L', dependencies: { dep: '^1', gone: '^1' } },
    'node_modules/dep': { version: '1.0.0', integrity: 'sha512-D' },
  },
});

function build(repo: FakeRepo, options: Partial<StaticInput> = {}): TrommelMap {
  const tests = repo.vfs.files().filter((path) => /\.test\.[jt]s$/.test(path));
  return buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests, ...options });
}

const edgesFrom = (map: TrommelMap, from: string) => map.edges[from] ?? {};

describe('module files', () => {
  it.each([
    ['src/a.ts', true, true],
    ['src/a.tsx', true, true],
    ['src/a.mts', true, true],
    ['src/a.cjs', true, true],
    ['src/a.jsx', true, true],
    ['src/a.d.ts', true, false],
    ['src/a.d.mts', true, false],
    ['src/styles.d.css.ts', true, false],
    ['src/a.json', false, false],
    ['src/a.md', false, false],
  ])('%s: module %s, lexed %s', (path, module, lexed) => {
    expect(isModule(path)).toBe(module);
    expect(isLexed(path)).toBe(lexed);
  });
});

describe('buildStaticMap', () => {
  const repo = fakeRepo({
    'package.json': '{"name":"app"}',
    'package-lock.json': LOCK,
    'tsconfig.json': '{}',
    'src/a.ts': "import { b } from './b';\nimport type { T } from './types';\nimport { type U } from './types2';\nimport _ from 'lodash';\n",
    'src/b.ts': 'export const b = 1;\n',
    'src/types.ts': 'export type T = 1;\n',
    'src/types2.ts': 'export type U = 1;\n',
    'src/decl.d.ts': "import './never-lexed';\n",
    'test/a.test.ts': "import { a } from '../src/a';\n",
    'docs/guide.md': '# guide\n',
  });
  const map = build(repo, { global: ['package.json', '.env*'] });

  it('describes the snapshot', () => {
    expect(map.version).toBe(1);
    expect(map.objectFormat).toBe('sha1');
    expect(map.rootTree).toBe(repo.index.rootOid);
    expect(map.lockfile).toEqual({ kind: 'npm', path: 'package-lock.json' });
    expect(map.tests).toEqual(['test/a.test.ts']);
    expect(map.snapshot.map(([, , path]) => path)).toContain('src');
    expect(map.uncertain).toEqual({});
  });

  it('hashes files by blob id, and an absent path outside every hub as null', () => {
    expect(map.nodes['f:src/b.ts']).toBe(repo.vfs.oid('src/b.ts'));
    expect(map.nodes['f:pnpm-workspace.yaml']).toBeNull(); // a bare import's workspace lookup
  });

  it("keeps a resolution's probes in its hub's hash, not as nodes", () => {
    expect('f:src/b.js' in map.nodes).toBe(false);
    expect('d:src/b' in map.nodes).toBe(false);
    expect('f:src/package.json' in map.nodes).toBe(false);
    expect(map.nodes['r:src/b']).toMatch(/^[0-9a-f]{64}$/);
    expect(map.nodes['c:src']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('adds every module file as a node, even one nothing imports, and never non-module files', () => {
    expect(map.nodes['f:src/types.ts']).toBe(repo.vfs.oid('src/types.ts'));
    expect(map.nodes['f:src/decl.d.ts']).toBe(repo.vfs.oid('src/decl.d.ts'));
    expect('f:docs/guide.md' in map.nodes).toBe(false);
  });

  it('gives an import one STATIC edge, to the r: hub of the path it resolves, which links to what exists', () => {
    expect(edgesFrom(map, 'f:src/a.ts')['r:src/b']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/a.ts')['f:src/b.ts']).toBeUndefined();
    expect(edgesFrom(map, 'r:src/b')).toEqual({ 'f:src/b.ts': STATIC });
    expect(edgesFrom(map, 'f:test/a.test.ts')['r:src/a']).toBe(STATIC);
    expect(edgesFrom(map, 'r:src/a')).toEqual({ 'f:src/a.ts': STATIC });
  });

  it('links an import of a path that exists exactly to the file itself, with no hub', () => {
    const exact = build(fakeRepo({ 'src/a.ts': "import './b.ts';\n", 'src/b.ts': '' }));
    expect(edgesFrom(exact, 'f:src/a.ts')['f:src/b.ts']).toBe(STATIC);
    expect('r:src/b.ts' in exact.nodes).toBe(false);
  });

  it('keeps the hub of a symlink whose target is missing, since the target may appear', () => {
    const dangling = build(fakeRepo({ 'src/a.ts': "import './link.ts';\n", 'src/link.ts': { mode: '120000', content: 'real.ts' } }));
    expect(edgesFrom(dangling, 'f:src/a.ts')['r:src/link.ts']).toBe(STATIC);
    expect(edgesFrom(dangling, 'r:src/link.ts')).toEqual({ 'f:src/link.ts': STATIC });
  });

  it('hashes a hub by which of its candidates exist, and leaves contents to the edges', () => {
    const files = { 'src/a.ts': "import './b';\n", 'src/b.ts': 'export {};\n' };
    const hub = (extra: Record<string, string>) => build(fakeRepo({ ...files, ...extra })).nodes['r:src/b'];
    expect(hub({ 'src/b.ts': 'export const b = 2;\n' })).toBe(hub({}));
    expect(hub({ 'src/b.js': '' })).not.toBe(hub({}));
    expect(hub({ 'src/b/index.ts': '' })).not.toBe(hub({}));
    expect(hub({ 'src/other.ts': '' })).toBe(hub({}));
  });

  it("hashes a probed directory's listing into its hub, as its d: node was before", () => {
    const files = { 'src/a.ts': "import './d';\n", 'src/d/index.ts': '' };
    const hub = (extra: Record<string, string>) => build(fakeRepo({ ...files, ...extra })).nodes['r:src/d'];
    expect(hub({ 'src/d/other.ts': '' })).not.toBe(hub({}));
  });

  it('skips statement-level type imports but keeps inline ones, which still evaluate the module', () => {
    const a = edgesFrom(map, 'f:src/a.ts');
    expect(a['r:src/types']).toBeUndefined();
    expect(a['r:src/types2']).toBe(STATIC);
  });

  it('never lexes declaration files', () => {
    expect(map.edges['f:src/decl.d.ts']).toBeUndefined();
  });

  it("gives every source file one edge to its directory's c: hub, which links to the configs that exist", () => {
    expect(edgesFrom(map, 'f:src/a.ts')['c:src']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/b.ts')['c:src']).toBe(STATIC);
    expect(edgesFrom(map, 'c:src')).toEqual({ 'f:package.json': STATIC, 'f:tsconfig.json': STATIC });
    expect(edgesFrom(map, 'f:test/a.test.ts')['c:test']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/a.ts')['f:tsconfig.json']).toBeUndefined();
  });

  it("hashes a c: hub by which configs exist on the way up, so a new tsconfig.json changes it", () => {
    const files = { 'package.json': '{}', 'src/a.ts': '' };
    const hub = (extra: Record<string, string>) => build(fakeRepo({ ...files, ...extra })).nodes['c:src'];
    expect(hub({ 'package.json': '{"type":"module"}' })).toBe(hub({}));
    expect(hub({ 'src/tsconfig.json': '{}' })).not.toBe(hub({}));
    expect(hub({ 'src/package.json': '{}' })).not.toBe(hub({}));
  });

  it('maps a bare import to its lockfile location and packages to their dependencies', () => {
    expect(edgesFrom(map, 'f:src/a.ts')['p:npm:node_modules/lodash']).toBe(STATIC);
    expect(map.nodes['p:npm:node_modules/lodash']).toBe('sha512-L');
    expect(edgesFrom(map, 'p:npm:node_modules/lodash')).toEqual({ 'p:npm:#lockfile': STATIC, 'p:npm:node_modules/dep': STATIC, 'p:npm:node_modules/gone': STATIC });
    expect(map.nodes['p:npm:node_modules/gone']).toBeNull();
  });

  it('maps the lockfile node, which every install location depends on and which reaches every one (DECISIONS 45)', () => {
    const locations = Object.keys(map.nodes).filter((key) => key.startsWith('p:npm:node_modules/') && map.nodes[key] !== null);
    expect(locations.length).toBeGreaterThan(1);
    expect(Object.keys(edgesFrom(map, 'p:npm:#lockfile')).sort()).toEqual(locations.sort());
    for (const location of locations) {
      expect(edgesFrom(map, location)['p:npm:#lockfile'], location).toBe(STATIC);
    }
    // Its ⊥ nodes load nothing: no edge to them, and none from them.
    expect(edgesFrom(map, 'p:npm:#lockfile')['p:npm:node_modules/gone']).toBeUndefined();
    expect(map.edges['p:npm:node_modules/gone']).toBeUndefined();
  });

  it('makes each test depend on the global inputs, as DECLARED edges', () => {
    const test = edgesFrom(map, 'f:test/a.test.ts');
    expect(test['g:inputs.global']).toBe(DECLARED);
    expect(edgesFrom(map, 'g:inputs.global')).toEqual({ 'f:package.json': DECLARED });
    expect(map.globs['g:inputs.global']).toEqual(['package.json', '.env*']);
  });

  it('holds nothing about the machine that built it: every node is a file, listing, glob, package or hub', () => {
    expect(Object.keys(map.nodes).filter((key) => !/^[fdgprc]:/.test(key))).toEqual([]);
  });

  it('hashes a directory listing by names and kinds, not contents', () => {
    const edited = fakeRepo({ 'src/a.ts': 'changed', 'src/b.ts': '' });
    const same = fakeRepo({ 'src/a.ts': 'original', 'src/b.ts': '' });
    const symlinked = fakeRepo({ 'src/a.ts': { mode: '120000', content: 'b.ts' }, 'src/b.ts': '' });
    expect(listingHash(edited.index, 'src')).toBe(listingHash(same.index, 'src'));
    expect(listingHash(symlinked.index, 'src')).not.toBe(listingHash(same.index, 'src'));
    expect(listingHash(same.index, 'missing')).toBeNull();
    expect(listingHash(same.index, 'src/a.ts')).toBeNull();
  });
});

// Spec 2026-11-15-pnpm-yarn-lockfiles §6.4. Each repository has a root and packages/a, and
// packages/a/test/x.test.ts imports foo, which packages/a declares, and vitest, which only the root
// declares: foo goes through a's lookup location (case 1), vitest through its name node (case 2).
const TEST_FILE = { 'packages/a/test/x.test.ts': "import 'foo';\nimport 'vitest';\n" };

const PNPM_LOCK = [
  "lockfileVersion: '9.0'",
  '',
  'importers:',
  '',
  '  .:',
  '    configDependencies: {}',
  '    packageManagerDependencies:',
  '      pnpm:',
  '        specifier: 12.0.0',
  '        version: 12.0.0',
  '',
  'packages:',
  '',
  '  pnpm@12.0.0:',
  '    resolution: {integrity: sha512-pnpm}',
  '',
  'snapshots:',
  '',
  '  pnpm@12.0.0: {}',
  '',
  '---',
  "lockfileVersion: '9.0'",
  '',
  'importers:',
  '',
  '  .:',
  '    devDependencies:',
  '      vitest:',
  '        specifier: 5.0.1',
  '        version: 5.0.1',
  '',
  '  packages/a:',
  '    dependencies:',
  '      foo:',
  '        specifier: ^1.0.0',
  '        version: 1.0.0',
  '',
  'packages:',
  '',
  '  foo@1.0.0:',
  '    resolution: {integrity: sha512-foo}',
  '',
  '  vitest@5.0.1:',
  '    resolution: {integrity: sha512-vitest}',
  '',
  'snapshots:',
  '',
  '  foo@1.0.0: {}',
  '',
  '  vitest@5.0.1: {}',
  '',
].join('\n');

const PNPM_REPO = {
  'package.json': '{"name":"root","private":true}\n',
  'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
  'pnpm-lock.yaml': PNPM_LOCK,
  'packages/a/package.json': '{"name":"a"}\n',
  ...TEST_FILE,
};

const BERRY_LOCK = [
  '__metadata:',
  '  version: 8',
  '  cacheKey: 10c0',
  '',
  '"a@workspace:packages/a":',
  '  version: 0.0.0-use.local',
  '  resolution: "a@workspace:packages/a"',
  '  dependencies:',
  '    foo: "npm:^1.0.0"',
  '  languageName: unknown',
  '  linkType: soft',
  '',
  '"foo@npm:^1.0.0":',
  '  version: 1.0.0',
  '  resolution: "foo@npm:1.0.0"',
  '  checksum: 10c0/foo',
  '  languageName: node',
  '  linkType: hard',
  '',
  '"root@workspace:.":',
  '  version: 0.0.0-use.local',
  '  resolution: "root@workspace:."',
  '  dependencies:',
  '    vitest: "npm:5.0.1"',
  '  languageName: unknown',
  '  linkType: soft',
  '',
  '"vitest@npm:5.0.1":',
  '  version: 5.0.1',
  '  resolution: "vitest@npm:5.0.1"',
  '  checksum: 10c0/vitest',
  '  languageName: node',
  '  linkType: hard',
  '',
].join('\n');

const CLASSIC_LOCK = [
  '# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.',
  '# yarn lockfile v1',
  '',
  '',
  'foo@^1.0.0:',
  '  version "1.0.0"',
  '  resolved "https://registry.yarnpkg.com/foo/-/foo-1.0.0.tgz#f00"',
  '  integrity sha512-foo',
  '',
  'vitest@5.0.1:',
  '  version "5.0.1"',
  '  resolved "https://registry.yarnpkg.com/vitest/-/vitest-5.0.1.tgz#5e5"',
  '  integrity sha512-vitest',
  '',
].join('\n');

/**
 * The yarn repository around a yarn.lock; classic yarn reads the declarations from these
 * package.json files. `change` replaces files, and removes those it gives as null.
 */
const yarnRepo = (lock: string, change: Readonly<Record<string, string | null>> = {}): FakeRepo => {
  const files: Record<string, string | null> = {
    'package.json': '{"name":"root","private":true,"workspaces":["packages/*"],"devDependencies":{"vitest":"5.0.1"}}\n',
    'packages/a/package.json': '{"name":"a","dependencies":{"foo":"^1.0.0"}}\n',
    'yarn.lock': lock,
    ...TEST_FILE,
    ...change,
  };
  return fakeRepo(Object.fromEntries(Object.entries(files).filter((entry): entry is [string, string] => entry[1] !== null)));
};

/** The edges and nodes §6.4 gives the test file: case 1 for foo, case 2 for vitest. */
function expectWorkspaceShape(map: TrommelMap, prefix: string, foo: string, vitest: string): void {
  const test = edgesFrom(map, 'f:packages/a/test/x.test.ts');
  // foo: a's own lookup location, whose hash is the id it resolves to, then the entry.
  expect(test['p:npm:packages/a/node_modules/foo']).toBe(STATIC);
  expect(map.nodes['p:npm:packages/a/node_modules/foo']).toBe(foo);
  expect(edgesFrom(map, 'p:npm:packages/a/node_modules/foo')).toEqual({ [prefix + foo]: STATIC });
  expect(map.nodes[prefix + foo]).toMatch(/^[0-9a-f]{64}$/);
  // vitest: the name node, not the root's lookup location, then every entry of that name.
  expect(test[`${prefix}vitest@*`]).toBe(STATIC);
  expect(test['p:npm:node_modules/vitest']).toBeUndefined();
  expect(map.nodes[`${prefix}vitest@*`]).toMatch(/^[0-9a-f]{64}$/);
  expect(edgesFrom(map, `${prefix}vitest@*`)).toEqual({ [prefix + vitest]: STATIC });
  // The root's lookup location is in the map too, from the lockfile's own nodes.
  expect(map.nodes['p:npm:node_modules/vitest']).toBe(vitest);
  expect(edgesFrom(map, 'p:npm:node_modules/vitest')).toEqual({ [prefix + vitest]: STATIC });
  expect(map.uncertain).toEqual({});
}

describe('pnpm and yarn lockfiles', () => {
  it('maps a pnpm workspace: lookups, entries, name nodes and #env', () => {
    const map = build(fakeRepo(PNPM_REPO));
    expect(map.lockfile).toEqual({ kind: 'pnpm', path: 'pnpm-lock.yaml' });
    expectWorkspaceShape(map, 'p:pnpm:', 'foo@1.0.0', 'vitest@5.0.1');
    expect(map.nodes['p:pnpm:#env']).toMatch(/^[0-9a-f]{64}$/);
    expect(map.edges['p:pnpm:#env']).toBeUndefined();
    expect(Object.values(map.edges).some((out) => 'p:pnpm:#env' in out)).toBe(false);
  });

  it('maps a Berry workspace', () => {
    const map = build(yarnRepo(BERRY_LOCK));
    expect(map.lockfile).toEqual({ kind: 'yarn-berry', path: 'yarn.lock' });
    expectWorkspaceShape(map, 'p:yarn:', 'foo@npm:1.0.0', 'vitest@npm:5.0.1');
    expect(Object.keys(map.nodes).filter((key) => key.includes('#env'))).toEqual([]);
  });

  it('maps a classic yarn workspace from its package.json files', () => {
    const map = build(yarnRepo(CLASSIC_LOCK));
    expect(map.lockfile).toEqual({ kind: 'yarn-classic', path: 'yarn.lock' });
    expectWorkspaceShape(map, 'p:yarn:', 'foo@1.0.0', 'vitest@5.0.1');
    expect(Object.keys(map.nodes).filter((key) => key.includes('#env'))).toEqual([]);
  });

  it.each<[string, Readonly<Record<string, string | null>>, string]>([
    ['the root package.json is missing', { 'package.json': null }, 'package.json cannot be read'],
    ["a member's package.json is not JSON", { 'packages/a/package.json': '{' }, 'packages/a/package.json cannot be read'],
    ["a member's package.json is not an object", { 'packages/a/package.json': '[]' }, 'packages/a/package.json cannot be read'],
    ["a member's dependencies are not an object", { 'packages/a/package.json': '{"name":"a","dependencies":["foo"]}' }, 'packages/a/package.json cannot be read'],
    ["the root's devDependencies are null", { 'package.json': '{"name":"root","workspaces":["packages/*"],"devDependencies":null}' }, 'package.json cannot be read'],
  ])('refuses a classic yarn workspace when %s', (_name, change, reason) => {
    const map = build(yarnRepo(CLASSIC_LOCK, change));
    expect(map.lockfile).toEqual({ kind: 'unparseable', paths: ['yarn.lock'], reason });
    expect(edgesFrom(map, 'f:packages/a/test/x.test.ts')['f:yarn.lock']).toBe(STATIC);
  });

  it('links a workspace package that a classic yarn member declares and the lockfile has no entry for', () => {
    const map = build(
      yarnRepo(CLASSIC_LOCK, {
        'packages/a/package.json': '{"name":"a","dependencies":{"foo":"^1.0.0","b":"1.0.0"}}\n',
        'packages/b/package.json': '{"name":"b","version":"1.0.0"}\n',
      }),
    );
    expect(map.lockfile).toEqual({ kind: 'yarn-classic', path: 'yarn.lock' });
    expect(map.nodes['p:npm:packages/a/node_modules/b']).toBe('link:packages/b');
    expect(map.edges['p:npm:packages/a/node_modules/b']).toBeUndefined();
    expect(map.nodes['p:npm:packages/b/node_modules/foo']).toBeUndefined(); // b's package.json declares nothing
  });

  it('reads past declarations that are not strings, in a classic yarn workspace', () => {
    const map = build(yarnRepo(CLASSIC_LOCK, { 'packages/a/package.json': '{"name":"a","dependencies":{"foo":"^1.0.0","odd":7}}\n' }));
    expect(map.lockfile).toEqual({ kind: 'yarn-classic', path: 'yarn.lock' });
    expect('p:npm:packages/a/node_modules/odd' in map.nodes).toBe(false);
  });

  it('a name the lockfile does not know is uncertain, as with npm', () => {
    const map = build(fakeRepo({ ...PNPM_REPO, 'packages/a/src/b.ts': "import 'nope';\n" }));
    expect(map.uncertain['u:packages/a/src/b.ts']).toEqual(['line 1: nope is not in pnpm-lock.yaml']);
    expect(edgesFrom(map, 'f:packages/a/src/b.ts')['p:npm:node_modules/nope']).toBe(STATIC);
    expect(map.nodes['p:npm:node_modules/nope']).toBeNull();
  });
});

describe('uncertainty', () => {
  it('turns lexer diagnostics, unresolved imports and packages missing from the lockfile into a u: node', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "import './missing';\nconst m = await import(name);\nimport 'left-pad';\nimport 'https://x.example/m.js';\n",
      'src/b.ts': "const s = 'unterminated\n",
      'src/c.ts': "import './a';\n",
    });
    const map = build(repo);
    expect(map.uncertain['u:src/a.ts']).toEqual([
      'line 1: ./missing is unresolved (not found)',
      'line 2: a dynamic import with a non-literal specifier is unresolved (non-literal)',
      'line 3: left-pad is not in package-lock.json',
      'line 4: https://x.example/m.js is unresolved (remote module)',
    ]);
    expect(map.uncertain['u:src/b.ts']).toEqual(['line 1: lexer unterminated-string']);
    expect(map.uncertain['u:src/c.ts']).toBeUndefined();
    expect(edgesFrom(map, 'f:src/a.ts')['u:src/a.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/a.ts')['p:npm:node_modules/left-pad']).toBe(STATIC);
    expect(map.nodes['p:npm:node_modules/left-pad']).toBeNull();
    expect(map.nodes['u:src/a.ts']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('marks every external import uncertain when there is no lockfile', () => {
    const map = build(fakeRepo({ 'src/a.ts': "import 'lodash';\n" }));
    expect(map.lockfile).toEqual({ kind: 'none' });
    expect(map.uncertain['u:src/a.ts']).toEqual(['line 1: lodash: there is no lockfile']);
  });

  it('makes external imports depend on a lockfile it cannot parse', () => {
    const map = build(fakeRepo({ 'bun.lock': '{}\n', 'src/a.ts': "import 'lodash';\n" }));
    expect(map.lockfile).toEqual({ kind: 'unparseable', paths: ['bun.lock'], reason: 'bun lockfiles are not parsed' });
    expect(edgesFrom(map, 'f:src/a.ts')['f:bun.lock']).toBe(STATIC);
    expect(map.uncertain).toEqual({});
  });

  it('makes external imports depend on a pnpm lockfile of a version it does not read', () => {
    const map = build(fakeRepo({ 'pnpm-lock.yaml': "lockfileVersion: '6.0'\n", 'src/a.ts': "import 'lodash';\n" }));
    expect(map.lockfile).toMatchObject({ kind: 'unparseable', paths: ['pnpm-lock.yaml'] });
    expect(map.lockfile.kind === 'unparseable' ? map.lockfile.reason : null).toMatch(/lockfileVersion/);
    expect(edgesFrom(map, 'f:src/a.ts')['f:pnpm-lock.yaml']).toBe(STATIC);
    expect(map.uncertain).toEqual({});
  });

  it('reports every lockfile when there is more than one', () => {
    const map = build(fakeRepo({ 'package-lock.json': LOCK, 'yarn.lock': '', 'src/a.ts': "import 'lodash';\n" }));
    expect(map.lockfile).toMatchObject({ kind: 'unparseable', paths: ['package-lock.json', 'yarn.lock'] });
    expect(edgesFrom(map, 'f:src/a.ts')).toMatchObject({ 'f:package-lock.json': STATIC, 'f:yarn.lock': STATIC });
  });
});

describe('globs and declared inputs', () => {
  it('records import.meta.glob as a g: node with its patterns', () => {
    const map = build(fakeRepo({ 'src/r.ts': "import.meta.glob(['./pages/*.ts', '!./pages/_*.ts']);\n", 'src/pages/a.ts': '', 'src/pages/_b.ts': '' }));
    const key = globNode(['src/pages/*.ts', '!src/pages/_*.ts']);
    expect(edgesFrom(map, 'f:src/r.ts')[key]).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/r.ts')['f:src/pages/a.ts']).toBe(STATIC);
    expect(map.globs[key]).toEqual(['src/pages/*.ts', '!src/pages/_*.ts']);
  });

  it('gives distinct g: nodes when one pattern holds a vertical bar (L2 probe 9)', () => {
    const map = build(
      fakeRepo({
        'a.ts': "import.meta.glob(['./p/*.ts', './q/*.ts']);\n",
        'b.ts': "import.meta.glob('./p/*.ts|q/*.ts');\n",
        'c.ts': "import.meta.glob('./p/*.ts|./q/*.ts');\n",
        'p/one.ts': '',
      }),
    );
    const multiKey = globNode(['p/*.ts', 'q/*.ts']);
    const barKey = globNode(['p/*.ts|q/*.ts']);
    const barSlashKey = globNode(['p/*.ts|./q/*.ts']);
    expect(new Set([multiKey, barKey, barSlashKey]).size).toBe(3);
    expect(edgesFrom(map, 'f:a.ts')[multiKey]).toBe(STATIC);
    expect(edgesFrom(map, 'f:b.ts')[barKey]).toBe(STATIC);
    expect(edgesFrom(map, 'f:c.ts')[barSlashKey]).toBe(STATIC);
    expect(edgesFrom(map, 'f:b.ts')[multiKey]).toBeUndefined();
    expect(map.nodes[multiKey]).toBe(globHash(['p/one.ts']));
    expect(map.nodes[barKey]).toBe(globHash([]));
    expect(map.nodes[barSlashKey]).toBe(globHash([]));
    expect(map.globs[multiKey]).toEqual(['p/*.ts', 'q/*.ts']);
    expect(map.globs[barKey]).toEqual(['p/*.ts|q/*.ts']);
    expect(map.globs[barSlashKey]).toEqual(['p/*.ts|./q/*.ts']);
  });

  it('shares one g: node between identical normalized pattern lists and directory URLs', () => {
    const map = build(
      fakeRepo({
        'src/a.ts': "import.meta.glob('./pages/*.ts');\n",
        'src/sub/b.ts': "import.meta.glob('../pages/*.ts');\n",
        'src/c.ts': "export const d = new URL('./data/', import.meta.url);\n",
        'src/d.ts': "import.meta.glob('./data/**');\n",
        'src/pages/home.ts': '',
        'src/data/x.json': '1',
      }),
    );
    const pagesKey = globNode(['src/pages/*.ts']);
    const dataKey = globNode(['src/data/**']);
    expect(edgesFrom(map, 'f:src/a.ts')[pagesKey]).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/sub/b.ts')[pagesKey]).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/c.ts')[dataKey]).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/d.ts')[dataKey]).toBe(STATIC);
    expect(Object.keys(map.globs).sort()).toEqual([dataKey, pagesKey].sort());
  });

  it('keeps directory URLs with vertical bars distinct from multi-pattern globs', () => {
    const map = build(
      fakeRepo({
        'a.ts': "export const d = new URL('./p|q/', import.meta.url);\n",
        'b.ts': "import.meta.glob(['./p', './q/**']);\n",
        'p|q/x.json': '1',
      }),
    );
    const urlKey = globNode(['p|q/**']);
    const globKey = globNode(['p', 'q/**']);
    expect(urlKey).not.toBe(globKey);
    expect(map.nodes[urlKey]).toBe(globHash(['p|q/x.json']));
    expect(map.nodes[globKey]).toBe(globHash([]));
    expect(map.globs[urlKey]).toEqual(['p|q/**']);
    expect(map.globs[globKey]).toEqual(['p', 'q/**']);
  });

  it('makes a bare import depend on the workspaces node', () => {
    const map = build(fakeRepo({ 'package.json': '{"name":"r","workspaces":["pkgs/*"]}', 'pkgs/p/package.json': '{"name":"p"}', 'pkgs/p/index.js': '', 'src/a.ts': "import 'p';\n" }));
    expect(edgesFrom(map, 'f:src/a.ts')['g:workspaces']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/a.ts')['r:pkgs/p/index']).toBe(STATIC);
    expect(edgesFrom(map, 'r:pkgs/p/index')).toEqual({ 'f:pkgs/p/index.js': STATIC });
    expect(edgesFrom(map, 'f:src/a.ts')['f:pkgs/p/package.json']).toBe(STATIC);
    expect('g:workspaces' in map.globs).toBe(false);
  });

  it('connects tests to declared match→affects rules', () => {
    const repo = fakeRepo({ 'fixtures/pay/a.json': '{}', 'test/pay/x.test.ts': '', 'test/other.test.ts': '' });
    const map = build(repo, { declared: [{ match: 'fixtures/pay/**', affects: 'test/pay/**' }] });
    expect(edgesFrom(map, 'f:test/pay/x.test.ts')['g:declared:fixtures/pay/**']).toBe(DECLARED);
    expect(edgesFrom(map, 'f:test/other.test.ts')['g:declared:fixtures/pay/**']).toBeUndefined();
    expect(edgesFrom(map, 'g:declared:fixtures/pay/**')).toEqual({ 'f:fixtures/pay/a.json': DECLARED });
  });

  it('connects tests to which files match, and not to what they hold, by a rule on names (DECISIONS 67)', () => {
    const files = { 'a.test.ts': '', 'vite.config.ts': '', 'docs/vite.config.ts': "import './nowhere';\n" };
    const rule = { match: '**/vite.config.*', affects: '**' };
    const map = build(fakeRepo(files), { declared: [{ ...rule, on: 'names' }] });
    expect(edgesFrom(map, 'f:a.test.ts')['g:names:**/vite.config.*']).toBe(DECLARED);
    expect(edgesFrom(map, 'g:names:**/vite.config.*')).toEqual({});
    expect(map.globs['g:names:**/vite.config.*']).toEqual(['**/vite.config.*']);
    // The same pattern may also be declared in full for other tests: the two nodes stay apart.
    const both = build(fakeRepo({ ...files, 'docs/b.test.ts': '' }), { declared: [{ ...rule, affects: 'a.test.ts', on: 'names' }, { ...rule, affects: 'docs/**' }] });
    expect(edgesFrom(both, 'f:a.test.ts')['g:declared:**/vite.config.*']).toBeUndefined();
    expect(edgesFrom(both, 'g:names:**/vite.config.*')).toEqual({});
    expect(Object.keys(edgesFrom(both, 'g:declared:**/vite.config.*'))).toEqual(['f:docs/vite.config.ts', 'f:vite.config.ts']);
  });

  it('makes the tests uncertain when a required file does not exist (DECISIONS 67)', () => {
    const files = { 'a.test.ts': '', 'pkg/b.test.ts': '', 'vitest.config.ts': '' };
    const rule = (match: string) => ({ match, affects: 'pkg/**', on: 'required' as const });
    expect(build(fakeRepo(files), { declared: [rule('vitest.config.ts')] }).uncertain).toEqual({});
    const map = build(fakeRepo(files), { declared: [rule('vitest.confg.ts')] });
    expect(map.uncertain).toEqual({ 'u:pkg/b.test.ts': ['vitest.confg.ts is declared as a config of this test, and it does not exist'] });
  });
});

describe('determinism', () => {
  it('gives identical bytes whatever order the sources arrive in', () => {
    const files = { 'src/a.ts': "import './b';\nimport './c';\n", 'src/b.ts': "import './c';\n", 'src/c.ts': '', 'a.test.ts': "import './src/a';\n" };
    const repo = fakeRepo(files);
    const reversed = { ...repo, sources: new Map([...repo.sources].reverse()) };
    expect(canonicalJson(build(reversed))).toBe(canonicalJson(build(repo)));
  });

  it('refuses to build without the bytes of a lexed file', () => {
    const repo = fakeRepo({ 'src/a.ts': '' });
    expect(() => build({ ...repo, sources: new Map() })).toThrow(/src\/a\.ts/);
  });
});

describe('createRequire', () => {
  it('links a test that resolves through createRequire to the package', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: { '': { name: 'app' }, 'node_modules/typescript': { version: '5.0.0', integrity: 'sha512-T' } },
    });
    const repo = fakeRepo({
      'package.json': '{"name":"app"}',
      'package-lock.json': lock,
      'test/a.test.ts': "import { createRequire } from 'node:module';\nconst tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');\n",
    });
    const map = build(repo);
    expect(edgesFrom(map, 'f:test/a.test.ts')['p:npm:node_modules/typescript']).toBe(STATIC);
    expect(map.uncertain['u:test/a.test.ts']).toBeUndefined();
  });
});

describe('module-relative URL', () => {
  it('a file with new URL(x, import.meta.url) is uncertain', () => {
    const map = build(fakeRepo({ 'package-lock.json': LOCK, 'src/a.ts': 'const u = new URL(x, import.meta.url);\n' }));
    expect(map.uncertain['u:src/a.ts']).toBeDefined();
  });
});

describe('triage B1 + F3c + X2 call forms end-to-end', () => {
  it('links generic import.meta.glob<T>, vi.importActual<T>, jest.requireActual<T>, and vitest.mock (F1, X2)', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"app","type":"module"}',
        'src/plugins/a.ts': 'export const name = "a";\n',
        'src/real.ts': 'export const r = 1;\n',
        'src/dep.ts': 'export const d = 1;\n',
        'src/__mocks__/dep.ts': 'export const d = 99;\n',
        'src/loader.ts': "export const mods = import.meta.glob<{ default: { name: string } }>('./plugins/*.ts', { eager: true });\n",
        'test/vi-actual.test.ts': "const actual = await vi.importActual<typeof import('../src/real.ts')>('../src/real.ts');\n",
        'test/jest-actual.test.ts': "const actual = jest.requireActual<typeof import('../src/real.ts')>('../src/real.ts');\n",
        'test/vitest-mock.test.ts': "vitest.mock('../src/dep.ts');\n",
      }),
    );
    expect(edgesFrom(map, 'f:src/loader.ts')['f:src/plugins/a.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/vi-actual.test.ts')['f:src/real.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/jest-actual.test.ts')['f:src/real.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/vitest-mock.test.ts')['f:src/__mocks__/dep.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/vitest-mock.test.ts')['d:src/__mocks__']).toBe(STATIC);
  });

  it('links case-insensitive import.meta.glob including base and braces (F3c)', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"app","type":"module"}',
        'src/plugins/Alpha.ts': 'export const a = 1;\n',
        'src/plugins/Beta.MTS': 'export const b = 2;\n',
        'src/loader.ts': "export const mods = import.meta.glob('./plugins/a*.ts', { eager: true, caseSensitive: false });\n",
        'src/based.ts': "export const mods = import.meta.glob('./*.{ts,mts}', { base: './Plugins', caseSensitive: false });\n",
      }),
    );
    expect(edgesFrom(map, 'f:src/loader.ts')['f:src/plugins/Alpha.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/based.ts')['f:src/plugins/Alpha.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/based.ts')['f:src/plugins/Beta.MTS']).toBe(STATIC);
  });

  it('handles ASI blocks, optional calls, and require.resolve second argument end-to-end (F10, F11, F12)', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"app"}',
        'package-lock.json': LOCK,
        'src/setup.ts': 'export const d = 1;\n',
        'src/opt.js': 'export const d = 1;\n',
        'src/optres.js': 'export const d = 1;\n',
        'src/rel.ts': 'export const d = 1;\n',
        'test/asi.test.js': "require('../src/setup.ts')\n{\n  const x = 1\n}\n",
        'test/opt.test.js': "const m = require?.('../src/opt.js');\nconst p = require.resolve?.('../src/optres.js');\n",
        'test/rel-paths.test.js': "require.resolve('../src/rel.ts', { paths: ['sub'] });\n",
        'test/pkg-paths.test.js': "require.resolve('lodash', { paths: ['node_modules'] });\n",
      }),
    );
    expect(edgesFrom(map, 'f:test/asi.test.js')['f:src/setup.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/opt.test.js')['f:src/opt.js']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/opt.test.js')['f:src/optres.js']).toBe(STATIC);
    expect(map.uncertain['u:test/rel-paths.test.js']).toBeDefined();
    expect(edgesFrom(map, 'f:test/pkg-paths.test.js')['p:npm:node_modules/lodash']).toBe(STATIC);
    expect(map.uncertain['u:test/pkg-paths.test.js']).toBeUndefined();
  });
});

describe('require used as a value end-to-end (HANDOFF §8 item 6)', () => {
  it('marks files with require value uses uncertain and keeps non-value uses certain', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"app"}',
        'src/yarn-shim.cjs':
          'var Ie=(t=>typeof require<"u"?require:t)(function(t){if(typeof require<"u")return require.apply(this,arguments);});\nconst x = eval("require");\n',
        'src/preprocessors.ts': 'export const scss = (source: string, load = require) => load("sass");\n',
        'src/value-calls.js': 'const r = require;\nfoo(require);\nrequire.call(null, "./x");\n',
        'src/safe.ts':
          'const o = { require: 1 };\nif (typeof require < "u") {}\nconst { require: r } = o;\nenum E { allow, require }\ntype require = number;\nvar a: require = 42;\nif (require.main === module) {}\n',
      }),
    );
    expect(map.uncertain['u:src/yarn-shim.cjs']).toBeDefined();
    expect(map.uncertain['u:src/preprocessors.ts']).toEqual([
      'line 1: a require import with a non-literal specifier is unresolved (non-literal)',
    ]);
    expect(map.uncertain['u:src/value-calls.js']).toHaveLength(3);
    expect(map.uncertain['u:src/safe.ts']).toBeUndefined();
  });
});

describe('regex state after postfix !, }, and ASI end-to-end (F8, D8)', () => {
  it('links dependencies across postfix ! and marks ambiguous } / ASI slashes uncertain', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'packages/secret/package.json': '{"name":"secret-pkg","main":"./index.ts"}',
        'packages/secret/index.ts': 'export const s = 1;\n',
        'src/secret.ts': 'export const s = 1;\n',
        'src/brace.ts': 'export const s = 1;\n',
        'src/asi.ts': 'export const s = 1;\n',
        'src/tick.ts': 'export const s = 1;\n',
        'test/bang.test.ts':
          'const a: number | null = 10;\nconst ratio = a! / 2; const mod = require("../src/secret.ts"); // ok\nconst p = a! / 2; const pkg = require("secret-pkg"); // ok\nconsole.log(ratio, mod, p, pkg);\n',
        'test/brace-bare.test.js': 'const c = {} / 2; const mod = require("secret-pkg"); // ok\nconsole.log(c, mod);\n',
        'test/asi.test.ts':
          'type Str = string\n/"/.test("x"); const mod = require("../src/asi.ts"); /"/.test("y")\nconsole.log(mod);\n',
        'test/tick.test.ts':
          "type T = string\n/`/.test('a')\nimport { s } from '../src/tick.ts'\nconst t = /`/\nconsole.log(s, t);\n",
      }),
    );
    expect(edgesFrom(map, 'f:test/bang.test.ts')['f:src/secret.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/bang.test.ts')['f:packages/secret/index.ts']).toBe(STATIC);
    // No regex-state cause; with no lockfile the workspace import is uncertain (DECISIONS 46).
    expect(map.uncertain['u:test/bang.test.ts']).toEqual(['line 3: secret-pkg: there is no lockfile']);
    expect(map.uncertain['u:test/brace-bare.test.js']).toEqual(['line 1: lexer ambiguous-slash']);
    expect(edgesFrom(map, 'f:test/asi.test.ts')['f:src/asi.ts']).toBe(STATIC);
    expect(map.uncertain['u:test/asi.test.ts']).toEqual(['line 2: lexer ambiguous-slash']);
    expect(edgesFrom(map, 'f:test/tick.test.ts')['f:src/tick.ts']).toBe(STATIC);
    expect(map.uncertain['u:test/tick.test.ts']).toEqual(['line 2: lexer ambiguous-slash']);
  });
});

describe('package scope fixes (X1, F4, F5, F9)', () => {
  it('X1: links root __mocks__ for vi.mock of a workspace package', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'packages/lib/package.json': '{"name":"@acme/lib","main":"./src/index.ts"}',
        'packages/lib/src/index.ts': "export const v = 'real';\n",
        '__mocks__/@acme/lib.ts': "export const v = 'mock';\n",
        'test/mocked.test.ts': "vi.mock('@acme/lib');\nimport { v } from '@acme/lib';\nconsole.log(v);\n",
      }),
    );
    expect(edgesFrom(map, 'f:test/mocked.test.ts')['f:__mocks__/@acme/lib.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/mocked.test.ts')['d:__mocks__']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/mocked.test.ts')['d:__mocks__/@acme']).toBe(STATIC);
  });

  it('F4: links browser field targets for workspace entry and internal relative imports', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'packages/lib/package.json':
          '{"name":"@acme/lib","main":"./src/node.ts","browser":{"./src/node.ts":"./src/browser.ts","./src/util.ts":"./src/util-browser.ts"}}',
        'packages/lib/src/node.ts': "import { u } from './util.ts';\nexport const env = 'node' + u;\n",
        'packages/lib/src/browser.ts': "import { u } from './util.ts';\nexport const env = 'browser' + u;\n",
        'packages/lib/src/util.ts': "export const u = 'n';\n",
        'packages/lib/src/util-browser.ts': "export const u = 'b';\n",
        'packages/app/package.json': '{"name":"@acme/app"}',
        'packages/app/test/app.test.ts': "import { env } from '@acme/lib';\nconsole.log(env);\n",
      }),
    );
    expect(edgesFrom(map, 'f:packages/app/test/app.test.ts')['r:packages/lib/src/node.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/lib/src/node.ts')['f:packages/lib/src/browser.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/lib/src/node.ts')['r:packages/lib/src/util.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/lib/src/util.ts')['f:packages/lib/src/util-browser.ts']).toBe(STATIC);
  });

  it('F5: links ${configDir} tsconfig paths targets even when shadowed by a workspace package', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'tsconfig.base.json': '{"compilerOptions":{"paths":{"@acme/lib":["${configDir}/src/mock.ts"],"~/*":["${configDir}/src/*"]}}}',
        'packages/lib/package.json': '{"name":"@acme/lib","main":"./src/index.ts"}',
        'packages/lib/src/index.ts': "export const v = 'ws';\n",
        'packages/app/package.json': '{"name":"@acme/app"}',
        'packages/app/tsconfig.json': '{"extends":"../../tsconfig.base.json"}',
        'packages/app/src/mock.ts': "export const v = 'mock';\n",
        'packages/app/src/util.ts': 'export const u = 1;\n',
        'packages/app/test/app.test.ts': "import { v } from '@acme/lib';\nconsole.log(v);\n",
        'packages/app/test/tilde.test.ts': "import { u } from '~/util.ts';\nconsole.log(u);\n",
      }),
    );
    expect(edgesFrom(map, 'f:packages/app/test/app.test.ts')['f:packages/app/src/mock.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/app/test/tilde.test.ts')['f:packages/app/src/util.ts']).toBe(STATIC);
    // With no lockfile a workspace import is uncertain: a nearer copy could shadow it (DECISIONS 46).
    expect(map.uncertain).toEqual({ 'u:packages/app/test/app.test.ts': ['line 1: @acme/lib: there is no lockfile'] });
  });

  it('F9: links every package named by a package.json imports key and flags missing ones', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'app' },
        'node_modules/pkg-a': { version: '1.0.0', integrity: 'sha512-A' },
        'node_modules/pkg-b': { version: '1.0.0', integrity: 'sha512-B' },
      },
    });
    const bothInstalled = build(
      fakeRepo({
        'package.json': '{"name":"app","imports":{"#dep":{"node":"pkg-a","default":"pkg-b"}}}',
        'package-lock.json': lock,
        'test/a.test.ts': "import { a } from '#dep';\nconsole.log(a);\n",
      }),
    );
    expect(edgesFrom(bothInstalled, 'f:test/a.test.ts')['p:npm:node_modules/pkg-a']).toBe(STATIC);
    expect(edgesFrom(bothInstalled, 'f:test/a.test.ts')['p:npm:node_modules/pkg-b']).toBe(STATIC);
    expect(bothInstalled.uncertain).toEqual({});

    const missingSecond = build(
      fakeRepo({
        'package.json': '{"name":"app","imports":{"#dep":{"node":"pkg-a","default":"pkg-missing"}}}',
        'package-lock.json': lock,
        'test/a.test.ts': "import '#dep';\n",
      }),
    );
    expect(edgesFrom(missingSecond, 'f:test/a.test.ts')['p:npm:node_modules/pkg-a']).toBe(STATIC);
    expect(edgesFrom(missingSecond, 'f:test/a.test.ts')['p:npm:node_modules/pkg-missing']).toBe(STATIC);
    expect(missingSecond.nodes['p:npm:node_modules/pkg-missing']).toBeNull();
    expect(missingSecond.uncertain['u:test/a.test.ts']).toEqual(['line 1: pkg-missing is not in package-lock.json']);

    const missingFirst = build(
      fakeRepo({
        'package.json': '{"name":"app","imports":{"#dep":{"node":"pkg-missing","default":"pkg-b"}}}',
        'package-lock.json': lock,
        'test/a.test.ts': "import '#dep';\n",
      }),
    );
    expect(edgesFrom(missingFirst, 'f:test/a.test.ts')['p:npm:node_modules/pkg-missing']).toBe(STATIC);
    expect(edgesFrom(missingFirst, 'f:test/a.test.ts')['p:npm:node_modules/pkg-b']).toBe(STATIC);
    expect(missingFirst.uncertain['u:test/a.test.ts']).toEqual(['line 1: pkg-missing is not in package-lock.json']);

    const mixed = build(
      fakeRepo({
        'package.json': '{"name":"app","imports":{"#mix":{"node":"./src/local.ts","default":"pkg-a"}}}',
        'package-lock.json': lock,
        'src/local.ts': 'export const x = 1;\n',
        'test/a.test.ts': "import '#mix';\n",
      }),
    );
    expect(edgesFrom(mixed, 'f:test/a.test.ts')['f:src/local.ts']).toBe(STATIC);
    expect(edgesFrom(mixed, 'f:test/a.test.ts')['p:npm:node_modules/pkg-a']).toBe(STATIC);
    expect(mixed.uncertain).toEqual({});
  });
});

describe('symlinks and root index in buildStaticMap (F6, F7, F13)', () => {
  it('links symlinked __mocks__ file and target (F6 variant A)', () => {
    const map = build(
      fakeRepo({
        'package.json': '{ "name": "app" }\n',
        'src/dep.ts': 'export const x = 1;\n',
        'shared/mock-dep.ts': 'export const x = 99;\n',
        'src/__mocks__/dep.ts': { mode: '120000', content: '../../shared/mock-dep.ts' },
        'test/mocked.test.ts': "vi.mock('../src/dep.ts');\nimport { x } from '../src/dep.ts';\n",
      }),
    );
    expect(map.uncertain).toEqual({});
    expect(edgesFrom(map, 'f:test/mocked.test.ts')['f:src/__mocks__/dep.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:test/mocked.test.ts')['f:shared/mock-dep.ts']).toBe(STATIC);
  });

  it('follows symlinked tsconfig.json relative to the symlink dir (F6 variant B)', () => {
    const map = build(
      fakeRepo({
        'package.json': '{ "name": "root", "private": true, "workspaces": ["packages/*"] }\n',
        'tsconfig.base.json': '{ "compilerOptions": { "paths": { "@acme/lib": ["./src/local-lib.ts"] } } }\n',
        'packages/lib/package.json': '{ "name": "@acme/lib", "main": "./src/index.ts" }\n',
        'packages/lib/src/index.ts': "export const v = 'ws';\n",
        'packages/app/package.json': '{ "name": "@acme/app" }\n',
        'packages/app/tsconfig.json': { mode: '120000', content: '../../tsconfig.base.json' },
        'packages/app/src/local-lib.ts': "export const v = 'local';\n",
        'packages/app/test/app.test.ts': "import { v } from '@acme/lib';\n",
      }),
    );
    // With no lockfile a workspace import is uncertain: a nearer copy could shadow it (DECISIONS 46).
    expect(map.uncertain).toEqual({ 'u:packages/app/test/app.test.ts': ['line 1: @acme/lib: there is no lockfile'] });
    expect(edgesFrom(map, 'c:packages/app/test')['f:tsconfig.base.json']).toBe(STATIC);
    expect(edgesFrom(map, 'c:packages/app/test')['f:packages/app/tsconfig.json']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/app/test/app.test.ts')['f:packages/app/src/local-lib.ts']).toBe(STATIC);
  });

  it('marks unfollowable symlinks uncertain in the map, even when a sibling candidate exists (F7)', () => {
    const map = build(
      fakeRepo({
        'package.json': '{ "name": "app", "type": "module" }\n',
        'real/target.ts': 'export const x = 1;\n',
        alias: { mode: '120000', content: 'real' },
        'src/entry.ts': { mode: '120000', content: '../alias/target.ts' },
        'src/outside.ts': { mode: '120000', content: '/etc/hosts' },
        'src/sib.ts': { mode: '120000', content: '../alias/target.ts' },
        'src/sib.js': 'export const z = 1;\n',
        'test/via-link.test.ts': "import { x } from '../src/entry.ts';\n",
        'test/outside.test.ts': "import { y } from '../src/outside.ts';\n",
        'test/sibling.test.ts': "import { z } from '../src/sib';\n",
      }),
    );
    expect(map.uncertain['u:test/via-link.test.ts']).toBeDefined();
    expect(map.uncertain['u:test/outside.test.ts']).toBeDefined();
    expect(map.uncertain['u:test/sibling.test.ts']).toBeDefined();
  });

  it("links root index.ts without emitting 'f:/index.ts' for '..' (F13)", () => {
    const noPkg = build(
      fakeRepo({
        'index.ts': 'export const rootVal = 1;\n',
        'test/dotdot.test.ts': "import { rootVal } from '..';\n",
      }),
    );
    expect('f:/index.ts' in noPkg.nodes).toBe(false);
    expect(edgesFrom(noPkg, 'r:')['f:index.ts']).toBe(STATIC);

    const withPkg = build(
      fakeRepo({
        'package.json': '{ "name": "root" }\n',
        'index.ts': 'export const rootVal = 1;\n',
        'test/dotdot.test.ts': "import { rootVal } from '..';\n",
      }),
    );
    expect('f:/index.ts' in withPkg.nodes).toBe(false);
    expect(edgesFrom(withPkg, 'r:')['r:index']).toBe(STATIC);
    expect(edgesFrom(withPkg, 'r:index')['f:index.ts']).toBe(STATIC);
  });

  it('keeps an ordinary in-repo dangling symlink non-uncertain', () => {
    const dangling = build(fakeRepo({ 'src/a.ts': "import './link.ts';\n", 'src/link.ts': { mode: '120000', content: 'real.ts' } }));
    expect(dangling.uncertain).toEqual({});
    expect(edgesFrom(dangling, 'r:src/link.ts')).toEqual({ 'f:src/link.ts': STATIC });
  });
});

describe('import.meta.glob dialect in static maps', () => {
  it('links leading-slash base, nested braces, [!...] and negated excludes without uncertainty, and leaves extglobs empty', () => {
    const repo = fakeRepo({
      'package.json': '{"name":"app","type":"module"}\n',
      'src/plugins/a.ts': "export const name = 'a';\n",
      'src/plugins/b.mts': "export const name = 'b';\n",
      'src/plugins/c.ts': "export const name = 'c';\n",
      'src/plugins/d.ts': "export const name = 'd';\n",
      'src/pages/base.ts': "export const mods = import.meta.glob('./*.ts', { base: '/src/plugins', eager: true });\n",
      'src/pages/extglob.ts': "export const mods = import.meta.glob('../plugins/*.?(c|m)ts', { eager: true });\n",
      'src/pages/nested.ts': "export const mods = import.meta.glob('../plugins/{a,{c,x}}.ts', { eager: true });\n",
      'src/pages/negclass.ts': "export const mods = import.meta.glob('../plugins/[!a-c].ts', { eager: true });\n",
      'src/pages/negexclude.ts': "export const mods = import.meta.glob(['../plugins/*.ts', '!../plugins/{a,{b,c}}.ts'], { eager: true });\n",
    });
    const map = build(repo);
    expect(map.uncertain).toEqual({});
    expect(edgesFrom(map, 'f:src/pages/base.ts')['f:src/plugins/a.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/pages/base.ts')['f:src/plugins/d.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/pages/nested.ts')['f:src/plugins/a.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/pages/nested.ts')['f:src/plugins/c.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/pages/negclass.ts')['f:src/plugins/d.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/pages/negclass.ts')['f:src/plugins/a.ts']).toBeUndefined();
    expect(edgesFrom(map, 'f:src/pages/negclass.ts')['f:src/plugins/c.ts']).toBeUndefined();
    expect(edgesFrom(map, 'f:src/pages/negexclude.ts')['f:src/plugins/d.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/pages/negexclude.ts')['f:src/plugins/a.ts']).toBeUndefined();
    expect(edgesFrom(map, 'f:src/pages/extglob.ts')['f:src/plugins/a.ts']).toBeUndefined();
    expect(edgesFrom(map, 'f:src/pages/extglob.ts')['f:src/plugins/b.mts']).toBeUndefined();
  });

  it('marks unclosed nested brace globs uncertain', () => {
    const map = build(fakeRepo({ 'src/a.ts': "import.meta.glob('./{a,{b,c}.ts');\n" }));
    expect(map.uncertain['u:src/a.ts']).toBeDefined();
  });
});

describe('cross-lane integrations (A1 + A4 + A5 + A6 + A7)', () => {
  it('A4+A5: follows symlinked package.json object browser overrides and symlinked tsconfig ${configDir}', () => {
    const map = build(
      fakeRepo({
        'shared/browser-pkg.json': '{"name":"@acme/app","browser":{"./src/util.ts":"./src/util-browser.ts","ext-mod":"./src/ext-shim.ts"}}\n',
        'tsconfig.base.json': '{"compilerOptions":{"paths":{"@local/*":["${configDir}/src/*"]}}}\n',
        'packages/app/package.json': { mode: '120000', content: '../../shared/browser-pkg.json' },
        'packages/app/tsconfig.json': { mode: '120000', content: '../../tsconfig.base.json' },
        'packages/app/src/util.ts': 'export const side = "node";\n',
        'packages/app/src/util-browser.ts': 'export const side = "browser";\n',
        'packages/app/src/ext-shim.ts': 'export const ext = 1;\n',
        'packages/app/src/local.ts': 'export const local = 2;\n',
        'packages/app/test/app.test.ts': "import '../src/util.ts';\nimport 'ext-mod';\nimport '@local/local';\n",
      }),
    );
    expect(map.uncertain).toEqual({});
    expect(edgesFrom(map, 'f:packages/app/test/app.test.ts')['r:packages/app/src/util.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/app/src/util.ts')['f:packages/app/src/util-browser.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/app/src/util.ts')['f:packages/app/package.json']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/app/src/util.ts')['f:shared/browser-pkg.json']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/app/test/app.test.ts')['r:packages/app/src/ext-shim.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/app/src/ext-shim.ts')['f:packages/app/src/ext-shim.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/app/src/ext-shim.ts')['f:shared/browser-pkg.json']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/app/test/app.test.ts')['r:packages/app/src/local']).toBe(STATIC);
    expect(edgesFrom(map, 'r:packages/app/src/local')['f:packages/app/src/local.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'c:packages/app/test')['f:packages/app/package.json']).toBe(STATIC);
    expect(edgesFrom(map, 'c:packages/app/test')['f:shared/browser-pkg.json']).toBe(STATIC);
    expect(edgesFrom(map, 'c:packages/app/test')['f:packages/app/tsconfig.json']).toBe(STATIC);
    expect(edgesFrom(map, 'c:packages/app/test')['f:tsconfig.base.json']).toBe(STATIC);
  });

  it('A1+A6+A7: combines caseSensitive: false with leading-slash base, [!...] negation, and collision-free glob keys', () => {
    const map = build(
      fakeRepo({
        'packages/app/package.json': '{"name":"@acme/app","type":"module"}\n',
        'packages/app/src/Plugins/A.TS': 'export const x = 1;\n',
        'packages/app/src/Plugins/C.ts': 'export const x = 2;\n',
        'packages/app/src/Plugins/D.TS': 'export const x = 3;\n',
        'packages/app/src/Plugins/e.ts': 'export const x = 4;\n',
        'packages/app/test/glob.test.ts':
          "export const mods = import.meta.glob('./[!a-c].ts', { base: '/SRC/Plugins', caseSensitive: false, eager: true });\n",
      }),
    );
    // `D.TS` is not lexed (extensions are matched case-sensitively), so the glob that loads it makes it
    // uncertain (DECISIONS 48).
    expect(map.uncertain).toEqual({ 'u:packages/app/src/Plugins/D.TS': ['a .TS file that is imported is not lexed, so its own imports are unknown'] });
    expect(edgesFrom(map, 'f:packages/app/test/glob.test.ts')['f:packages/app/src/Plugins/D.TS']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/app/test/glob.test.ts')['f:packages/app/src/Plugins/e.ts']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/app/test/glob.test.ts')['f:packages/app/src/Plugins/A.TS']).toBeUndefined();
    expect(edgesFrom(map, 'f:packages/app/test/glob.test.ts')['f:packages/app/src/Plugins/C.ts']).toBeUndefined();
    const expectedKey = globNode(['packages/app/[sS][rR][cC]/[pP][lL][uU][gG][iI][nN][sS]/[^/a-cA-C].[tT][sS]']);
    expect(map.globs[expectedKey]).toBeDefined();
  });
});

describe('the JSX automatic runtime (DECISIONS 44)', () => {
  const lock = (...names: string[]) =>
    JSON.stringify({
      lockfileVersion: 3,
      packages: { '': { name: 'app' }, ...Object.fromEntries(names.map((name) => [`node_modules/${name}`, { version: '1.0.0', integrity: `sha512-${name}` }])) },
    });
  const reaches = (map: TrommelMap, from: string, to: string): boolean => {
    const seen = new Set([from]);
    const queue = [from];
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      if (key === to) {
        return true;
      }
      for (const next of Object.keys(edgesFrom(map, key))) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  };
  const view = (head: string) => `${head}export const v = <div />;\n`;
  const runtimes = ['src/jsx/jsx-runtime.ts', 'src/jsx/jsx-dev-runtime.ts'];
  // hono's shape (finding 1): a solution tsconfig with no jsx, and a pragma relative to each test.
  const HONO = {
    'package.json': '{"name":"app"}',
    'package-lock.json': lock(),
    'tsconfig.json': '{"files":[],"references":[{"path":"./tsconfig.build.json"}]}',
    'src/jsx/jsx-runtime.ts': "export { jsxDEV as jsx } from './jsx-dev-runtime';\n",
    'src/jsx/jsx-dev-runtime.ts': 'export const jsxDEV = 1;\n',
    'src/jsx/dom/index.test.tsx': view('/** @jsxImportSource ../ */\n'),
    'src/helper/css/index.test.tsx': view('/** @jsxImportSource ../../jsx */\n'),
  };
  const HONO_TESTS = ['src/helper/css/index.test.tsx', 'src/jsx/dom/index.test.tsx'];

  it("links a pragma's source to both runtime modules, resolved from the file, as hono writes it", () => {
    const map = build(fakeRepo(HONO), { tests: HONO_TESTS });
    for (const test of HONO_TESTS) {
      for (const runtime of runtimes) {
        expect(reaches(map, `f:${test}`, `f:${runtime}`), `${test} → ${runtime}`).toBe(true);
      }
      expect(edgesFrom(map, `f:${test}`)['p:npm:node_modules/react']).toBeUndefined();
    }
    expect(map.uncertain).toEqual({});
  });

  it('selects every test that loads the runtime when the runtime changes (hono finding 1)', () => {
    const head = { ...HONO, 'src/jsx/jsx-dev-runtime.ts': 'export const jsxDEV = 2;\n' };
    const selection = selectStatic(mapOf(fakeRepo(HONO), { tests: HONO_TESTS }), headOf(fakeRepo(head), { tests: HONO_TESTS }), {});
    expect(selection.affected.map((a) => a.test).sort()).toEqual(HONO_TESTS);
    expect(selection.wouldSkip).toEqual([]);
  });

  it('takes the source from the governing tsconfig and its extends chain, and an edit to it reaches the file', () => {
    const files = {
      'package-lock.json': lock('preact', 'react'),
      'tsconfig.base.json': '{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"preact"}}',
      'tsconfig.json': '{"extends":"./tsconfig.base.json"}',
      'src/view.tsx': view(''),
      'test/view.test.ts': "import '../src/view';\n",
    };
    const map = build(fakeRepo(files));
    expect(edgesFrom(map, 'f:src/view.tsx')['p:npm:node_modules/preact']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/view.tsx')['p:npm:node_modules/react']).toBeUndefined();
    expect(reaches(map, 'f:src/view.tsx', 'f:tsconfig.base.json')).toBe(true);
    expect(map.uncertain).toEqual({});
    const head = { ...files, 'tsconfig.base.json': '{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"react"}}' };
    expect(selectStatic(mapOf(fakeRepo(files)), headOf(fakeRepo(head)), {}).affected.map((a) => a.test)).toEqual(['test/view.test.ts']);
  });

  it('defaults to react, linked through the lockfile', () => {
    const map = build(fakeRepo({ 'package-lock.json': lock('react'), 'src/view.tsx': view('') }));
    expect(edgesFrom(map, 'f:src/view.tsx')['p:npm:node_modules/react']).toBe(STATIC);
    expect(map.uncertain).toEqual({});
  });

  it('makes a file uncertain when the default react is not installed: the source may come from a runner config', () => {
    const map = build(fakeRepo({ 'package-lock.json': lock(), 'src/view.tsx': view('// a view\n') }));
    expect(edgesFrom(map, 'f:src/view.tsx')['p:npm:node_modules/react']).toBe(STATIC);
    expect(map.nodes['p:npm:node_modules/react']).toBeNull();
    expect(map.uncertain['u:src/view.tsx']).toEqual(['line 2: JSX automatic runtime: react is not in package-lock.json']);
  });

  it('makes a file uncertain when a relative source resolves to nothing', () => {
    const map = build(fakeRepo({ 'package-lock.json': lock(), 'src/view.tsx': view('/** @jsxImportSource ./nowhere */\n') }));
    expect(map.uncertain['u:src/view.tsx']).toEqual([
      'line 1: JSX automatic runtime: ./nowhere/jsx-runtime is unresolved (not found)',
      'line 1: JSX automatic runtime: ./nowhere/jsx-dev-runtime is unresolved (not found)',
    ]);
  });

  it('adds nothing to a .ts file, which cannot hold JSX, even with a pragma', () => {
    const map = build(fakeRepo({ ...HONO, 'src/jsx/a.ts': '/** @jsxImportSource ./ */\nexport const a = 1;\n' }), { tests: HONO_TESTS });
    expect(Object.keys(edgesFrom(map, 'f:src/jsx/a.ts'))).toEqual(['c:src/jsx']);
  });

  it('adds them to every .tsx and .jsx file, and to a .js, .mjs or .cjs file where the lexer saw JSX', () => {
    const map = build(
      fakeRepo({
        'package-lock.json': lock('react'),
        'src/a.js': view(''),
        'src/b.js': 'export const b = 1 < 2;\n',
        'src/c.mjs': view(''),
        'src/d.cjs': view(''),
        'src/e.jsx': 'export const e = 1;\n',
        'src/f.tsx': 'export const f = 1;\n',
      }),
    );
    const linked = (path: string) => edgesFrom(map, `f:${path}`)['p:npm:node_modules/react'] === STATIC;
    expect(['src/a.js', 'src/b.js', 'src/c.mjs', 'src/d.cjs', 'src/e.jsx', 'src/f.tsx'].filter(linked)).toEqual(['src/a.js', 'src/c.mjs', 'src/d.cjs', 'src/e.jsx', 'src/f.tsx']);
  });

  it('adds the configured source too unless a leading pragma is certain', () => {
    const map = build(
      fakeRepo({
        'package-lock.json': lock('react', 'preact'),
        'src/a.tsx': view('const s = "/** @jsxImportSource preact */";\n'),
        'src/b.tsx': view('/** @jsxImportSource preact */\n'),
      }),
    );
    expect(edgesFrom(map, 'f:src/a.tsx')).toMatchObject({ 'p:npm:node_modules/react': STATIC, 'p:npm:node_modules/preact': STATIC });
    expect(edgesFrom(map, 'f:src/b.tsx')['p:npm:node_modules/preact']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/b.tsx')['p:npm:node_modules/react']).toBeUndefined();
  });

  it('adds them whatever tsconfig jsx and an @jsxRuntime pragma say', () => {
    const map = build(
      fakeRepo({
        'package-lock.json': lock('react'),
        'tsconfig.json': '{"compilerOptions":{"jsx":"preserve"}}',
        'src/a.tsx': view('/** @jsxRuntime classic */\n'),
      }),
    );
    expect(edgesFrom(map, 'f:src/a.tsx')['p:npm:node_modules/react']).toBe(STATIC);
  });

  it('makes a file uncertain when the tsconfig that may name its source cannot be read', () => {
    const map = build(fakeRepo({ 'package-lock.json': lock('react'), 'tsconfig.json': '{', 'src/a.tsx': view('') }));
    expect(map.uncertain['u:src/a.tsx']).toContain('line 1: JSX automatic runtime: the import source depends on a tsconfig that cannot be read');
  });
});

// HANDOFF §8 item 8, DECISIONS 47: a directory other than the root that holds a lockfile and is no
// workspace member is a project of its own, installed there, so the root lockfile does not say what a
// bare import below it loads.
describe('nested project lockfiles', () => {
  const NESTED: Record<string, string> = {
    'package.json': '{"name":"root","workspaces":["packages/*"]}',
    'package-lock.json': LOCK,
    'packages/a/package.json': '{"name":"@acme/a"}',
    'packages/a/package-lock.json': '{"lockfileVersion":3,"packages":{}}\n',
    'packages/a/index.js': "import _ from 'lodash';\n",
    'packages/a/fixtures/proj/yarn.lock': '# yarn lockfile v1\n',
    'packages/a/fixtures/proj/x.js': "require('lodash');\nrequire('./y');\n",
    'packages/a/fixtures/proj/y.js': '',
    'dev-docs/package.json': '{"private":true}',
    'dev-docs/yarn.lock': 'not a lockfile {{{\n',
    'dev-docs/src/h.js':
      "import React from 'react';\nimport _ from 'lodash';\nimport { a } from '@acme/a';\nimport fs from 'node:fs';\nimport path from 'path';\nimport { b } from './b.js';\nimport type { T } from 'types-only';\nimport x from '#internal';\n",
    'dev-docs/src/b.js': 'export const b = 1;\n',
    'dev-docs/site/pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
    'dev-docs/site/s.js': "import 'lodash';\n",
    'src/main.ts': "import _ from 'lodash';\n",
  };
  const map = build(fakeRepo(NESTED));

  it('makes a bare import below a non-member lockfile uncertain, and links that lockfile, whatever its format', () => {
    expect(map.uncertain['u:dev-docs/src/h.js']).toEqual([
      'line 1: react is not in package-lock.json',
      'line 8: #internal is unresolved (not imported)',
      'line 1: react: dev-docs has its own lockfile',
      'line 2: lodash: dev-docs has its own lockfile',
      'line 3: @acme/a: dev-docs has its own lockfile',
      'line 8: #internal: dev-docs has its own lockfile',
    ]);
    expect(edgesFrom(map, 'f:dev-docs/src/h.js')['f:dev-docs/yarn.lock']).toBe(STATIC);
    expect(map.nodes['f:dev-docs/yarn.lock']).toMatch(/^[0-9a-f]{40}$/);
    // A relative import, a builtin and a type-only import load nothing from node_modules.
    expect(map.uncertain['u:dev-docs/src/b.js']).toBeUndefined();
  });

  it('takes the deepest project, and a lockfile in a member subdirectory makes one', () => {
    expect(map.uncertain['u:dev-docs/site/s.js']).toEqual(['line 1: lodash: dev-docs/site has its own lockfile']);
    expect(edgesFrom(map, 'f:dev-docs/site/s.js')['f:dev-docs/site/pnpm-lock.yaml']).toBe(STATIC);
    expect(edgesFrom(map, 'f:dev-docs/site/s.js')['f:dev-docs/yarn.lock']).toBeUndefined();
    expect(map.uncertain['u:packages/a/fixtures/proj/x.js']).toEqual(['line 1: lodash: packages/a/fixtures/proj has its own lockfile']);
  });

  it("ignores a member's own lockfile, which the root install does not read", () => {
    expect(map.uncertain['u:packages/a/index.js']).toBeUndefined();
    expect(edgesFrom(map, 'f:packages/a/index.js')['p:npm:node_modules/lodash']).toBe(STATIC);
    expect(edgesFrom(map, 'f:packages/a/index.js')['f:packages/a/package-lock.json']).toBeUndefined();
    expect(map.uncertain['u:src/main.ts']).toBeUndefined();
  });

  it('changes nothing in a repository without one', () => {
    const plain = Object.fromEntries(Object.entries(NESTED).filter(([path]) => !/\/(yarn\.lock|pnpm-lock\.yaml)$/.test(path)));
    const flat = build(fakeRepo(plain));
    expect(Object.keys(flat.uncertain)).toEqual(['u:dev-docs/src/h.js']);
    expect(flat.uncertain['u:dev-docs/src/h.js']).toEqual(['line 1: react is not in package-lock.json', 'line 8: #internal is unresolved (not imported)']);
  });
});

// The foundation review's M6, probe 6: a workspace package that a nearer installed copy shadows.
// packages/lib is the workspace package lib, at 2.0.0. packages/app declares lib@^1.0.0, so every
// format installs a registry copy, 1.0.0, nearer to app than the workspace link. The import keeps
// its edges to the member's files and gains the edge of whatever the lockfile's lookup finds.
describe('a workspace package shadowed by an installed copy (M6, probe 6)', () => {
  const MEMBERS = {
    'packages/lib/package.json': '{"name":"lib","version":"2.0.0","main":"index.js"}\n',
    'packages/lib/index.js': '',
    'packages/lib/src/self.ts': "import 'lib';\n",
    'packages/app/package.json': '{"name":"app","dependencies":{"lib":"^1.0.0"}}\n',
    'packages/app/src/x.ts': "import 'lib';\n",
  };

  /** The importer in packages/app reaches the member's entry and the copy's lookup, and is not uncertain. */
  function expectShadowed(map: TrommelMap): void {
    const x = edgesFrom(map, 'f:packages/app/src/x.ts');
    expect(x['f:packages/lib/index.js']).toBe(STATIC);
    expect(x['p:npm:packages/app/node_modules/lib']).toBe(STATIC);
    expect(map.uncertain['u:packages/app/src/x.ts']).toBeUndefined();
  }

  it('npm: the copy nested in packages/app/node_modules', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'root', workspaces: ['packages/*'] },
        'node_modules/lib': { resolved: 'packages/lib', link: true },
        'packages/app': { name: 'app', dependencies: { lib: '^1.0.0' } },
        'packages/app/node_modules/lib': { version: '1.0.0', integrity: 'sha512-copy' },
        'packages/lib': { name: 'lib', version: '2.0.0' },
      },
    });
    const map = build(fakeRepo({ 'package.json': '{"name":"root","workspaces":["packages/*"]}\n', 'package-lock.json': lock, ...MEMBERS }));
    expectShadowed(map);
    expect(map.nodes['p:npm:packages/app/node_modules/lib']).toBe('sha512-copy');
    // The member's own link is an edge too: its hash changes only if the location stops being the link.
    expect(edgesFrom(map, 'f:packages/lib/src/self.ts')['p:npm:node_modules/lib']).toBe(STATIC);
    expect(map.nodes['p:npm:node_modules/lib']).toBe('link:packages/lib');
  });

  it("pnpm: app's lookup resolves to the registry entry, another member's to the link", () => {
    const lock = [
      "lockfileVersion: '9.0'",
      '',
      'importers:',
      '',
      '  .: {}',
      '',
      '  packages/app:',
      '    dependencies:',
      '      lib:',
      '        specifier: ^1.0.0',
      '        version: 1.0.0',
      '',
      '  packages/lib: {}',
      '',
      '  packages/other:',
      '    dependencies:',
      '      lib:',
      '        specifier: workspace:*',
      '        version: link:../lib',
      '',
      'packages:',
      '',
      '  lib@1.0.0:',
      '    resolution: {integrity: sha512-copy}',
      '',
      'snapshots:',
      '',
      '  lib@1.0.0: {}',
      '',
    ].join('\n');
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","private":true}\n',
        'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
        'pnpm-lock.yaml': lock,
        ...MEMBERS,
        'packages/other/package.json': '{"name":"other","dependencies":{"lib":"workspace:*"}}\n',
        'packages/other/src/z.ts': "import 'lib';\n",
        'scripts/s.ts': "import 'lib';\n",
      }),
    );
    expectShadowed(map);
    expect(edgesFrom(map, 'p:npm:packages/app/node_modules/lib')).toEqual({ 'p:pnpm:lib@1.0.0': STATIC });
    expect(edgesFrom(map, 'f:packages/other/src/z.ts')['p:npm:packages/other/node_modules/lib']).toBe(STATIC);
    expect(map.nodes['p:npm:packages/other/node_modules/lib']).toBe('link:packages/lib');
    // The root declares no lib: case 2 of the lookup, the name node, which covers every copy.
    expect(edgesFrom(map, 'f:scripts/s.ts')['p:pnpm:lib@*']).toBe(STATIC);
    expect(edgesFrom(map, 'p:pnpm:lib@*')).toEqual({ 'p:pnpm:lib@1.0.0': STATIC });
  });

  it("Berry (node-modules or Plug'n'Play): app's lookup resolves to the registry entry", () => {
    const lock = [
      '__metadata:',
      '  version: 8',
      '  cacheKey: 10c0',
      '',
      '"app@workspace:packages/app":',
      '  version: 0.0.0-use.local',
      '  resolution: "app@workspace:packages/app"',
      '  dependencies:',
      '    lib: "npm:^1.0.0"',
      '  languageName: unknown',
      '  linkType: soft',
      '',
      '"lib@npm:^1.0.0":',
      '  version: 1.0.0',
      '  resolution: "lib@npm:1.0.0"',
      '  checksum: 10c0/copy',
      '  languageName: node',
      '  linkType: hard',
      '',
      '"lib@workspace:packages/lib":',
      '  version: 0.0.0-use.local',
      '  resolution: "lib@workspace:packages/lib"',
      '  languageName: unknown',
      '  linkType: soft',
      '',
      '"root@workspace:.":',
      '  version: 0.0.0-use.local',
      '  resolution: "root@workspace:."',
      '  languageName: unknown',
      '  linkType: soft',
      '',
    ].join('\n');
    const map = build(fakeRepo({ 'package.json': '{"name":"root","workspaces":["packages/*"]}\n', 'yarn.lock': lock, ...MEMBERS }));
    expect(map.lockfile).toEqual({ kind: 'yarn-berry', path: 'yarn.lock' });
    expectShadowed(map);
    expect(edgesFrom(map, 'p:npm:packages/app/node_modules/lib')).toEqual({ 'p:yarn:lib@npm:1.0.0': STATIC });
  });

  it("classic yarn: app's range has an entry of its own, so app does not get the link", () => {
    const lock = ['# yarn lockfile v1', '', '', 'lib@^1.0.0:', '  version "1.0.0"', '  resolved "https://registry.yarnpkg.com/lib/-/lib-1.0.0.tgz#c0"', '  integrity sha512-copy', ''].join('\n');
    const map = build(fakeRepo({ 'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}\n', 'yarn.lock': lock, ...MEMBERS }));
    expect(map.lockfile).toEqual({ kind: 'yarn-classic', path: 'yarn.lock' });
    expectShadowed(map);
    expect(edgesFrom(map, 'p:npm:packages/app/node_modules/lib')).toEqual({ 'p:yarn:lib@1.0.0': STATIC });
  });

  // prettier's scripts/release/run.js (its review, Finding 1): the root's name, imported from a package
  // scope with no name, where Node does no self-reference and loads the root's installed copy.
  it("the root's name from outside the root's package scope also gets the installed copy's edge", () => {
    const lock = [
      '__metadata:',
      '  version: 8',
      '  cacheKey: 10c0',
      '',
      '"app@npm:^1.0.0":',
      '  version: 1.0.0',
      '  resolution: "app@npm:1.0.0"',
      '  checksum: 10c0/app',
      '  languageName: node',
      '  linkType: hard',
      '',
      '"app@workspace:.":',
      '  version: 0.0.0-use.local',
      '  resolution: "app@workspace:."',
      '  dependencies:',
      '    app: "npm:^1.0.0"',
      '  languageName: unknown',
      '  linkType: soft',
      '',
    ].join('\n');
    const map = build(
      fakeRepo({
        'package.json': '{"name":"app","version":"2.0.0","devDependencies":{"app":"^1.0.0"}}\n',
        'yarn.lock': lock,
        'scripts/release/package.json': '{"type":"module"}\n',
        'scripts/release/run.js': "await import('app/package.json');\n",
      }),
    );
    const run = edgesFrom(map, 'f:scripts/release/run.js');
    expect(run['p:npm:node_modules/app']).toBe(STATIC);
    expect(edgesFrom(map, 'p:npm:node_modules/app')).toEqual({ 'p:yarn:app@npm:1.0.0': STATIC });
    expect(run['f:package.json']).toBe(STATIC); // the root claim stays, a precision cost
    expect(map.uncertain).toEqual({});
  });

  it('a workspace import is uncertain when there is no lockfile: which copy loads is unknowable', () => {
    const map = build(fakeRepo({ 'package.json': '{"name":"root","workspaces":["packages/*"]}\n', ...MEMBERS }));
    expect(map.lockfile).toEqual({ kind: 'none' });
    expect(edgesFrom(map, 'f:packages/app/src/x.ts')['f:packages/lib/index.js']).toBe(STATIC);
    expect(map.uncertain['u:packages/app/src/x.ts']).toEqual(['line 1: lib: there is no lockfile']);
  });

  it('a workspace import depends on a lockfile it cannot parse, as well as on the member', () => {
    const map = build(fakeRepo({ 'package.json': '{"name":"root","workspaces":["packages/*"]}\n', 'bun.lock': '{}\n', ...MEMBERS }));
    const x = edgesFrom(map, 'f:packages/app/src/x.ts');
    expect(x['f:bun.lock']).toBe(STATIC);
    expect(x['f:packages/lib/index.js']).toBe(STATIC);
    expect(map.uncertain).toEqual({});
  });

  it('a subpath the member does not export stays uncertain, with the lookup edge too', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","workspaces":["packages/*"]}\n',
        'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/lib': { resolved: 'packages/lib', link: true } } }),
        'packages/lib/package.json': '{"name":"lib","exports":{".":"./index.js"}}\n',
        'packages/lib/index.js': '',
        'src/a.ts': "import 'lib/internal';\n",
      }),
    );
    expect(map.uncertain['u:src/a.ts']).toEqual(['line 1: lib/internal is unresolved (not exported)']);
    expect(edgesFrom(map, 'f:src/a.ts')['p:npm:node_modules/lib']).toBe(STATIC);
  });

  it('a workspace import that finds no file is unresolved, not external', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","workspaces":["packages/*"]}\n',
        'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/lib': { resolved: 'packages/lib', link: true } } }),
        'packages/lib/package.json': '{"name":"lib","main":"missing.js"}\n',
        'src/a.ts': "import 'lib';\n",
      }),
    );
    expect(map.uncertain['u:src/a.ts']).toEqual(['line 1: lib is unresolved (not found)']);
    expect(edgesFrom(map, 'f:src/a.ts')['p:npm:node_modules/lib']).toBe(STATIC);
  });
});

describe('a file: or link: dependency outside the workspace (M6, probe 5)', () => {
  const ROOT = { 'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}\n' };
  const PNPM_ROOT = { 'package.json': '{"name":"root","private":true}\n', 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n' };
  const VENDOR = {
    'vendor/foo/package.json': '{"name":"foo","version":"1.0.0","main":"lib/index.js"}\n',
    'vendor/foo/lib/index.js': "require('./util.js');\n",
    'vendor/foo/lib/util.js': '',
    'packages/app/src/x.ts': "import 'foo';\n",
  };
  const app = (spec: string): Record<string, string> => ({ 'packages/app/package.json': `{"name":"app","dependencies":{"foo":"${spec}"}}\n` });
  const pnpmLock = (version: string, extra = ''): string =>
    `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/app:\n    dependencies:\n      foo:\n        specifier: ${version}\n        version: ${version}\n${extra}`;

  /** The importer reaches the linked package's entry file and is not uncertain. */
  function expectFollowed(map: TrommelMap): void {
    expect(edgesFrom(map, 'f:packages/app/src/x.ts')['f:vendor/foo/lib/index.js']).toBe(STATIC);
    expect(map.uncertain['u:packages/app/src/x.ts']).toBeUndefined();
  }

  it('npm: a file: directory is a link entry with its resolved directory', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'root', workspaces: ['packages/*'] },
        'node_modules/app': { resolved: 'packages/app', link: true },
        'node_modules/foo': { resolved: 'vendor/foo', link: true },
        'packages/app': { name: 'app', dependencies: { foo: 'file:../../vendor/foo' } },
        'vendor/foo': { name: 'foo', version: '1.0.0' },
      },
    });
    const map = build(fakeRepo({ ...ROOT, 'package-lock.json': lock, ...VENDOR, ...app('file:../../vendor/foo') }));
    expectFollowed(map);
    expect(edgesFrom(map, 'f:packages/app/src/x.ts')['p:npm:node_modules/foo']).toBe(STATIC);
    expect(map.nodes['p:npm:node_modules/foo']).toBe('link:vendor/foo');
  });

  it('pnpm: a link: dependency', () => {
    const map = build(fakeRepo({ ...PNPM_ROOT, 'pnpm-lock.yaml': pnpmLock('link:../../vendor/foo'), ...VENDOR, ...app('link:../../vendor/foo') }));
    expectFollowed(map);
    expect(map.nodes['p:npm:packages/app/node_modules/foo']).toBe('link:vendor/foo');
  });

  it('pnpm: a file: directory, which pnpm copies, gets the same edges', () => {
    const extra = '\npackages:\n\n  foo@file:vendor/foo:\n    resolution: {directory: vendor/foo, type: directory}\n\nsnapshots:\n\n  foo@file:vendor/foo: {}\n';
    const lock = `lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  packages/app:\n    dependencies:\n      foo:\n        specifier: file:../../vendor/foo\n        version: file:vendor/foo\n${extra}`;
    const map = build(fakeRepo({ ...PNPM_ROOT, 'pnpm-lock.yaml': lock, ...VENDOR, ...app('file:../../vendor/foo') }));
    expectFollowed(map);
    expect(edgesFrom(map, 'p:npm:packages/app/node_modules/foo')).toEqual({ 'p:pnpm:foo@file:vendor/foo': STATIC });
  });

  it('pnpm: a link the lockfile has and the declaration does not (an override) is followed too', () => {
    const map = build(fakeRepo({ ...PNPM_ROOT, 'pnpm-lock.yaml': pnpmLock('link:../../vendor/foo'), ...VENDOR, ...app('^1.0.0') }));
    expectFollowed(map);
  });

  it('npm: a link entry the declaration does not show is followed too', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'root', workspaces: ['packages/*'] },
        'node_modules/foo': { resolved: 'vendor/foo', link: true },
        'packages/app': { name: 'app', dependencies: { foo: '^1.0.0' } },
      },
    });
    expectFollowed(build(fakeRepo({ ...ROOT, 'package-lock.json': lock, ...VENDOR, ...app('^1.0.0') })));
  });

  it.each(['link', 'portal', 'file'] as const)('Berry: a %s: dependency', (protocol) => {
    const locator = 'locator=app%40workspace%3Apackages%2Fapp';
    const descriptor = `${protocol}:../../vendor/foo::${locator}`;
    const resolution = protocol === 'file' ? `foo@file:../../vendor/foo#../../vendor/foo::hash=0a1b2c&${locator}` : `foo@${descriptor}`;
    const lock = [
      '__metadata:\n  version: 8\n  cacheKey: 10c0\n',
      `"app@workspace:packages/app":\n  version: 0.0.0-use.local\n  resolution: "app@workspace:packages/app"\n  dependencies:\n    foo: "${descriptor}"\n  languageName: unknown\n  linkType: soft\n`,
      `"foo@${descriptor}":\n  version: ${protocol === 'link' ? '0.0.0-use.local' : '1.0.0'}\n  resolution: "${resolution}"\n  languageName: ${protocol === 'link' ? 'unknown' : 'node'}\n  linkType: ${protocol === 'file' ? 'hard' : 'soft'}\n`,
      '"root@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "root@workspace:."\n  languageName: unknown\n  linkType: soft\n',
    ].join('\n');
    const map = build(fakeRepo({ ...ROOT, 'yarn.lock': lock, ...VENDOR, ...app(`${protocol}:../../vendor/foo`) }));
    expect(map.lockfile).toEqual({ kind: 'yarn-berry', path: 'yarn.lock' });
    expectFollowed(map);
  });

  it.each(['file', 'link'] as const)('classic yarn: a %s: dependency', (protocol) => {
    // Classic yarn writes a file: dependency into yarn.lock, and never a link: one.
    const entry = protocol === 'file' ? '"foo@file:../../vendor/foo":\n  version "1.0.0"\n' : '';
    const map = build(fakeRepo({ ...ROOT, 'yarn.lock': `# yarn lockfile v1\n\n\n${entry}`, ...VENDOR, ...app(`${protocol}:../../vendor/foo`) }));
    // The reader refuses a file: entry, which has neither integrity nor resolved, so that lockfile is
    // unparseable: the declaration alone is followed.
    expect(map.lockfile.kind).toBe(protocol === 'file' ? 'unparseable' : 'yarn-classic');
    expectFollowed(map);
  });

  it('a link to a directory outside the repository makes the importer uncertain', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'root', workspaces: ['packages/*'] },
        'node_modules/foo': { resolved: '../elsewhere/foo', link: true },
        'packages/app': { name: 'app', dependencies: { foo: 'file:../../../elsewhere/foo' } },
      },
    });
    const map = build(fakeRepo({ ...ROOT, 'package-lock.json': lock, 'packages/app/src/x.ts': "import 'foo';\n", ...app('file:../../../elsewhere/foo') }));
    expect(map.uncertain['u:packages/app/src/x.ts']).toContain('line 1: foo is linked outside the repository (../elsewhere/foo)');
  });

  it("a file: tarball in the repository: an edge to the tarball's f: node and to the lockfile's", () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'root', workspaces: ['packages/*'] },
        'node_modules/foo': { version: '1.0.0', resolved: 'file:vendor/foo-1.0.0.tgz', integrity: 'sha512-tarball' },
        'packages/app': { name: 'app', dependencies: { foo: 'file:../../vendor/foo-1.0.0.tgz' } },
      },
    });
    const map = build(fakeRepo({ ...ROOT, 'package-lock.json': lock, 'vendor/foo-1.0.0.tgz': 'tarball', 'packages/app/src/x.ts': "import 'foo';\n", ...app('file:../../vendor/foo-1.0.0.tgz') }));
    const x = edgesFrom(map, 'f:packages/app/src/x.ts');
    expect(x['f:vendor/foo-1.0.0.tgz']).toBe(STATIC);
    expect(x['p:npm:node_modules/foo']).toBe(STATIC);
    expect(map.uncertain['u:packages/app/src/x.ts']).toBeUndefined();
  });

  it('a linked directory with no package.json: its index file', () => {
    const map = build(
      fakeRepo({ ...PNPM_ROOT, 'pnpm-lock.yaml': pnpmLock('link:../../vendor/bar'), 'vendor/bar/index.js': '', 'packages/app/src/x.ts': "import 'foo';\n", ...app('link:../../vendor/bar') }),
    );
    // Through the index probe's hub, and the absent package.json as a node of its own.
    expect(edgesFrom(map, 'f:packages/app/src/x.ts')['r:vendor/bar/index']).toBe(STATIC);
    expect(edgesFrom(map, 'r:vendor/bar/index')).toEqual({ 'f:vendor/bar/index.js': STATIC });
    expect(edgesFrom(map, 'f:packages/app/src/x.ts')['f:vendor/bar/package.json']).toBe(STATIC);
    expect(map.uncertain['u:packages/app/src/x.ts']).toBeUndefined();
  });

  it('a linked directory where nothing resolves leaves the import unresolved, not external', () => {
    const { 'vendor/foo/lib/index.js': _entry, ...rest } = VENDOR;
    const map = build(fakeRepo({ ...PNPM_ROOT, 'pnpm-lock.yaml': pnpmLock('link:../../vendor/foo'), ...rest, ...app('link:../../vendor/foo') }));
    expect(map.uncertain['u:packages/app/src/x.ts']).toEqual(['line 1: foo is unresolved (not found)']);
    expect(edgesFrom(map, 'f:packages/app/src/x.ts')['p:npm:packages/app/node_modules/foo']).toBe(STATIC);
  });
});

describe('files that an import loads and the engine does not lex (DECISIONS 48)', () => {
  const unknown = (what: string) => `a ${what} that is imported is not lexed, so its own imports are unknown`;

  it.each(['vue', 'svelte', 'astro', 'mdx', 'md', 'html'])('gives a loaded .%s file a u: node of its own, which every importer reaches', (ext) => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/main.ts': `import App from './App.${ext}';\n`,
      [`src/App.${ext}`]: "<script>import x from './x';</script>\n",
      'src/x.ts': '',
      'test/a.test.ts': "import '../src/main';\n",
    });
    const map = build(repo);
    expect(map.uncertain[`u:src/App.${ext}`]).toEqual([unknown(`.${ext} file`)]);
    expect(edgesFrom(map, `f:src/App.${ext}`)[`u:src/App.${ext}`]).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/main.ts')[`f:src/App.${ext}`]).toBe(STATIC);
    expect(map.uncertain['u:src/main.ts']).toBeUndefined();
  });

  it('makes a file with no extension uncertain when require loads it, since Node runs it as CommonJS', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'scripts/run.cjs': "require('../.yarn/sdks/typescript/bin/tsc');\n",
      '.yarn/sdks/typescript/bin/tsc': "#!/usr/bin/env node\nrequire('../lib/tsc.js');\n",
      '.yarn/sdks/typescript/bin/tsserver': "#!/usr/bin/env node\nrequire('../lib/tsserver.js');\n",
      '.yarn/sdks/typescript/lib/tsc.js': '',
    });
    const map = build(repo);
    expect(map.uncertain['u:.yarn/sdks/typescript/bin/tsc']).toEqual([unknown('file with no extension')]);
    // Nothing loads tsserver, so nothing can reach what it would import.
    expect(map.uncertain['u:.yarn/sdks/typescript/bin/tsserver']).toBeUndefined();
  });

  it('makes a .vue file uncertain whether a glob, a dynamic import or a mock loads it', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/glob.ts': "export const pages = import.meta.glob('./pages/*.vue');\n",
      'src/pages/A.vue': '',
      'src/lazy.ts': "export const B = () => import('./B.vue');\n",
      'src/B.vue': '',
      'test/c.test.ts': "vi.mock('../src/C.vue');\n",
      'src/C.vue': '',
    });
    const map = build(repo);
    expect(Object.keys(map.uncertain).sort()).toEqual(['u:src/B.vue', 'u:src/C.vue', 'u:src/pages/A.vue']);
  });

  it('gives a loaded data file or declaration no uncertainty', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': ["import './x.json';", "import './logo.png';", "import './font.woff2';", "import './icon.svg';", "import './y.yaml';", "import './notes.txt';", "require('./addon.node');", "import './types.d';"].join('\n'),
      'src/x.json': '{}',
      'src/logo.png': 'png',
      'src/font.woff2': 'woff2',
      'src/icon.svg': '<svg/>',
      'src/y.yaml': 'a: 1',
      'src/notes.txt': 'notes',
      'src/addon.node': 'elf',
      'src/types.d.ts': "import './never';\n",
    });
    const map = build(repo);
    expect(map.uncertain).toEqual({});
    expect(edgesFrom(map, 'f:src/a.ts')['f:src/logo.png']).toBe(STATIC);
  });

  it('leaves a file that only a URL names, or that nothing imports, as it is', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "const u = new URL('./App.vue', import.meta.url);\n",
      'src/App.vue': '',
      'src/Other.vue': '',
    });
    const map = build(repo);
    expect(edgesFrom(map, 'f:src/a.ts')['f:src/App.vue']).toBe(STATIC);
    expect(map.uncertain).toEqual({});
  });

  it("follows a loaded stylesheet's @use, @import, composes and url(), to every candidate a preprocessor may pick", () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "import './a.scss';\n",
      'src/a.scss': [
        '@use "sass:math";',
        '@use "./vars" as *;',
        '@import "theme";',
        '.x { background: url(./img/x.png); }',
        '.y { background: url("data:image/png;base64,AAAA"); }',
        ".z { background: url('/public/z.png'); }",
      ].join('\n'),
      'src/_vars.scss': '$a: 1;\n',
      'src/theme.css': '@import url("./base.css") screen;\n.t { composes: u from "./u.module.css"; }\n',
      'src/base.css': '',
      'src/u.module.css': '.u {}\n',
      'src/img/x.png': 'png',
      'test/a.test.ts': "import '../src/a';\n",
    });
    const map = build(repo);
    expect(map.uncertain).toEqual({});
    expect(edgesFrom(map, 'f:src/a.scss')).toMatchObject({
      'f:src/_vars.scss': STATIC,
      'f:src/theme.css': STATIC,
      'f:src/img/x.png': STATIC,
      // A candidate that is not there is a ⊥ node: if it appears, Sass picks it.
      'f:src/vars.scss': STATIC,
      'f:src/vars/_index.scss': STATIC,
    });
    expect(map.nodes['f:src/vars.scss']).toBeNull();
    expect(edgesFrom(map, 'f:src/theme.css')).toMatchObject({ 'f:src/base.css': STATIC, 'f:src/u.module.css': STATIC });
    expect(map.nodes['f:src/u.module.css']).toMatch(/^[0-9a-f]{40}$/);
  });

  it('makes a stylesheet uncertain where it cannot read what it loads', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "import './a.scss';\n",
      'src/a.scss': ['@import $x;', '@use "./missing";', '.z { background: url(#{$b}.png); }', '@import url(https://fonts.example/css);', '@import "/root.css";', '/* open'].join('\n'),
    });
    const map = build(repo);
    expect(map.uncertain['u:src/a.scss']).toEqual([
      'line 6: stylesheet unterminated-comment',
      'line 1: a stylesheet @import with a non-literal specifier',
      'line 2: ./missing is unresolved (not found)',
      'line 3: a stylesheet url() with a non-literal specifier',
      'line 4: https://fonts.example/css is unresolved (not a repository path)',
      'line 5: /root.css is unresolved (root-relative)',
    ]);
  });

  it('resolves a bare stylesheet import through the lockfile when no relative candidate is there', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: { '': { name: 'app' }, 'node_modules/normalize.css': { version: '8.0.1', integrity: 'sha512-N' } },
    });
    const repo = fakeRepo({
      'package-lock.json': lock,
      'src/a.ts': "import './a.css';\n",
      'src/a.css': '@import "normalize.css";\n@import "~normalize.css/opinionated.css";\n',
    });
    const map = build(repo);
    expect(map.uncertain).toEqual({});
    expect(edgesFrom(map, 'f:src/a.css')['p:npm:node_modules/normalize.css']).toBe(STATIC);
    expect(edgesFrom(map, 'f:src/a.css')['f:src/normalize.css']).toBe(STATIC);
  });

  it('refuses to build without the bytes of a stylesheet that an import loads', () => {
    const repo = fakeRepo({ 'src/a.ts': "import './a.css';\n", 'src/a.css': '' });
    expect(() => build({ ...repo, sources: new Map([...repo.sources].filter(([path]) => path !== 'src/a.css')) })).toThrow(/src\/a\.css/);
  });
});

describe('runner aliases that trommel.config.json declares (DECISIONS 49)', () => {
  const reaches = (map: TrommelMap, from: string, to: string): boolean => {
    const seen = new Set([from]);
    const queue = [from];
    for (const node of queue) {
      for (const next of Object.keys(map.edges[node] ?? {})) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return seen.has(to);
  };
  // vuejs/core's finding 1: `vue` is a workspace package whose `main` is not its source, and Vitest's
  // alias sends it to `packages/vue/src/index.ts`. No tsconfig `paths` says so.
  const VUE: Record<string, string> = {
    'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
    'packages/vue/package.json': '{"name":"vue","main":"index.js"}',
    // A lockfile, since a workspace import without one is uncertain (DECISIONS 46).
    'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'root', workspaces: ['packages/*'] }, 'packages/vue': { name: 'vue' }, 'node_modules/vue': { resolved: 'packages/vue', link: true } } }),
    'packages/vue/index.js': "module.exports = require('./dist/vue.cjs.js');\n",
    'packages/vue/src/index.ts': 'export const h = 1;\n',
    'packages/vue/server-renderer/index.js': '',
    'packages/server-renderer/src/index.ts': 'export const r = 1;\n',
    'debug/main.ts': "import { h } from 'vue';\n",
    'debug/proxy.ts': "export * from 'vue/server-renderer';\n",
  };
  const VUE_ALIASES = [
    { find: 'vue', replacement: './packages/vue/src/index.ts' },
    { find: 'vue/server-renderer', replacement: './packages/server-renderer/src/index.ts' },
  ];

  it('without aliases, the workspace name lands on another file than the alias (the gap)', () => {
    const map = build(fakeRepo(VUE));
    expect(reaches(map, 'f:debug/main.ts', 'f:packages/vue/index.js')).toBe(true);
    expect(reaches(map, 'f:debug/main.ts', 'f:packages/vue/src/index.ts')).toBe(false);
  });

  it("adds the alias's file on top of the static resolution", () => {
    const map = build(fakeRepo(VUE), { aliases: VUE_ALIASES });
    expect(reaches(map, 'f:debug/main.ts', 'f:packages/vue/src/index.ts')).toBe(true);
    expect(reaches(map, 'f:debug/main.ts', 'f:packages/vue/index.js')).toBe(true);
    expect(map.uncertain['u:debug/main.ts']).toBeUndefined();
  });

  it('applies every alias that matches, so a prefix that names no file makes the importer uncertain', () => {
    const map = build(fakeRepo(VUE), { aliases: VUE_ALIASES });
    expect(reaches(map, 'f:debug/proxy.ts', 'f:packages/server-renderer/src/index.ts')).toBe(true);
    expect(map.uncertain['u:debug/proxy.ts']).toEqual(['line 1: ../packages/vue/src/index.ts/server-renderer is unresolved (not found)']);
  });

  it('takes a bare replacement as a specifier, and a regex with its groups', () => {
    const map = build(
      fakeRepo({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'packages/lib/package.json': '{"name":"@acme/lib","main":"src/index.ts"}',
        'packages/lib/src/index.ts': 'export const l = 1;\n',
        'src/util/a.ts': 'export const a = 1;\n',
        'src/b.ts': "import 'lib';\nimport '@/util/a';\n",
      }),
      { aliases: [{ find: 'lib', replacement: '@acme/lib' }, { find: '^@/(.*)$', replacement: './src/$1', regex: true }] },
    );
    expect(reaches(map, 'f:src/b.ts', 'f:packages/lib/src/index.ts')).toBe(true);
    expect(reaches(map, 'f:src/b.ts', 'f:src/util/a.ts')).toBe(true);
  });

  it('makes a path that leaves the repository through a regex group uncertain', () => {
    const map = build(fakeRepo({ 'src/b.ts': "import '@/../../x';\n" }), { aliases: [{ find: '^@/(.*)$', replacement: './$1', regex: true }] });
    expect(map.uncertain['u:src/b.ts']).toContain('line 1: @/../../x, through the alias ^@/(.*)$, names no path in the repository');
  });

  it('rewrites an aliased glob pattern, and a glob that needs an alias no config declares is uncertain', () => {
    const files = {
      'src/plugins/a.ts': 'export const a = 1;\n',
      'src/plugins/b.ts': 'export const b = 1;\n',
      'app/main.ts': "const all = import.meta.glob(['@/plugins/*.ts', '!@/plugins/b.ts']);\n",
    };
    const aliased = build(fakeRepo(files), { aliases: [{ find: '@', replacement: './src' }] });
    expect(reaches(aliased, 'f:app/main.ts', 'f:src/plugins/a.ts')).toBe(true);
    expect(reaches(aliased, 'f:app/main.ts', 'f:src/plugins/b.ts')).toBe(false);
    expect(aliased.uncertain['u:app/main.ts']).toBeUndefined();
    const bare = build(fakeRepo(files));
    expect(bare.uncertain['u:app/main.ts']).toEqual(['line 1: the glob pattern @/plugins/*.ts needs an alias that trommel.config.json does not declare']);
  });

  it('leaves a URL, a relative import and an unmatched name alone', () => {
    const map = build(fakeRepo({ 'src/a.ts': "import './vue';\nimport 'vuex';\nconst u = new URL('vue', import.meta.url);\n", 'src/vue.ts': '' }), { aliases: VUE_ALIASES });
    expect(Object.keys(map.nodes).filter((key) => key.includes('packages/'))).toEqual([]);
    expect(JSON.stringify(map.uncertain)).not.toContain('packages/');
  });
});

// DECISIONS 47 with entries 44, 48 and 49: an import that the engine adds or follows below a nested
// project, which is no record of the file's own, loads from that project's install as well.
describe('nested project lockfiles and the imports the engine adds', () => {
  const ROOT_LOCK = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': { name: 'app' },
      'node_modules/react': { version: '19.0.0', integrity: 'sha512-R' },
      'node_modules/bootstrap': { version: '5.3.0', integrity: 'sha512-B' },
    },
  });
  const FILES: Record<string, string> = {
    'package.json': '{"name":"app"}',
    'package-lock.json': ROOT_LOCK,
    'docs/package.json': '{"private":true}',
    'docs/yarn.lock': '# yarn lockfile v1\n',
    'docs/src/view.jsx': 'export const v = <div />;\n',
    'docs/src/main.js': "import './theme.scss';\nimport { v } from './view.jsx';\n",
    'docs/src/theme.scss': "@import 'bootstrap/scss/functions';\n",
    'src/app.jsx': 'export const a = <div />;\n',
    'test/docs.test.js': "import '../docs/src/main.js';\n",
  };
  const map = build(fakeRepo(FILES));

  it("makes a file uncertain when the JSX runtime's import below a nested project takes the root lockfile's copy", () => {
    expect(map.uncertain['u:docs/src/view.jsx']).toEqual(['p:npm:node_modules/react: docs has its own lockfile']);
    expect(edgesFrom(map, 'f:docs/src/view.jsx')['f:docs/yarn.lock']).toBe(STATIC);
  });

  it("makes a loaded stylesheet uncertain when its bare @import below a nested project takes the root lockfile's copy", () => {
    expect(map.uncertain['u:docs/src/theme.scss']).toEqual(['p:npm:node_modules/bootstrap: docs has its own lockfile']);
    expect(edgesFrom(map, 'f:docs/src/theme.scss')['f:docs/yarn.lock']).toBe(STATIC);
  });

  it('leaves alone a file below it that loads nothing from node_modules, and a file outside it', () => {
    expect(map.uncertain['u:docs/src/main.js']).toBeUndefined();
    expect(map.uncertain['u:src/app.jsx']).toBeUndefined();
    expect(edgesFrom(map, 'f:src/app.jsx')['p:npm:node_modules/react']).toBe(STATIC);
  });

  it("makes a runner alias's package below a nested project uncertain too", () => {
    const aliased = build(fakeRepo({ ...FILES, 'docs/src/alias.js': "import 'ui';\n" }), { aliases: [{ find: 'ui', replacement: 'react' }] });
    expect(aliased.uncertain['u:docs/src/alias.js']).toContain('line 1: ui: docs has its own lockfile');
  });
});
