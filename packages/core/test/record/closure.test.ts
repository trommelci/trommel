import { describe, expect, it } from 'vitest';

import { DECLARED, forwardReach, STATIC } from '../../src/graph/graph.ts';
import { mapGraph, mapIndex } from '../../src/graph/map.ts';
import { analyzeStatic, fileHash, listingHash, readLockfile, type TrommelMap } from '../../src/graph/static.ts';
import { closureOf, type ClosureContext, type DynamicGraph } from '../../src/record/closure.ts';
import { closureDigest } from '../../src/record/file.ts';
import { fakeRepo } from '../graph/fake-repo.ts';
import { goldenMap, goldenRepo } from '../graph/golden-fixture.ts';

const EMPTY_DYNAMIC: DynamicGraph = {
  nodes: new Map(),
  edges: new Map(),
};

describe('closureOf', () => {
  it("with no dynamic edge, is the map's forward reach", () => {
    const graph = mapGraph(goldenMap);
    const index = mapIndex(goldenMap);
    const ctx: ClosureContext = { map: goldenMap, index, lockfile: readLockfile(goldenRepo.vfs) };
    expect(ctx.lockfile.kind).toBe('parsed');

    for (const test of goldenMap.tests) {
      const id = graph.id(`f:${test}`)!;
      const reached = forwardReach(graph, [id]);
      const expectedKeys = new Set<string>();
      for (let i = 0; i < graph.nodeCount; i++) {
        if (reached[i] === 1) {
          expectedKeys.add(graph.name(i));
        }
      }

      const { closure, sources } = closureOf(test, EMPTY_DYNAMIC, ctx);
      expect(new Set(closure.map(([k]) => k))).toEqual(expectedKeys);
      expect(sources.dynamic).toBe(0);
      expect(sources.static + sources.declared + sources.dynamic).toBe(closure.length);
      expect(closureDigest(closure)).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("follows a pnpm lockfile's peer-suffixed entries as the map's forward reach does", () => {
    const lock = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      '      use-thing:',
      '        specifier: 1.0.0',
      '        version: 1.0.0(react@18.0.0)',
      '      react:',
      '        specifier: 18.0.0',
      '        version: 18.0.0',
      'packages:',
      '  use-thing@1.0.0:',
      '    resolution: {integrity: sha512-use}',
      '  react@18.0.0:',
      '    resolution: {integrity: sha512-react}',
      'snapshots:',
      '  use-thing@1.0.0(react@18.0.0):',
      '    dependencies:',
      '      react: 18.0.0',
      '  react@18.0.0: {}',
      '',
    ].join('\n');
    const repo = fakeRepo({
      'pnpm-lock.yaml': lock,
      'package.json': '{"name":"p"}\n',
      'test/a.test.ts': "import 'use-thing';\n",
    });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const lockfile = readLockfile(repo.vfs);
    expect(lockfile.kind).toBe('parsed');
    const ctx: ClosureContext = { map, index: repo.index, lockfile };
    const graph = mapGraph(map);
    const reached = forwardReach(graph, [graph.id('f:test/a.test.ts')!]);
    const expectedKeys = new Set<string>();
    for (let i = 0; i < graph.nodeCount; i++) {
      if (reached[i] === 1) {
        expectedKeys.add(graph.name(i));
      }
    }
    const { closure } = closureOf('test/a.test.ts', EMPTY_DYNAMIC, ctx);
    expect(new Set(closure.map(([k]) => k))).toEqual(expectedKeys);
    expect([...expectedKeys].filter((k) => k.startsWith('p:')).length).toBeGreaterThan(1);
  });

  it("adds a dynamic node with S's hash", () => {
    const repo = fakeRepo({
      'test/a.test.ts': '',
      'fixtures/one.txt': 'one\n',
    });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: readLockfile(repo.vfs) };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['f:fixtures/one.txt', 'd:fixtures'])]]),
    };

    const { closure, sources } = closureOf('test/a.test.ts', dynamic, ctx);
    expect(closure).toContainEqual(['f:fixtures/one.txt', fileHash(repo.index, 'fixtures/one.txt')]);
    expect(closure).toContainEqual(['d:fixtures', listingHash(repo.index, 'fixtures')]);
    expect(sources.dynamic).toBe(2);
  });

  it('holds an absent path as null', () => {
    const repo = fakeRepo({ 'test/a.test.ts': '' });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: readLockfile(repo.vfs) };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['f:nope.json'])]]),
    };

    const { closure } = closureOf('test/a.test.ts', dynamic, ctx);
    expect(closure).toContainEqual(['f:nope.json', null]);
  });

  it('follows the lockfile from a package node the map lacks', () => {
    const pnpmLock = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      '      foo:',
      '        specifier: 1.0.0',
      '        version: 1.0.0',
      'packages:',
      '  foo@1.0.0:',
      '    resolution: {integrity: sha512-foo}',
      '  bar@1.0.0:',
      '    resolution: {integrity: sha512-bar}',
      'snapshots:',
      '  foo@1.0.0:',
      '    dependencies:',
      '      bar: 1.0.0',
      '  bar@1.0.0: {}',
      '',
    ].join('\n');
    const repo = fakeRepo({
      'pnpm-lock.yaml': pnpmLock,
      'test/a.test.ts': '',
    });
    const lockfile = readLockfile(repo.vfs);
    expect(lockfile.kind).toBe('parsed');
    if (lockfile.kind !== 'parsed') {
      return;
    }
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const minimalMap: TrommelMap = { ...map, nodes: { 'f:test/a.test.ts': map.nodes['f:test/a.test.ts']! }, edges: {} };
    const ctx: ClosureContext = { map: minimalMap, index: repo.index, lockfile };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['p:pnpm:foo@*'])]]),
    };

    const { closure } = closureOf('test/a.test.ts', dynamic, ctx);
    const byKey = new Map(closure);
    expect(byKey.get('p:pnpm:foo@*')).toBe(lockfile.lockfile.hash('p:pnpm:foo@*'));
    expect(byKey.get('p:pnpm:foo@1.0.0')).toBe(lockfile.lockfile.hash('p:pnpm:foo@1.0.0'));
    expect(byKey.get('p:pnpm:bar@1.0.0')).toBe(lockfile.lockfile.hash('p:pnpm:bar@1.0.0'));
    expect(byKey.get('p:pnpm:#lockfile')).toBe(lockfile.lockfile.hash('p:pnpm:#lockfile'));
  });

  it('follows static edges from a module found only at run time', () => {
    const repo = fakeRepo({
      'test/a.test.ts': '',
      'src/b.ts': "import './c';\n",
      'src/c.ts': 'export const c = 1;\n',
    });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: readLockfile(repo.vfs) };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['f:src/b.ts'])]]),
    };

    const { closure } = closureOf('test/a.test.ts', dynamic, ctx);
    const keys = new Set(closure.map(([k]) => k));
    expect(keys.has('f:src/b.ts')).toBe(true);
    expect(keys.has('f:src/c.ts')).toBe(true);
  });

  it('counts sources', () => {
    const repo = fakeRepo({
      'test/a.test.ts': '',
      'src/s.ts': 'export const s = 1;',
      'src/d.ts': 'export const d = 1;',
      'src/dyn.ts': 'export const dyn = 1;',
    });
    const map: TrommelMap = {
      version: 1,
      engine: 'trommel-static-6',
      objectFormat: 'sha1',
      rootTree: repo.index.rootOid,
      undecodable: 0,
      config: null,
      lockfile: { kind: 'none' },
      snapshot: [],
      nodes: {
        'f:test/a.test.ts': fileHash(repo.index, 'test/a.test.ts'),
        'f:src/s.ts': fileHash(repo.index, 'src/s.ts'),
        'f:src/d.ts': fileHash(repo.index, 'src/d.ts'),
        'f:src/dyn.ts': fileHash(repo.index, 'src/dyn.ts'),
      },
      edges: {
        'f:test/a.test.ts': {
          'f:src/s.ts': STATIC,
          'f:src/d.ts': DECLARED,
        },
      },
      globs: {},
      tests: ['test/a.test.ts'],
      uncertain: {},
    };
    const ctx: ClosureContext = { map, index: repo.index, lockfile: { kind: 'none' } };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['f:src/dyn.ts'])]]),
    };

    const { closure, sources } = closureOf('test/a.test.ts', dynamic, ctx);
    expect(sources).toEqual({ static: 2, declared: 1, dynamic: 1 });
    expect(closure).toHaveLength(4);
  });

  it('refuses a node it cannot hash', () => {
    const repo = fakeRepo({ 'test/a.test.ts': '' });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: { kind: 'none' } };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['r:unknown'])]]),
    };

    expect(() => closureOf('test/a.test.ts', dynamic, ctx)).toThrow(/r:unknown/);
  });

  it('refuses a dynamic hash that contradicts the map', () => {
    const repo = fakeRepo({ 'test/a.test.ts': '', 'src/b.ts': 'export {};\n' });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: { kind: 'none' } };
    const mapHash = map.nodes['f:src/b.ts'] ?? null;
    expect(mapHash).not.toBeNull();
    const edges = new Map([['f:test/a.test.ts', new Set(['f:src/b.ts'])]]);
    expect(() => closureOf('test/a.test.ts', { nodes: new Map([['f:src/b.ts', 'deadbeef']]), edges }, ctx)).toThrow(
      /contradicts/,
    );
    expect(() => closureOf('test/a.test.ts', { nodes: new Map([['f:src/b.ts', mapHash]]), edges }, ctx)).not.toThrow();
  });

  it('refuses a package node without a parsed lockfile', () => {
    const repo = fakeRepo({ 'test/a.test.ts': '' });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: { kind: 'none' } };
    const dynamic: DynamicGraph = {
      nodes: new Map(),
      edges: new Map([['f:test/a.test.ts', new Set(['p:npm:node_modules/zzz'])]]),
    };
    expect(() => closureOf('test/a.test.ts', dynamic, ctx)).toThrow(/parsed lockfile/);
  });

  it('does not depend on insertion order', () => {
    const repo = fakeRepo({
      'test/a.test.ts': '',
      'src/a.ts': '',
      'src/b.ts': '',
      'src/c.ts': '',
    });
    const { map } = analyzeStatic({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: ['test/a.test.ts'],
    });
    const ctx: ClosureContext = { map, index: repo.index, lockfile: { kind: 'none' } };

    const dynA: DynamicGraph = {
      nodes: new Map([['r:probe', 'abc']]),
      edges: new Map([
        ['f:test/a.test.ts', new Set(['f:src/c.ts', 'f:src/a.ts', 'r:probe'])],
        ['f:src/a.ts', new Set(['f:src/b.ts'])],
      ]),
    };
    const dynB: DynamicGraph = {
      nodes: new Map([['r:probe', 'abc']]),
      edges: new Map([
        ['f:src/a.ts', new Set(['f:src/b.ts'])],
        ['f:test/a.test.ts', new Set(['r:probe', 'f:src/a.ts', 'f:src/c.ts'])],
      ]),
    };

    expect(closureOf('test/a.test.ts', dynA, ctx)).toEqual(closureOf('test/a.test.ts', dynB, ctx));
  });
});
