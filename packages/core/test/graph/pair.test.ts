import { describe, expect, it } from 'vitest';

import { STATIC } from '../../src/graph/graph.ts';
import { buildStaticMap, PairResolver, readLockfile } from '../../src/graph/static.ts';
import { fakeRepo } from './fake-repo.ts';

const LOCK = JSON.stringify({
  lockfileVersion: 3,
  packages: {
    '': { name: 'app' },
    'node_modules/lodash': { version: '4.17.21', integrity: 'sha512-L' },
  },
});

describe('PairResolver', () => {
  it('gives the probes the map gives the same literal import', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "import './b';\n",
      'src/b.ts': 'export const b = 1;\n',
    });
    const map = buildStaticMap({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: [],
    });
    const pair = new PairResolver(repo).resolve('src/a.ts', './b', 'static');

    expect(pair.targets).toEqual(['src/b.ts']);
    expect(pair.packages).toEqual([]);
    expect(pair.builtin).toBe(false);

    const pairEdges = pair.edges['f:src/a.ts'] ?? {};
    const mapEdges = map.edges['f:src/a.ts'] ?? {};
    expect(Object.keys(pairEdges).length).toBeGreaterThan(0);
    for (const key of Object.keys(pairEdges)) {
      expect(key in mapEdges).toBe(true);
      expect(pairEdges[key]).toBe(mapEdges[key]);
    }
    expect(Object.keys(pair.nodes).length).toBeGreaterThan(0);
    for (const [key, hash] of Object.entries(pair.nodes)) {
      expect(key in map.nodes).toBe(true);
      expect(hash).toBe(map.nodes[key]);
    }
  });

  it('names the package of a bare specifier', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': '',
    });
    const lockfile = readLockfile(repo.vfs);
    expect(lockfile.kind).toBe('parsed');
    if (lockfile.kind !== 'parsed') {
      return;
    }

    const pair = new PairResolver(repo).resolve('src/a.ts', 'lodash', 'static');
    expect(pair.packages).toEqual(['lodash']);
    expect(pair.nodes['p:npm:node_modules/lodash']).toBe(lockfile.lockfile.hash('p:npm:node_modules/lodash'));
  });

  it('knows a builtin', () => {
    const repo = fakeRepo({ 'src/a.ts': '' });
    const pair = new PairResolver(repo).resolve('src/a.ts', 'node:fs', 'static');
    expect(pair.builtin).toBe(true);
    expect(pair.targets).toEqual([]);
    expect(pair.packages).toEqual([]);
  });

  it('adds what a declared alias resolves to', () => {
    const repo = fakeRepo({
      'src/a.ts': '',
      'src/b.ts': 'export const b = 1;\n',
    });
    const pair = new PairResolver({
      ...repo,
      aliases: [{ find: '@', replacement: './src' }],
    }).resolve('src/a.ts', '@/b', 'static');
    expect(pair.targets).toContain('src/b.ts');
  });

  it('fails as the map fails', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "import './missing';\nimport 'missing-pkg';\n",
    });
    const map = buildStaticMap({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: [],
    });
    const resolver = new PairResolver(repo);

    // DECISIONS 32: absent candidates for relative probes are hashed inside their r: hub.
    const missingRel = resolver.resolve('src/a.ts', './missing', 'static');
    expect(missingRel.targets).toEqual([]);
    expect(missingRel.packages).toEqual([]);
    expect(missingRel.builtin).toBe(false);
    expect(missingRel.edges['f:src/a.ts']?.['r:src/missing']).toBe(STATIC);
    expect(missingRel.nodes['r:src/missing']).toMatch(/^[0-9a-f]{64}$/);
    expect(missingRel.nodes['r:src/missing']).toBe(map.nodes['r:src/missing']);

    // An uninstalled bare specifier puts its absent package node in `nodes` as null.
    const missingPkg = resolver.resolve('src/a.ts', 'missing-pkg', 'static');
    expect(missingPkg.targets).toEqual([]);
    expect(missingPkg.packages).toEqual(['missing-pkg']);
    expect(missingPkg.nodes['p:npm:node_modules/missing-pkg']).toBeNull();
    expect(missingPkg.nodes['p:npm:node_modules/missing-pkg']).toBe(map.nodes['p:npm:node_modules/missing-pkg']);
  });
});
