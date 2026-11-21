import type { ImportRecord, LexResult, TrommelMap } from '@trommel/core';
import { describe, expect, it } from 'vitest';
import { checkConfigs, checkImports, checkPackages, checkResolution, checkTests, evidenceOf, pickFiles } from '../src/check.ts';
import type { Landing } from '../src/oracle/resolve.ts';
import type { Site } from '../src/oracle/sites.ts';

const mapOf = (edges: Record<string, string[]>, extra: { uncertain?: Record<string, string[]>; tests?: string[]; lockfile?: unknown } = {}): TrommelMap =>
  ({
    nodes: {},
    edges: Object.fromEntries(Object.entries(edges).map(([from, to]) => [from, Object.fromEntries(to.map((key) => [key, 1]))])),
    uncertain: extra.uncertain ?? {},
    tests: extra.tests ?? [],
    lockfile: extra.lockfile ?? { kind: 'none' },
  }) as unknown as TrommelMap;

const record = (specifier: string | null, more: Partial<ImportRecord> = {}): ImportRecord =>
  ({ kind: 'static', specifier, line: 1, start: 0, end: 0, ...more });

const lexed = (imports: ImportRecord[], uncertain = false): LexResult => ({ imports, diagnostics: [], uncertain });
const site = (specifier: string | null, more: Partial<Site> = {}): Site => ({ kind: 'static', specifier, line: 3, ...more });
const scan = (sites: Site[], parseErrors = 0) => ({ sites, parseErrors });
const landing = (file: string, mode: Landing['mode'] = 'node16', paths = true): Landing => ({ mode, paths, file });

describe('checkImports', () => {
  it('reports a site no lexer record has', () => {
    const found = checkImports('a.ts', scan([site('./x')]), lexed([record('./y')]));
    expect(found).toEqual([{ check: 'imports', file: 'a.ts', line: 3, specifier: './x', detail: 'missing' }]);
  });

  it('matches a record of any kind, one record covering several sites', () => {
    const found = checkImports('a.ts', scan([site('./x'), site('./x', { line: 9 })]), lexed([record('./x', { kind: 'dynamic' })]));
    expect(found).toEqual([]);
  });

  it('reports a runtime site whose every record is type-only', () => {
    const only = checkImports('a.ts', scan([site('./x')]), lexed([record('./x', { typeOnly: true })]));
    expect(only.map((d) => d.detail)).toEqual(['type-only']);
    const mixed = checkImports('a.ts', scan([site('./x')]), lexed([record('./x', { typeOnly: true }), record('./x')]));
    expect(mixed).toEqual([]);
  });

  it('reports a non-literal site when no record has a null specifier', () => {
    const found = checkImports('a.ts', scan([site(null)]), lexed([record('./y')]));
    expect(found.map((d) => d.detail)).toEqual(['non-literal']);
    expect(checkImports('a.ts', scan([site(null)]), lexed([record(null)]))).toEqual([]);
  });

  it('matches a glob site to a record with the same sorted patterns', () => {
    const globSite = site(null, { kind: 'glob', patterns: ['./b/*.ts', './a/*.ts'] });
    expect(checkImports('a.ts', scan([globSite]), lexed([record(null, { kind: 'glob', patterns: ['./a/*.ts', './b/*.ts'] })]))).toEqual([]);
    const other = checkImports('a.ts', scan([globSite]), lexed([record(null, { kind: 'glob', patterns: ['./a/*.ts'] })]));
    expect(other.map((d) => d.detail)).toEqual(['missing']);
    const nonLiteral = site(null, { kind: 'glob', patterns: null });
    expect(checkImports('a.ts', scan([nonLiteral]), lexed([record('./y')])).map((d) => d.detail)).toEqual(['non-literal']);
  });

  it('does not let a literal glob hide a non-literal load the lexer missed', () => {
    const sites = [site(null, { kind: 'glob', patterns: ['./a/*.ts'] }), site(null, { line: 5 })];
    const globRecord = record(null, { kind: 'glob', patterns: ['./a/*.ts'] });
    const found = checkImports('a.ts', scan(sites), lexed([globRecord]));
    expect(found).toEqual([{ check: 'imports', file: 'a.ts', line: 5, specifier: null, detail: 'non-literal' }]);
    expect(checkImports('a.ts', scan(sites), lexed([globRecord, record(null, { kind: 'dynamic' })]))).toEqual([]);
    expect(checkImports('a.ts', scan([sites[1]!]), lexed([record(null, { typeOnly: true })]))).toHaveLength(1);
    const nonLiteralGlob = site(null, { kind: 'glob', patterns: null });
    expect(checkImports('a.ts', scan([nonLiteralGlob]), lexed([globRecord]))).toHaveLength(1);
    expect(checkImports('a.ts', scan([nonLiteralGlob]), lexed([record(null, { kind: 'glob', patterns: null })]))).toEqual([]);
  });

  it('keys a glob finding by its sorted patterns', () => {
    const found = checkImports('a.ts', scan([site(null, { kind: 'glob', patterns: ['./b/*.ts', './a/*.ts'] })]), lexed([]));
    expect(found[0]?.expected).toBe('./a/*.ts | ./b/*.ts');
  });

  it('reports nothing when the lexer is uncertain or the oracle could not parse', () => {
    expect(checkImports('a.ts', scan([site('./x')]), lexed([], true))).toEqual([]);
    expect(checkImports('a.ts', scan([site('./x')], 1), lexed([]))).toEqual([]);
  });
});

describe('evidenceOf', () => {
  it('follows direct edges and r: and c: hubs only', () => {
    const map = mapOf({
      'f:a': ['r:x', 'c:src', 'f:b', 'f:c'],
      'r:x': ['f:x'],
      'c:src': ['f:tsconfig.json'],
      'f:c': ['f:d'],
    });
    expect([...evidenceOf(map, 'a')].sort()).toEqual(['b', 'c', 'tsconfig.json', 'x']);
  });

  it('follows hubs through hubs and survives a cycle', () => {
    const map = mapOf({ 'f:a': ['r:1'], 'r:1': ['r:2', 'f:p'], 'r:2': ['r:1', 'f:q'] });
    expect([...evidenceOf(map, 'a')].sort()).toEqual(['p', 'q']);
  });

  it('reaches the files of a glob or a URL directory by the importer direct edges, not through g: or d:', () => {
    const map = mapOf({ 'f:a': ['g:glob:./x/*.ts', 'd:assets', 'f:x/1.ts', 'f:assets/logo.svg'], 'g:glob:./x/*.ts': ['f:hidden'], 'd:assets': ['f:hidden2'] });
    expect([...evidenceOf(map, 'a')].sort()).toEqual(['assets/logo.svg', 'x/1.ts']);
  });

  it('is empty for an importer with no edges', () => {
    expect([...evidenceOf(mapOf({}), 'a')]).toEqual([]);
  });
});

describe('checkResolution', () => {
  it('reports each landing outside the evidence, with mode and expected', () => {
    const sites = [site('./x')];
    const landings = [[landing('x.ts', 'node16', true), landing('y.ts', 'bundler', false), landing('z.ts', 'url'), landing('w.ts', 'glob')]];
    const found = checkResolution('a.ts', scan(sites), landings, new Set(['z.ts']), false);
    expect(found).toEqual([
      { check: 'resolution', file: 'a.ts', line: 3, specifier: './x', mode: 'node16', expected: 'x.ts', detail: 'not reached' },
      { check: 'resolution', file: 'a.ts', line: 3, specifier: './x', mode: 'bundler without paths', expected: 'y.ts', detail: 'not reached' },
      { check: 'resolution', file: 'a.ts', line: 3, specifier: './x', mode: 'glob', expected: 'w.ts', detail: 'not reached' },
    ]);
  });

  it('names a without-paths run for node10', () => {
    const found = checkResolution('a.ts', scan([site('./x')]), [[landing('x.ts', 'node10', false)]], new Set(), false);
    expect(found[0]?.mode).toBe('node10 without paths');
  });

  it('counts a landing on the importer itself as reached', () => {
    expect(checkResolution('a.ts', scan([site('./a')]), [[landing('a.ts')]], new Set(), false)).toEqual([]);
  });

  it('reaches a URL directory file through the evidence of the builder', () => {
    const map = mapOf({ 'f:a': ['g:glob:assets/**', 'f:assets/logo.svg'] });
    const found = checkResolution('a.ts', scan([site('./assets', { kind: 'url' })]), [[landing('assets/logo.svg', 'url'), landing('assets/other.svg', 'url')]], evidenceOf(map, 'a'), false);
    expect(found.map((d) => d.expected)).toEqual(['assets/other.svg']);
  });

  it('skips an importer Trommel marks uncertain', () => {
    expect(checkResolution('a.ts', scan([site('./x')]), [[landing('x.ts')]], new Set(), true)).toEqual([]);
  });

  it('does not put anything but repository paths in the evidence', () => {
    const marked = mapOf({ 'f:a.ts': ['u:a.ts', 'f:b.ts'] }, { uncertain: { 'u:a.ts': ['why'] } });
    expect([...evidenceOf(marked, 'a.ts')]).toEqual(['b.ts']);
  });

  it('throws when landings and sites differ in length', () => {
    expect(() => checkResolution('a.ts', scan([site('./x')]), [], new Set(), false)).toThrow(/landings/);
  });
});

describe('checkConfigs', () => {
  it('reports a config file outside the evidence', () => {
    const found = checkConfigs('a.ts', ['tsconfig.json', 'base.json'], new Set(['tsconfig.json']), false);
    expect(found).toEqual([{ check: 'configs', file: 'a.ts', line: 0, specifier: null, expected: 'base.json', detail: 'not reached' }]);
  });

  it('skips an uncertain importer', () => {
    expect(checkConfigs('a.ts', ['base.json'], new Set(), true)).toEqual([]);
  });
});

describe('checkPackages', () => {
  const lodash = scan([site('lodash')]);

  it('reports a bare specifier with no landing and no package edge', () => {
    const found = checkPackages('a.ts', lodash, [[]], mapOf({ 'f:a.ts': ['f:b.ts'] }));
    expect(found).toEqual([{ check: 'packages', file: 'a.ts', line: 3, specifier: 'lodash', detail: 'no package edge' }]);
  });

  it('is cleared by an edge to a p: node of that package, direct or through a hub', () => {
    expect(checkPackages('a.ts', lodash, [[]], mapOf({ 'f:a.ts': ['p:npm:node_modules/lodash'] }))).toEqual([]);
    expect(checkPackages('a.ts', lodash, [[]], mapOf({ 'f:a.ts': ['r:x'], 'r:x': ['p:npm:node_modules/lodash'] }))).toEqual([]);
  });

  it('needs the p: node of the package itself, in the forms npm, pnpm and yarn give', () => {
    const reached = (key: string, name: string) => checkPackages('a.ts', scan([site(name)]), [[]], mapOf({ 'f:a.ts': [key] })).length === 0;
    expect(reached('p:npm:node_modules/react', 'react/jsx-runtime')).toBe(true);
    expect(reached('p:npm:packages/x/node_modules/react', 'react')).toBe(true);
    expect(reached('p:pnpm:react@18.2.0', 'react')).toBe(true);
    expect(reached('p:yarn:@a/b@npm:1.0.0', '@a/b/sub')).toBe(true);
    expect(reached('p:npm:node_modules/lodash', 'react')).toBe(false);
    expect(reached('p:pnpm:react-dom@18.2.0', 'react')).toBe(false);
    expect(reached('p:npm:node_modules/@a/c', '@a/b')).toBe(false);
    expect(reached('p:npm:node_modules/xreact', 'react')).toBe(false);
  });

  it('counts an edge to an unparseable lockfile as the package edge', () => {
    const lock = { kind: 'unparseable', paths: ['yarn.lock'], reason: 'x' };
    expect(checkPackages('a.ts', lodash, [[]], mapOf({ 'f:a.ts': ['f:yarn.lock'] }, { lockfile: lock }))).toEqual([]);
    expect(checkPackages('a.ts', lodash, [[]], mapOf({ 'f:a.ts': ['f:yarn.lock'] }))).toHaveLength(1);
  });

  it('skips url sites and throws on mismatched landings', () => {
    expect(checkPackages('a.ts', scan([site('lodash', { kind: 'url' })]), [[]], mapOf({}))).toEqual([]);
    expect(() => checkPackages('a.ts', lodash, [], mapOf({}))).toThrow(/landings/);
  });

  it('does not follow a file to a package', () => {
    const map = mapOf({ 'f:a.ts': ['f:b.ts'], 'f:b.ts': ['p:npm:node_modules/lodash'] });
    expect(checkPackages('a.ts', lodash, [[]], map)).toHaveLength(1);
  });

  it('never reports a builtin, with or without node:, or a URL, relative or absolute specifier', () => {
    const sites = scan(['fs', 'node:path', 'data:text/javascript,1', 'http://x/y.js', './r', '../r', '/abs', 'fs/promises'].map((s) => site(s)));
    expect(checkPackages('a.ts', sites, sites.sites.map(() => []), mapOf({}))).toEqual([]);
  });

  it('ignores a bare site that has landings, and non-literal sites', () => {
    expect(checkPackages('a.ts', lodash, [[landing('lib/lodash.ts')]], mapOf({}))).toEqual([]);
    expect(checkPackages('a.ts', scan([site(null)]), [[]], mapOf({}))).toEqual([]);
  });

  it('skips an importer Trommel marks uncertain', () => {
    expect(checkPackages('a.ts', lodash, [[]], mapOf({}, { uncertain: { 'u:a.ts': ['why'] } }))).toEqual([]);
  });
});

describe('checkTests', () => {
  it('reports a matched file missing from map.tests', () => {
    const found = checkTests(['a.test.ts', 'b.test.ts'], mapOf({}, { tests: ['a.test.ts'] }));
    expect(found).toEqual([{ check: 'tests', file: 'b.test.ts', line: 0, specifier: null, detail: 'not a test' }]);
  });
});

describe('pickFiles', () => {
  it('picks by extension and leaves declaration files out', () => {
    expect(pickFiles(['a.mts', 'b.d.ts', 'c.d.mts', 'd.json', 'e.cjs'])).toEqual(['a.mts', 'e.cjs']);
    expect(pickFiles(['x.d.css.ts', 'x.d.json.mts', 'dir.d.ts/x.ts'])).toEqual(['dir.d.ts/x.ts']);
    expect(pickFiles(['x.ts', 'x.tsx', 'x.js', 'x.jsx', 'x.mjs', 'x.cts', 'x.d.cts', 'x.vue'])).toEqual(['x.ts', 'x.tsx', 'x.js', 'x.jsx', 'x.mjs', 'x.cts']);
  });
});
