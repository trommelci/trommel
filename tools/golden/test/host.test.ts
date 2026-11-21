import { describe, expect, it } from 'vitest';
import { MemoryVfs } from '@trommel/core';
import { nearestTsconfig, parseTsconfig, ROOT, TreeHost } from '../src/oracle/host.ts';

const tree = new MemoryVfs({
  'package.json': '{"workspaces":["packages/*"]}',
  'packages/a/package.json': '{"name":"@x/a"}',
  'packages/a/src/index.ts': 'export {};',
  'src/a.ts': '',
  'fixtures/node_modules/f/index.js': '',
});
const host = new TreeHost(tree, new Map([['@x/a', 'packages/a']]));

describe('TreeHost', () => {
  it('links each workspace member at node_modules/<name>', () => {
    expect(host.directoryExists(`${ROOT}/node_modules`)).toBe(true);
    expect(host.directoryExists(`${ROOT}/node_modules/@x`)).toBe(true);
    expect(host.directoryExists(`${ROOT}/node_modules/@x/a`)).toBe(true);
    expect(host.realpath(`${ROOT}/node_modules/@x/a`)).toBe(`${ROOT}/packages/a`);
    expect(host.realpath(`${ROOT}/node_modules/@x/a/src/index.ts`)).toBe(`${ROOT}/packages/a/src/index.ts`);
    expect(host.fileExists(`${ROOT}/node_modules/@x/a/src/index.ts`)).toBe(true);
    expect(host.readFile(`${ROOT}/node_modules/@x/a/package.json`)).toBe('{"name":"@x/a"}');
    expect(host.directoryExists(`${ROOT}/node_modules/@x/b`)).toBe(false);
    expect(host.directoryExists(`${ROOT}/node_modules/lodash`)).toBe(false);
  });

  it('links a root member to the root', () => {
    const rooted = new TreeHost(new MemoryVfs({ 'package.json': '{"name":"hono"}', 'src/index.ts': '' }), new Map([['hono', '']]));
    expect(rooted.realpath(`${ROOT}/node_modules/hono`)).toBe(ROOT);
    expect(rooted.toRepoPath(`${ROOT}/node_modules/hono/src/index.ts`)).toBe('src/index.ts');
  });

  it('serves the tree at ROOT, and nothing outside it', () => {
    expect(host.getCurrentDirectory()).toBe(ROOT);
    expect(host.useCaseSensitiveFileNames).toBe(true);
    expect(host.fileExists(`${ROOT}/src/a.ts`)).toBe(true);
    expect(host.fileExists(`${ROOT}/src/A.ts`)).toBe(false);
    expect(host.fileExists(`${ROOT}/src`)).toBe(false);
    expect(host.directoryExists(`${ROOT}/src`)).toBe(true);
    expect(host.readFile(`${ROOT}/src/a.ts`)).toBe('');
    expect(host.readFile(`${ROOT}/missing.ts`)).toBeUndefined();
    expect(host.fileExists('/src/a.ts')).toBe(false);
    expect(host.directoryExists('/')).toBe(false);
    expect(host.readDirectory()).toEqual([]);
  });

  it('lists directories, the links included', () => {
    expect(host.getDirectories(ROOT)).toEqual(['fixtures', 'node_modules', 'packages', 'src']);
    expect(host.getDirectories(`${ROOT}/node_modules`)).toEqual(['@x']);
    expect(host.getDirectories(`${ROOT}/node_modules/@x`)).toEqual(['a']);
    expect(host.getDirectories(`${ROOT}/node_modules/@x/a`)).toEqual(['src']);
    expect(host.getDirectories(`${ROOT}/src/a.ts`)).toEqual([]);
  });

  it('maps real and linked files to repository paths, and nothing else', () => {
    expect(host.toRepoPath(`${ROOT}/src/a.ts`)).toBe('src/a.ts');
    expect(host.toRepoPath(`${ROOT}/node_modules/@x/a/src/index.ts`)).toBe('packages/a/src/index.ts');
    expect(host.toRepoPath('/elsewhere/src/a.ts')).toBeNull();
    expect(host.toRepoPath('/goldenx/src/a.ts')).toBeNull();
    expect(host.toRepoPath(`${ROOT}/node_modules/lodash/index.js`)).toBeNull();
    expect(host.toRepoPath(`${ROOT}/fixtures/node_modules/f/index.js`)).toBeNull();
  });

  it('never returns a path with a backslash', () => {
    const returned = [
      host.getCurrentDirectory(),
      host.realpath(`${ROOT}/node_modules/@x/a/src/index.ts`),
      host.toRepoPath(`${ROOT}/node_modules/@x/a/src/index.ts`),
      ...host.getDirectories(ROOT),
      ...host.getDirectories(`${ROOT}/node_modules/@x/a`),
      nearestTsconfig(new MemoryVfs({ 'a/tsconfig.json': '{}', 'a/b/c.ts': '' }), 'a/b/c.ts'),
      ...parseTsconfig(new TreeHost(new MemoryVfs({ 'a/tsconfig.json': '{"extends":"../b/base.json"}', 'b/base.json': '{}' }), new Map()), 'a/tsconfig.json').files,
    ];
    expect(returned).not.toContain(null);
    expect(returned.filter((path) => path?.includes('\\'))).toEqual([]);
  });
});

describe('nearestTsconfig', () => {
  it('walks up to the nearest tsconfig.json', () => {
    const configs = new MemoryVfs({ 'tsconfig.json': '{}', 'packages/a/tsconfig.json': '{}', 'packages/a/src/x.ts': '', 'packages/b/src/y.ts': '' });
    expect(nearestTsconfig(configs, 'packages/a/src/x.ts')).toBe('packages/a/tsconfig.json');
    expect(nearestTsconfig(configs, 'packages/b/src/y.ts')).toBe('tsconfig.json');
    expect(nearestTsconfig(new MemoryVfs({ 'a.ts': '' }), 'a.ts')).toBeNull();
  });
});

describe('parseTsconfig', () => {
  it('reads the extends chain; the base paths reach the options, and its baseUrl raises no error', () => {
    const configs = new MemoryVfs({
      'tsconfig.json': '{ "extends": "./base.json", "compilerOptions": { "strict": true } }',
      'base.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }',
    });
    const parsed = parseTsconfig(new TreeHost(configs, new Map()), 'tsconfig.json');
    expect(parsed.files).toEqual(['tsconfig.json', 'base.json']);
    expect(parsed.options).toMatchObject({ strict: true, baseUrl: ROOT, paths: { '@/*': ['src/*'] } });
  });

  it('skips an extends that cannot resolve, and keeps what did', () => {
    const configs = new MemoryVfs({
      'tsconfig.json': '{ "extends": ["@tsconfig/node20/tsconfig.json", "./missing.json", "./base.json"] }',
      'base.json': '{ "compilerOptions": { "paths": { "@/*": ["src/*"] } } }',
    });
    const parsed = parseTsconfig(new TreeHost(configs, new Map()), 'tsconfig.json');
    expect(parsed.files).toEqual(['tsconfig.json', 'base.json']);
    expect(parsed.options.paths).toEqual({ '@/*': ['src/*'] });
  });

  it('reads an extends through a workspace link as the member file', () => {
    const configs = new MemoryVfs({
      'packages/app/tsconfig.json': '{ "extends": "@x/tsconfig/base.json" }',
      'packages/tsconfig/package.json': '{ "name": "@x/tsconfig" }',
      'packages/tsconfig/base.json': '{ "compilerOptions": { "strict": true } }',
    });
    const linked = new TreeHost(configs, new Map([['@x/tsconfig', 'packages/tsconfig']]));
    const parsed = parseTsconfig(linked, 'packages/app/tsconfig.json');
    expect(parsed.files).toEqual(['packages/app/tsconfig.json', 'packages/tsconfig/base.json']);
    expect(parsed.options.strict).toBe(true);
  });
});
