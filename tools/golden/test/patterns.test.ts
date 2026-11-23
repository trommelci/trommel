import { MemoryVfs } from '@trommel/core';
import type { TrommelMap } from '@trommel/core';
import { describe, expect, it } from 'vitest';
import type { Site, SiteScan } from '../src/oracle/sites.ts';
import { knownGapPatterns } from '../src/patterns.ts';

const scans = (...sites: Site[]): Map<string, SiteScan> => new Map([['src/a.ts', { sites, parseErrors: 0 }]]);
const site = (kind: Site['kind'], specifier: string | null, extra: Partial<Site> = {}): Site => ({ kind, specifier, line: 1, ...extra });
const mapOf = (nodes: Record<string, string | null>, kind: string): TrommelMap =>
  ({ nodes, lockfile: kind === 'none' || kind === 'unparseable' ? { kind } : { kind, path: 'lock' } }) as unknown as TrommelMap;
const NO_MEMBERS = new Map<string, string>();

const count = (
  sites: Map<string, SiteScan>,
  files: Record<string, string> = {},
  members: Map<string, string> = NO_MEMBERS,
  nodes: Record<string, string | null> = {},
  kind = 'none',
) => knownGapPatterns(sites, new MemoryVfs(files), members, mapOf(nodes, kind));

describe('knownGapPatterns', () => {
  it('is all zeros for nothing', () => {
    expect(count(new Map())).toEqual({ unlexedImports: 0, fileLinks: 0, createRequireSites: 0, globBars: 0, shadowedWorkspaces: 0 });
  });

  describe('unlexedImports', () => {
    it('counts sites of every kind but url and glob whose specifier ends in a file type Trommel does not lex', () => {
      const sites = scans(
        site('static', './a.vue'),
        site('dynamic', './b.svelte'),
        site('require', './c.astro'),
        site('mock', './d.mdx'),
        site('static', './e.css'),
        site('static', './f.scss'),
        site('static', './g.sass'),
        site('static', './h.less'),
        site('static', './i.styl'),
        site('static', './plain.ts'),
        site('static', './notes.vue.ts'),
        site('static', './upper.VUE'),
      );
      expect(count(sites).unlexedImports).toBe(9);
    });

    it('ignores a ?query or #hash after the extension', () => {
      expect(count(scans(site('static', './a.vue?raw'), site('static', './b.css#x'), site('static', './c.ts?x=.css'))).unlexedImports).toBe(2);
    });

    it('does not count url or glob sites, or null specifiers', () => {
      expect(count(scans(site('url', './a.css'), site('glob', './b.vue'), site('dynamic', null))).unlexedImports).toBe(0);
    });

    it('adds up across files', () => {
      const two = new Map<string, SiteScan>([
        ['a.ts', { sites: [site('static', './a.css')], parseErrors: 0 }],
        ['b.ts', { sites: [site('static', './b.css')], parseErrors: 0 }],
      ]);
      expect(count(two).unlexedImports).toBe(2);
    });
  });

  it('counts createRequire sites', () => {
    expect(count(scans(site('require', './a', { viaCreateRequire: true }), site('require', './b'))).createRequireSites).toBe(1);
  });

  it('counts glob sites with a pattern containing a bar', () => {
    const sites = scans(
      site('glob', null, { patterns: ['./a/*.{x|y}'] }),
      site('glob', null, { patterns: ['./ok/*.ts', './b|c/*.ts'] }),
      site('glob', null, { patterns: ['./plain/*.ts'] }),
      site('glob', null, { patterns: null }),
      site('glob', null),
      site('static', './a|b'),
    );
    expect(count(sites).globBars).toBe(2);
  });

  describe('fileLinks', () => {
    const pkg = (field: string, value: string): string => JSON.stringify({ [field]: { x: value } });

    it('counts file: values in every dependency field, in any package.json', () => {
      const files = {
        'package.json': pkg('dependencies', 'file:vendor/a'),
        'packages/b/package.json': pkg('devDependencies', 'file:../../vendor/b'),
        'packages/c/package.json': pkg('optionalDependencies', 'file:./c'),
        'packages/d/package.json': pkg('peerDependencies', 'file:d'),
      };
      expect(count(new Map(), files).fileLinks).toBe(4);
    });

    it('does not count other fields or non-file values', () => {
      const files = {
        'package.json': JSON.stringify({ dependencies: { a: '^1.0.0', b: 'link:../b', c: 'workspace:*' }, resolutions: { d: 'file:x' }, name: 'file:y' }),
      };
      expect(count(new Map(), files).fileLinks).toBe(0);
    });

    it('does not count a file: link to a member directory, resolved from the package.json that holds it', () => {
      const files = {
        'package.json': pkg('dependencies', 'file:packages/a'),
        'packages/b/package.json': pkg('dependencies', 'file:../a/'),
        'packages/c/package.json': pkg('dependencies', 'file:../other'),
      };
      expect(count(new Map(), files, new Map([['a', 'packages/a']])).fileLinks).toBe(1);
    });

    it('ignores a package.json that does not parse, or is not an object', () => {
      const files = { 'package.json': '{ not json', 'a/package.json': '[]', 'b/package.json': 'null', 'c/package.json': pkg('dependencies', 'file:../z') };
      expect(count(new Map(), files).fileLinks).toBe(1);
    });
  });

  describe('shadowedWorkspaces', () => {
    const members = new Map([
      ['@x/a', 'packages/a'],
      ['b', 'packages/b'],
    ]);
    // What a real pnpm or yarn map holds for a root lookup: the sha256 of the name node, never an entry id or link.
    const SHA = 'f'.repeat(64);

    it('counts a member that pnpm also installs as a package entry, not one the root links', () => {
      const nodes = {
        'p:npm:node_modules/b': SHA,
        'p:pnpm:@x/a@1.0.0': 'h1',
        'p:pnpm:@x/a@2.0.0(react@18.0.0)': 'h2',
        'p:pnpm:@x/a@*': 'h3',
        'p:pnpm:b@*': 'h4',
        'p:pnpm:#env': 'h5',
        'p:pnpm:other@1.0.0': 'h6',
      };
      expect(count(new Map(), {}, members, nodes, 'pnpm').shadowedWorkspaces).toBe(1);
    });

    it('does not count a member that only a root lookup links, however the lookup is hashed', () => {
      const nodes = { 'p:npm:node_modules/b': SHA, 'p:npm:node_modules/@x/a': SHA, 'p:pnpm:b@*': SHA };
      expect(count(new Map(), {}, members, nodes, 'pnpm').shadowedWorkspaces).toBe(0);
      expect(count(new Map(), {}, members, { ...nodes, 'p:yarn:b@*': SHA }, 'yarn-berry').shadowedWorkspaces).toBe(0);
    });

    it('counts a member that Berry also resolves to a registry entry, not its workspace', () => {
      const nodes = {
        'p:npm:node_modules/@x/a': SHA,
        'p:yarn:b@npm:1.0.0': 'h1',
        'p:yarn:@x/a@workspace:packages/a': 'h2',
        'p:yarn:b@*': 'h3',
      };
      expect(count(new Map(), {}, members, nodes, 'yarn-berry').shadowedWorkspaces).toBe(1);
    });

    it('counts a yarn classic entry the same way', () => {
      expect(count(new Map(), {}, members, { 'p:npm:node_modules/b': SHA, 'p:yarn:b@^1.0.0': 'h' }, 'yarn-classic').shadowedWorkspaces).toBe(1);
    });

    it('counts a member that npm installs as a copy, not a link', () => {
      const nodes = {
        'p:npm:node_modules/@x/a': 'link:packages/a',
        'p:npm:node_modules/b': 'link:packages/b',
        'p:npm:packages/c/node_modules/b': 'sha512-abc',
        'p:npm:node_modules/@x/a/node_modules/@x/a': null,
        'p:npm:node_modules/other': 'sha512-def',
      };
      expect(count(new Map(), {}, members, nodes, 'npm').shadowedWorkspaces).toBe(1);
    });

    it('counts a member once however many copies there are', () => {
      const nodes = { 'p:npm:node_modules/b': 'sha512-1', 'p:npm:packages/c/node_modules/b': 'sha512-2' };
      expect(count(new Map(), {}, members, nodes, 'npm').shadowedWorkspaces).toBe(1);
    });

    it('counts nothing when the lockfile is unparseable or absent', () => {
      const nodes = { 'p:npm:node_modules/b': 'sha512-1', 'p:pnpm:b@1.0.0': 'h' };
      expect(count(new Map(), {}, members, nodes, 'unparseable').shadowedWorkspaces).toBe(0);
      expect(count(new Map(), {}, members, nodes, 'none').shadowedWorkspaces).toBe(0);
    });

    it('is zero without members', () => {
      expect(count(new Map(), {}, NO_MEMBERS, { 'p:pnpm:b@1.0.0': 'h' }, 'pnpm').shadowedWorkspaces).toBe(0);
    });

    it("counts the root package's name, which Trommel claims whether or not anything links it (prettier's shape)", () => {
      const root = { 'package.json': '{"name":"prettier","devDependencies":{"prettier":"3.10.1"}}' };
      const nodes = {
        'p:npm:node_modules/prettier': SHA,
        'p:yarn:prettier@npm:3.10.1': 'h1',
        'p:yarn:prettier@workspace:.': 'h2',
        'p:yarn:prettier@*': 'h3',
      };
      expect(count(new Map(), root, NO_MEMBERS, nodes, 'yarn-berry').shadowedWorkspaces).toBe(1);
      expect(count(new Map(), { 'package.json': '{"name":"foo"}' }, NO_MEMBERS, { 'p:npm:node_modules/foo': 'sha512-abc' }, 'npm').shadowedWorkspaces).toBe(1);
    });

    it("counts the root once when it is also a member (hono's shape)", () => {
      const members = new Map([
        ['@hono/node', 'adapters/node'],
        ['hono', ''],
      ]);
      expect(count(new Map(), { 'package.json': '{"name":"hono"}' }, members, { 'p:pnpm:hono@4.13.9': 'h' }, 'pnpm').shadowedWorkspaces).toBe(1);
    });

    it('does not count a root name the lockfile does not install, a root with no name, or one that does not parse', () => {
      const workspaceOnly = { 'p:yarn:es-toolkit@workspace:.': 'h1', 'p:yarn:es-toolkit@*': 'h2' };
      expect(count(new Map(), { 'package.json': '{"name":"es-toolkit"}' }, NO_MEMBERS, workspaceOnly, 'yarn-berry').shadowedWorkspaces).toBe(0);
      for (const text of ['{"private":true}', '{"name":""}', '{"name":7}', 'not json', '["name"]']) {
        expect(count(new Map(), { 'package.json': text }, NO_MEMBERS, { 'p:pnpm:b@1.0.0': 'h' }, 'pnpm').shadowedWorkspaces, text).toBe(0);
      }
    });
  });
});
