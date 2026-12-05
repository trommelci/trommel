import { describe, expect, it } from 'vitest';
import { MemoryVfs } from '@trommel/core';
import type { ImportKind } from '@trommel/core';
import { GlobError } from '../src/oracle/glob.ts';
import { TreeHost } from '../src/oracle/host.ts';
import { Resolutions } from '../src/oracle/resolve.ts';
import type { Landing } from '../src/oracle/resolve.ts';
import type { Site } from '../src/oracle/sites.ts';
import { workspaceMembers } from '../src/oracle/workspaces.ts';

const make = (files: Record<string, string>): Resolutions => {
  const tree = new MemoryVfs(files);
  return new Resolutions(new TreeHost(tree, workspaceMembers(tree)), tree);
};
const site = (kind: ImportKind, specifier: string | null, patterns?: readonly string[] | null): Site =>
  patterns === undefined ? { kind, specifier, line: 1 } : { kind, specifier, line: 1, patterns };
/** The files landed on, once each. */
const files = (landings: readonly Landing[]): string[] => [...new Set(landings.map((landing) => landing.file))].sort();
/** The runs that landed, as the mode and whether tsconfig paths applied. */
const runs = (landings: readonly Landing[]): string[] => landings.map((landing) => `${landing.mode}${landing.paths ? '' : ' without paths'}`);
const SIX = ['bundler', 'bundler without paths', 'node16', 'node16 without paths', 'node10', 'node10 without paths'];
const WITH_PATHS = ['bundler', 'node16', 'node10'];

describe('Resolutions.land', () => {
  it('lands ./b on src/b.ts in all six runs', () => {
    const landings = make({ 'src/a.ts': '', 'src/b.ts': '' }).land('src/a.ts', site('static', './b'));
    expect(files(landings)).toEqual(['src/b.ts']);
    expect(runs(landings)).toEqual(SIX);
  });

  it('lands ./x.js on src/x.ts when only the source exists', () => {
    const landings = make({ 'src/a.ts': '', 'src/x.ts': '' }).land('src/a.ts', site('static', './x.js'));
    expect(files(landings)).toEqual(['src/x.ts']);
    expect(runs(landings)).toEqual(SIX);
  });

  it('lands ./h on h.js, never on h.d.ts', () => {
    const landings = make({ 'src/a.ts': '', 'src/h.d.ts': '', 'src/h.js': '' }).land('src/a.ts', site('static', './h'));
    expect(files(landings)).toEqual(['src/h.js']);
    expect(runs(landings)).toEqual(SIX);
  });

  it('lands a tsconfig paths alias only in the runs with paths', () => {
    const r = make({ 'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["src/*"] } } }', 'src/a.ts': '', 'src/c.ts': '' });
    const landings = r.land('src/a.ts', site('static', '@/c'));
    expect(files(landings)).toEqual(['src/c.ts']);
    expect(runs(landings)).toEqual(WITH_PATHS);
  });

  it('lands through baseUrl only in the runs with paths', () => {
    const r = make({ 'tsconfig.json': '{ "compilerOptions": { "baseUrl": "." } }', 'src/a.ts': '', 'lib/q.ts': '' });
    const landings = r.land('src/a.ts', site('static', 'lib/q'));
    expect(files(landings)).toEqual(['lib/q.ts']);
    expect(runs(landings)).toEqual(WITH_PATHS);
  });

  it("lands a workspace package's exports in its sources, and nowhere when they point at an absent dist/", () => {
    const r = make({
      'package.json': '{ "workspaces": ["packages/*"] }',
      'packages/a/package.json': '{ "name": "@x/a", "exports": "./src/index.ts" }',
      'packages/a/src/index.ts': '',
      'packages/d/package.json': '{ "name": "@x/d", "exports": "./dist/index.js" }',
      'packages/d/src/index.ts': '',
      'src/a.ts': '',
    });
    const landings = r.land('src/a.ts', site('static', '@x/a'));
    expect(files(landings)).toEqual(['packages/a/src/index.ts']);
    expect(runs(landings)).toEqual(['bundler', 'bundler without paths', 'node16', 'node16 without paths']);
    expect(r.land('src/a.ts', site('static', '@x/d'))).toEqual([]);
  });

  it('lands the root workspace that a member names with workspace:, through its exports, and nothing for a version range', () => {
    const tree = (range: string): Record<string, string> => ({
      'package.json': '{ "name": "root", "workspaces": ["bench"], "exports": { ".": "./src/index.ts", "./array/*": "./src/array/*.ts" } }',
      'src/index.ts': '',
      'src/array/chunk.ts': '',
      'bench/package.json': JSON.stringify({ name: 'bench', dependencies: { root: range } }),
      'bench/a.ts': '',
    });
    const linked = make(tree('workspace:^'));
    expect(files(linked.land('bench/a.ts', site('static', 'root')))).toEqual(['src/index.ts']);
    expect(files(linked.land('bench/a.ts', site('static', 'root/array/chunk')))).toEqual(['src/array/chunk.ts']);
    expect(make(tree('1.0.0')).land('bench/a.ts', site('static', 'root'))).toEqual([]);
  });

  it('lands an extensionless ./e from a "type": "module" package in bundler but not in node16', () => {
    const r = make({ 'packages/m/package.json': '{ "name": "m", "type": "module" }', 'packages/m/src/i.ts': '', 'packages/m/src/e.ts': '' });
    const landings = r.land('packages/m/src/i.ts', site('static', './e'));
    expect(files(landings)).toEqual(['packages/m/src/e.ts']);
    expect(runs(landings)).toEqual(['bundler', 'bundler without paths', 'node10', 'node10 without paths']);
  });

  it('resolves node16 as CommonJS for require forms, as ESM for import() and import.meta.resolve, and by the file otherwise', () => {
    const r = make({
      'packages/m/package.json': '{ "type": "module" }',
      'packages/m/src/i.ts': '',
      'packages/m/src/e.ts': '',
      'src/a.ts': '',
      'src/b.ts': '',
    });
    const node16 = (importer: string, kind: ImportKind, specifier: string): boolean => runs(r.land(importer, site(kind, specifier))).includes('node16');
    for (const kind of ['require', 'require-resolve', 'import-equals'] as const) {
      expect(node16('packages/m/src/i.ts', kind, './e'), kind).toBe(true);
    }
    for (const kind of ['dynamic', 'meta-resolve'] as const) {
      expect(node16('src/a.ts', kind, './b'), kind).toBe(false);
    }
    for (const kind of ['static', 'side-effect', 'reexport', 'mock', 'actual'] as const) {
      expect(node16('src/a.ts', kind, './b'), kind).toBe(true);
      expect(node16('packages/m/src/i.ts', kind, './e'), kind).toBe(false);
    }
  });

  it('resolves every kind with a literal specifier, and lands nothing for a non-literal one', () => {
    const r = make({ 'src/a.ts': '', 'src/b.ts': '' });
    const kinds = ['static', 'side-effect', 'reexport', 'import-equals', 'require', 'require-resolve', 'dynamic', 'meta-resolve', 'mock', 'actual'] as const;
    for (const kind of kinds) {
      expect(files(r.land('src/a.ts', site(kind, './b.ts'))), kind).toEqual(['src/b.ts']);
      expect(r.land('src/a.ts', site(kind, null)), kind).toEqual([]);
    }
    expect(r.land('src/a.ts', site('url', null))).toEqual([]);
  });

  it('lands a committed node_modules package like any repository file', () => {
    const landings = make({ 'tests/fx/a.js': '', 'tests/fx/node_modules/bar/index.js': '' }).land('tests/fx/a.js', site('require', 'bar'));
    expect(files(landings)).toEqual(['tests/fx/node_modules/bar/index.js']);
    expect(runs(landings)).toEqual(SIX);
  });

  it('lands a bare import on a workspace member below a test directory, which pnpm links', () => {
    const r = make({
      'pnpm-workspace.yaml': "packages:\n  - 'packages/**'\n",
      'packages/a/package.json': '{ "name": "a" }',
      'packages/a/test/fixtures/c/package.json': '{ "name": "c" }',
      'packages/a/test/fixtures/c/index.js': '',
      'src/x.js': '',
    });
    const landings = r.land('src/x.js', site('require', 'c'));
    expect(files(landings)).toEqual(['packages/a/test/fixtures/c/index.js']);
    expect(runs(landings)).toEqual(SIX);
  });

  it('drops a .d.ts, even one that tsconfig paths names', () => {
    const r = make({ 'tsconfig.json': '{ "compilerOptions": { "paths": { "t": ["./types/t.d.ts"] } } }', 'types/t.d.ts': '', 'src/a.ts': '' });
    expect(r.land('src/a.ts', site('static', 't'))).toEqual([]);
  });

  it('lands fs and node:fs nowhere', () => {
    const r = make({ 'src/a.ts': '' });
    expect(r.land('src/a.ts', site('static', 'fs'))).toEqual([]);
    expect(r.land('src/a.ts', site('static', 'node:fs'))).toEqual([]);
  });

  it('lands a URL directory on every file below it', () => {
    const r = make({ 'src/a.ts': '', 'src/data/x.json': '', 'src/data/sub/y.txt': '', 'src/other.txt': '' });
    expect(r.land('src/a.ts', site('url', './data/'))).toEqual([
      { mode: 'url', paths: false, file: 'src/data/sub/y.txt' },
      { mode: 'url', paths: false, file: 'src/data/x.json' },
    ]);
    expect(files(r.land('src/a.ts', site('url', './data')))).toEqual(['src/data/sub/y.txt', 'src/data/x.json']);
    expect(files(r.land('src/a.ts', site('url', '..')))).toEqual(['src/a.ts', 'src/data/sub/y.txt', 'src/data/x.json', 'src/other.txt']);
  });

  it('lands a URL file on itself, and anything else nowhere', () => {
    const r = make({ 'src/a.ts': '', 'src/data/x.json': '', 'src/a b.json': '' });
    expect(r.land('src/a.ts', site('url', './data/x.json'))).toEqual([{ mode: 'url', paths: false, file: 'src/data/x.json' }]);
    expect(files(r.land('src/a.ts', site('url', './a%20b.json?raw')))).toEqual(['src/a b.json']);
    expect(r.land('src/a.ts', site('url', './missing.json'))).toEqual([]);
    expect(r.land('src/a.ts', site('url', './missing/'))).toEqual([]);
    expect(r.land('src/a.ts', site('url', './data/x.json/'))).toEqual([]);
    expect(r.land('src/a.ts', site('url', '../../outside.json'))).toEqual([]);
    expect(r.land('src/a.ts', site('url', 'https://example.com/x.json'))).toEqual([]);
  });

  it('lands an import.meta.glob on each match', () => {
    const r = make({
      'src/a.ts': '',
      'src/g/a.ts': '',
      'src/g/b.ts': '',
      'src/g/skip.ts': '',
      'src/g/sub/c.ts': '',
      'src/g/x.js': '',
      'src/x/no.ts': '',
      'x/top.ts': '',
    });
    expect(r.land('src/a.ts', site('glob', null, ['./g/*.ts']))).toEqual([
      { mode: 'glob', paths: false, file: 'src/g/a.ts' },
      { mode: 'glob', paths: false, file: 'src/g/b.ts' },
      { mode: 'glob', paths: false, file: 'src/g/skip.ts' },
    ]);
    expect(files(r.land('src/a.ts', site('glob', null, ['./g/*.ts', '!./g/skip.ts'])))).toEqual(['src/g/a.ts', 'src/g/b.ts']);
    expect(files(r.land('src/a.ts', site('glob', null, ['/x/*.ts'])))).toEqual(['x/top.ts']);
    expect(files(r.land('src/a.ts', site('glob', null, ['../x/*.ts'])))).toEqual(['x/top.ts']);
    expect(r.land('src/a.ts', site('glob', null, ['../../../x/*.ts']))).toEqual([]);
    expect(r.land('src/a.ts', site('glob', null, null))).toEqual([]);
  });

  it('matches import.meta.glob letter case exactly', () => {
    const r = make({ 'src/a.ts': '', 'src/g/a.ts': '', 'src/g/A.TS': '' });
    expect(files(r.land('src/a.ts', site('glob', null, ['./g/*.ts'])))).toEqual(['src/g/a.ts']);
  });

  it('skips node_modules in an import.meta.glob unless the pattern names it, and keeps a .d.ts', () => {
    const r = make({ 'src/a.ts': '', 'src/g/a.ts': '', 'src/g/t.d.ts': '', 'src/g/node_modules/m/i.ts': '', 'src/node_modules/m/j.ts': '' });
    expect(files(r.land('src/a.ts', site('glob', null, ['./g/**/*.ts'])))).toEqual(['src/g/a.ts', 'src/g/t.d.ts']);
    expect(files(r.land('src/a.ts', site('glob', null, ['./node_modules/*/*.ts'])))).toEqual(['src/node_modules/m/j.ts']);
  });

  it('skips node_modules only below the literal base of the pattern', () => {
    const r = make({
      'fx/node_modules/bar/index.ts': '',
      'fx/node_modules/bar/x.js': '',
      'src/i.js': '',
      'src/node_modules/m/i.ts': '',
      'src/node_modules_x/b.ts': '',
    });
    expect(files(r.land('fx/node_modules/bar/index.ts', site('glob', null, ['./*.js'])))).toEqual(['fx/node_modules/bar/x.js']);
    expect(files(r.land('src/i.js', site('glob', null, ['./{node_modules_x,**}/*.ts'])))).toEqual(['src/node_modules_x/b.ts']);
  });

  it("takes the importer's directory literally, glob characters and all", () => {
    const r = make({ 'src/routes/blog/[slug]/+page.ts': '', 'src/routes/blog/[slug]/post.md': '', 'src/routes/blog/s/x.md': '', 'src/a[b/i.js': '', 'src/a[b/y.ts': '' });
    expect(files(r.land('src/routes/blog/[slug]/+page.ts', site('glob', null, ['./*.md'])))).toEqual(['src/routes/blog/[slug]/post.md']);
    expect(files(r.land('src/a[b/i.js', site('glob', null, ['./*.ts'])))).toEqual(['src/a[b/y.ts']);
  });

  it('fails on a glob pattern it cannot read', () => {
    expect(() => make({ 'src/a.ts': '' }).land('src/a.ts', site('glob', null, ['./@(a|b).ts']))).toThrow(GlobError);
  });

  it('lands a URL directory on everything below it, node_modules and .d.ts files included', () => {
    const r = make({ 'src/a.ts': '', 'src/fx/t.d.ts': '', 'src/fx/node_modules/p/index.js': '' });
    expect(files(r.land('src/a.ts', site('url', './fx/')))).toEqual(['src/fx/node_modules/p/index.js', 'src/fx/t.d.ts']);
  });
});

describe('Resolutions.configsOf', () => {
  it('gives the nearest package.json, the nearest tsconfig.json and its extends chain', () => {
    const r = make({
      'tsconfig.base.json': '{}',
      'packages/a/package.json': '{}',
      'packages/a/tsconfig.json': '{ "extends": "../../tsconfig.base.json" }',
      'packages/a/src/x.ts': '',
      'loose.js': '',
    });
    expect(r.configsOf('packages/a/src/x.ts')).toEqual(['packages/a/package.json', 'packages/a/tsconfig.json', 'tsconfig.base.json']);
    expect(r.configsOf('loose.js')).toEqual([]);
  });
});
