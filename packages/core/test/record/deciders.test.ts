import { describe, expect, it } from 'vitest';

import { loadDeciders, missDeciders, missingEntry, outsideEntries, packagesByName } from '../../src/record/deciders.ts';
import type { FakeFile } from '../git/fake-tree.ts';
import { fakeRepo } from '../graph/fake-repo.ts';

describe('loadDeciders', () => {
  it('gives the listing and the package.json of every folder from the file up to the root', () => {
    expect(loadDeciders('packages/m/lib/a.js')).toEqual([
      'd:',
      'd:packages',
      'd:packages/m',
      'd:packages/m/lib',
      'f:package.json',
      'f:packages/m/lib/package.json',
      'f:packages/m/package.json',
      'f:packages/package.json',
    ]);
  });

  it('gives the root alone for a file of the root', () => {
    expect(loadDeciders('a.json')).toEqual(['d:', 'f:package.json']);
  });
});

describe('missDeciders', () => {
  const { vfs } = fakeRepo({
    'package.json': '{"name":"repo"}\n',
    'packages/m/package.json': '{"name":"@s/m"}\n',
    'packages/m/lib/a.js': '',
    'packages/m/sub/package.json': '{"main":"../lib/gone.js"}\n',
    'packages/n/package.json': '{"name":"n"}\n',
  });

  it('gives every folder and package.json of a package of the repository that a name leads into', () => {
    expect(missDeciders('@s/m/plugin', null, vfs)).toEqual([
      'd:',
      'd:packages',
      'd:packages/m',
      'd:packages/m/lib',
      'd:packages/m/sub',
      'f:package.json',
      'f:packages/m/package.json',
      'f:packages/m/sub/package.json',
      'f:packages/package.json',
    ]);
    expect(missDeciders('n', null, vfs)).toContain('f:packages/n/package.json');
  });

  it('gives nothing for a name that no package of the repository has', () => {
    expect(missDeciders('bufferutil', null, vfs)).toEqual([]);
    expect(missDeciders('@s/other', null, vfs)).toEqual([]);
  });

  it('finds a package by the name the lockfile links it under', () => {
    const packages = packagesByName(vfs, new Map([['foo', ['packages/m']], ['whole', ['']], ['away', ['../m']]]));
    expect(missDeciders('foo/plugin', null, vfs, packages)).toEqual(missDeciders('@s/m/plugin', null, vfs));
    expect(missDeciders('whole', null, vfs, packages)).toContain('d:packages/n');
    expect(missDeciders('away', null, vfs, packages)).toEqual([]);
  });

  it('gives what a file or a folder at a path would change', () => {
    expect(missDeciders('/repo/conf/x', 'conf/x', vfs)).toEqual([
      'd:',
      'd:conf',
      'd:conf/x',
      'f:conf/package.json',
      'f:conf/x/package.json',
      'f:package.json',
    ]);
  });
});

describe('missingEntry', () => {
  const entry = (main: unknown): readonly string[] =>
    missingEntry(
      'packages/m/package.json',
      fakeRepo({ 'packages/m/package.json': `${JSON.stringify({ main })}\n`, 'packages/m/lib/other.js': '' }).vfs,
    );

  // Node falls back to index.js, and goes back to `main` once its file is there.
  it.each(['./lib/main.js', 'lib/main', '.\\lib\\main.js'])('gives what would fill an entry that names no file: %s', (main) => {
    expect(entry(main)).toEqual(expect.arrayContaining(['d:packages/m/lib', 'd:packages/m', 'd:']));
  });

  it('gives nothing for an entry that is there, leaves the repository, or is no path', () => {
    expect(entry('./lib/other.js')).toEqual([]);
    expect(entry('../../../x.js')).toEqual([]);
    expect(entry(undefined)).toEqual([]);
    expect(missingEntry('gone/package.json', fakeRepo({ a: '' }).vfs)).toEqual([]);
  });
});

describe('outsideEntries', () => {
  const entries = (files: Readonly<Record<string, string | FakeFile>>): readonly string[] =>
    outsideEntries(fakeRepo({ 'package.json': '{"name":"repo"}\n', ...files }).vfs);
  const pkg = (fields: object): string => `${JSON.stringify(fields)}\n`;
  const link = (target: string): FakeFile => ({ mode: '120000', content: target });

  it('gives each package.json whose entry leaves its folder', () => {
    expect(
      entries({
        'packages/a/package.json': pkg({ name: 'a', main: './a.js' }),
        'packages/a/a.js': '',
        'packages/b/package.json': pkg({ name: 'b', main: '../a/a.js' }),
        'packages/c/package.json': pkg({ name: 'c' }),
      }),
    ).toEqual(['f:packages/b/package.json']);
  });

  it.each(['main', 'module', 'browser', 'jsnext:main', 'jsnext'])('reads the entry field %s', (field) => {
    expect(entries({ 'b/package.json': pkg({ [field]: 'lib/../../a/a.js' }) })).toEqual(['f:b/package.json']);
  });

  it('reads the paths a browser map names', () => {
    expect(entries({ 'b/package.json': pkg({ browser: { './x.js': '../a/a.js', fs: false } }) })).toEqual(['f:b/package.json']);
    expect(entries({ 'b/package.json': pkg({ browser: { './x.js': './y.js' } }) })).toEqual([]);
  });

  // `require('m/server')` finds the folder `server` of a linked `m`, which no lockfile names.
  it('gives the package.json of a folder that only points at another folder of its package', () => {
    expect(
      entries({
        'packages/m/package.json': pkg({ name: 'm', main: './index.js' }),
        'packages/m/server/package.json': pkg({ main: '../src/server.js' }),
        'packages/m/src/server.js': '',
      }),
    ).toEqual(['f:packages/m/server/package.json']);
  });

  it('reads a package.json that is no JSON, or no object, as one without an entry', () => {
    expect(entries({ 'a/package.json': '{', 'b/package.json': '["../a"]\n', 'c/package.json': 'null\n' })).toEqual([]);
  });

  it('gives a symlink to code, and what decides that it is taken', () => {
    expect(entries({ 'm/package.json': pkg({ main: './lib' }), 'm/lib': link('../shared'), 'shared/index.js': '' })).toEqual([
      'd:',
      'd:m',
      'f:m/lib',
      'f:m/package.json',
      'f:package.json',
    ]);
    expect(entries({ 'm/a.js': link('../shared/a.js'), 'shared/a.js': '' })).toContain('f:m/a.js');
    // The target lies behind another link, so what it is cannot be told.
    expect(entries({ 'm/x': link('../n/y'), 'n': link('shared'), 'shared/y': '' })).toContain('f:m/x');
  });

  it('leaves out a symlink that names no code of the repository', () => {
    expect(entries({ LICENSE: 'text', 'm/LICENSE': link('../LICENSE'), 'm/README.md': link('../LICENSE'), 'm/out': link('../../elsewhere'), 'm/abs': link('/usr/lib') })).toEqual([]);
  });
});
