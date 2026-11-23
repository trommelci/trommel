import { describe, expect, it } from 'vitest';
import { MemoryVfs } from '@trommel/core';
import { GlobError } from '../src/oracle/glob.ts';
import { WorkspaceError, workspaceMembers } from '../src/oracle/workspaces.ts';

const members = (files: Record<string, string>) => [...workspaceMembers(new MemoryVfs(files))];
const named = (name?: string): string => JSON.stringify(name === undefined ? { version: '1.0.0' } : { name });

describe('workspaceMembers', () => {
  it('reads a workspaces array from the root package.json', () => {
    expect(members({ 'package.json': '{"workspaces":["packages/*"]}', 'packages/a/package.json': named('@x/a') })).toEqual([
      ['@x/a', 'packages/a'],
    ]);
  });

  it('reads workspaces.packages', () => {
    expect(
      members({
        'package.json': '{"workspaces":{"packages":["libs/**"]}}',
        'libs/a/package.json': named('@x/a'),
        'libs/b/c/package.json': named('@x/c'),
      }),
    ).toEqual([
      ['@x/a', 'libs/a'],
      ['@x/c', 'libs/b/c'],
    ]);
  });

  it('leaves out what a pnpm-workspace.yaml pattern excludes', () => {
    expect(
      members({
        'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n  - '!packages/skip'\n",
        'packages/a/package.json': named('a'),
        'packages/skip/package.json': named('skip'),
      }),
    ).toEqual([['a', 'packages/a']]);
  });

  it('reads quoted and unquoted pnpm items around comments, up to the next top-level key', () => {
    const yaml = [
      '# the workspace',
      'packages:',
      '  # libraries',
      '  - "libs/*"  # double-quoted',
      '  - apps/*',
      "  - 'tools/*'",
      'catalog:',
      "  - 'not/*'",
    ].join('\n');
    expect(
      members({
        'pnpm-workspace.yaml': yaml,
        'libs/l/package.json': named('l'),
        'apps/p/package.json': named('p'),
        'tools/t/package.json': named('t'),
        'not/n/package.json': named('n'),
      }),
    ).toEqual([
      ['l', 'libs/l'],
      ['p', 'apps/p'],
      ['t', 'tools/t'],
    ]);
  });

  it("reads '.' as the root package", () => {
    expect(
      members({
        'package.json': named('hono'),
        'pnpm-workspace.yaml': "packages:\n  - '.'\n  - 'adapters/*'\n",
        'adapters/node/package.json': named('@hono/node'),
      }),
    ).toEqual([
      ['@hono/node', 'adapters/node'],
      ['hono', ''],
    ]);
  });

  it('leaves out a matched directory with no package.json, and a package with no name', () => {
    expect(
      members({
        'package.json': '{"workspaces":["packages/*"]}',
        'packages/a/package.json': named('a'),
        'packages/empty/index.ts': '',
        'packages/anonymous/package.json': named(),
      }),
    ).toEqual([['a', 'packages/a']]);
  });

  it('reads a flow-style pnpm list, on one line or over several', () => {
    const tree = { 'libs/l/package.json': named('l'), 'apps/p/package.json': named('p'), 'tools/t/package.json': named('t'), 'not/n/package.json': named('n') };
    const both = [
      ['l', 'libs/l'],
      ['p', 'apps/p'],
    ];
    // A comma or an escaped quote inside quotes does not end an item.
    expect(members({ ...tree, 'pnpm-workspace.yaml': "packages: ['{libs,apps}/*', \"odd\\\"name\"]  # two\ncatalog:\n  - 'not/*'\n" })).toEqual(both);
    expect(members({ ...tree, 'pnpm-workspace.yaml': "packages: [\n  'libs/*', # libraries\n  apps/*,\n  tools/*\n]\n" })).toEqual([...both, ['t', 'tools/t']]);
    expect(members({ ...tree, 'pnpm-workspace.yaml': "packages:\n  # on the next line\n  ['libs/*', apps/*]\ncatalog:\n  - 'not/*'\n" })).toEqual(both);
  });

  it('matches letter case exactly', () => {
    expect(
      members({
        'package.json': '{"workspaces":["packages/*-plugin"]}',
        'packages/foo-plugin/package.json': named('foo'),
        'packages/Foo-PLUGIN/package.json': named('Foo'),
      }),
    ).toEqual([['foo', 'packages/foo-plugin']]);
  });

  it('skips node_modules in every list, and bower_components in the pnpm one', () => {
    expect(
      members({
        'package.json': '{"workspaces":["packages/**","tests/types"]}',
        'packages/a/package.json': named('a'),
        'packages/a/node_modules/x/package.json': named('x'),
        'packages/a/test/t/package.json': named('t'),
        'tests/types/package.json': named('types'),
      }),
    ).toEqual([
      ['a', 'packages/a'],
      ['t', 'packages/a/test/t'],
      ['types', 'tests/types'],
    ]);
    expect(
      members({
        'pnpm-workspace.yaml': "packages:\n  - 'packages/**'\n",
        'packages/a/package.json': named('a'),
        'packages/a/node_modules/x/package.json': named('x'),
        'packages/a/bower_components/y/package.json': named('y'),
        'packages/a/test/fixtures/b/package.json': named('b'),
        'packages/a/tests/c/package.json': named('c'),
      }),
    ).toEqual([
      ['a', 'packages/a'],
      ['b', 'packages/a/test/fixtures/b'],
      ['c', 'packages/a/tests/c'],
    ]);
  });

  it('skips node_modules, and bower_components for pnpm, below a dot directory too', () => {
    const tree = {
      '.github/actions/x/package.json': named('x'),
      '.github/actions/x/node_modules/dep/package.json': named('dep'),
      '.github/actions/x/bower_components/old/package.json': named('old'),
    };
    expect(members({ ...tree, 'package.json': '{"workspaces":[".github/**"]}' })).toEqual([
      ['old', '.github/actions/x/bower_components/old'],
      ['x', '.github/actions/x'],
    ]);
    expect(members({ ...tree, 'pnpm-workspace.yaml': "packages:\n  - '.github/**'\n" })).toEqual([['x', '.github/actions/x']]);
  });

  it('keeps pnpm members below test directories, as in a vitest-shaped list', () => {
    expect(
      members({
        'pnpm-workspace.yaml': 'packages:\n  - packages/*\n  - test/*\n  - test/e2e/dts/*\n',
        'packages/vitest/package.json': named('vitest'),
        'test/core/package.json': named('@vitest/test-core'),
        'test/e2e/dts/a/package.json': named('dts-a'),
      }),
    ).toEqual([
      ['@vitest/test-core', 'test/core'],
      ['dts-a', 'test/e2e/dts/a'],
      ['vitest', 'packages/vitest'],
    ]);
  });

  it('takes the root of a pnpm workspace when its package.json has a name', () => {
    expect(
      members({ 'package.json': named('root'), 'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n", 'packages/a/package.json': named('a') }),
    ).toEqual([
      ['a', 'packages/a'],
      ['root', ''],
    ]);
    expect(members({ 'package.json': named(), 'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n", 'packages/a/package.json': named('a') })).toEqual([
      ['a', 'packages/a'],
    ]);
    expect(members({ 'package.json': '{"name":"root","workspaces":["packages/*"]}', 'packages/a/package.json': named('a') })).toEqual([
      ['a', 'packages/a'],
    ]);
  });

  it('takes the root of a package.json workspace when a workspace depends on its name with the workspace: protocol', () => {
    // Yarn Berry's root is a workspace, linked for `"<root>": "workspace:^"` (es-toolkit's benchmarks
    // and type tests). A version range installs a copy instead (prettier's "prettier": "3.10.1").
    const tree = (field: string, range: string): Record<string, string> => ({
      'package.json': '{"name":"root","workspaces":["packages/*"]}',
      'packages/a/package.json': JSON.stringify({ name: 'a', [field]: { root: range } }),
    });
    const withRoot = [
      ['a', 'packages/a'],
      ['root', ''],
    ];
    expect(members(tree('dependencies', 'workspace:^'))).toEqual(withRoot);
    expect(members(tree('devDependencies', 'workspace:*'))).toEqual(withRoot);
    expect(members(tree('optionalDependencies', 'workspace:.'))).toEqual(withRoot);
    expect(members(tree('peerDependencies', 'workspace:~'))).toEqual(withRoot);
    expect(members(tree('dependencies', '1.0.0'))).toEqual([['a', 'packages/a']]);
    expect(members(tree('scripts', 'workspace:^'))).toEqual([['a', 'packages/a']]);
    expect(members({ 'package.json': '{"name":"root","devDependencies":{"root":"workspace:."}}' })).toEqual([['root', '']]);
    expect(members({ 'package.json': '{"name":"prettier","devDependencies":{"prettier":"3.10.1"}}' })).toEqual([]);
  });

  it("keeps pnpm's root once when members name it with workspace: (hono's shape)", () => {
    expect(
      members({
        'package.json': named('hono'),
        'pnpm-workspace.yaml': "packages:\n  - '.'\n  - 'adapters/*'\n",
        'adapters/node/package.json': JSON.stringify({ name: '@hono/node', devDependencies: { hono: 'workspace:*' } }),
      }),
    ).toEqual([
      ['@hono/node', 'adapters/node'],
      ['hono', ''],
    ]);
  });

  it('counts a workspace: dependency on the root only in the root and member package.json files', () => {
    expect(
      members({
        'package.json': '{"name":"root","workspaces":["packages/*"]}',
        'packages/a/package.json': named('a'),
        'packages/a/node_modules/x/package.json': JSON.stringify({ name: 'x', dependencies: { root: 'workspace:^' } }),
        'fixtures/f/package.json': JSON.stringify({ name: 'f', dependencies: { root: 'workspace:^' } }),
      }),
    ).toEqual([['a', 'packages/a']]);
  });

  it('reads both files, and sorts by name', () => {
    expect(
      members({
        'package.json': '{"workspaces":["a/*"]}',
        'pnpm-workspace.yaml': 'packages:\n- b/*\n',
        'a/z/package.json': named('z'),
        'b/y/package.json': named('y'),
      }),
    ).toEqual([
      ['y', 'b/y'],
      ['z', 'a/z'],
    ]);
  });

  it('refuses two members with one name, naming the name and each directory', () => {
    const tree = new MemoryVfs({
      'pnpm-workspace.yaml': "packages:\n  - 'packages/**'\n",
      'packages/a/package.json': named('a'),
      'packages/a/test/fixtures/b/package.json': named('b'),
      'packages/b/package.json': named('b'),
    });
    expect(() => workspaceMembers(tree)).toThrow(WorkspaceError);
    expect(() => workspaceMembers(tree)).toThrow('"b" in packages/a/test/fixtures/b, packages/b');
  });

  it("throws on a list item's leading !(, an extglob", () => {
    const tree = new MemoryVfs({ 'package.json': '{"workspaces":["packages/*","!(a)"]}', 'packages/a/package.json': named('a') });
    expect(() => workspaceMembers(tree)).toThrow(GlobError);
    expect(() => workspaceMembers(tree)).toThrow('"!(a)"');
  });
});
