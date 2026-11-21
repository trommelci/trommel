import { describe, expect, it } from 'vitest';
import { MemoryVfs } from '@trommel/core';
import { workspaceMembers } from '../src/oracle/workspaces.ts';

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

  it('skips node_modules in every list, and bower_components, test and tests in the pnpm one', () => {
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
    // Without the ignores, the fixture packages/a/test/fixtures/b would sort first and win the name b.
    expect(
      members({
        'pnpm-workspace.yaml': "packages:\n  - 'packages/**'\n",
        'packages/a/package.json': named('a'),
        'packages/a/node_modules/x/package.json': named('x'),
        'packages/a/bower_components/y/package.json': named('y'),
        'packages/a/test/fixtures/b/package.json': named('b'),
        'packages/a/tests/c/package.json': named('c'),
        'packages/b/package.json': named('b'),
      }),
    ).toEqual([
      ['a', 'packages/a'],
      ['b', 'packages/b'],
    ]);
  });

  it('reads both files, sorts by name, and keeps the first directory of a duplicate name', () => {
    expect(
      members({
        'package.json': '{"workspaces":["a/*"]}',
        'pnpm-workspace.yaml': 'packages:\n- b/*\n',
        'a/z/package.json': named('z'),
        // b/y-2/package.json sorts before b/y/package.json, but the directory b/y sorts first.
        'b/y-2/package.json': named('y'),
        'b/y/package.json': named('y'),
      }),
    ).toEqual([
      ['y', 'b/y'],
      ['z', 'a/z'],
    ]);
  });
});
