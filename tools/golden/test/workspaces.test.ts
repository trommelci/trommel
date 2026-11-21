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
