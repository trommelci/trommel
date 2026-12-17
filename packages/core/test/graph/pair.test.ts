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

  it('a clean pair has no causes', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': '',
      'src/b.ts': 'export const b = 1;\n',
    });
    const resolver = new PairResolver(repo);
    expect(resolver.resolve('src/a.ts', './b', 'static').causes).toEqual([]);
    expect(resolver.resolve('src/a.ts', 'lodash', 'static').causes).toEqual([]);
  });

  const stripLine = (cause: string): string => cause.replace(/^line \d+: /, '');

  it('is uncertain under a config that cannot be read', () => {
    const repo = fakeRepo({
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: { '': { name: 'app' }, 'node_modules/foo': { version: '1.0.0', integrity: 'sha512-F' } },
      }),
      'tsconfig.json': JSON.stringify({ extends: '@company/tsconfig-base' }),
      'src/a.ts': "import 'foo';\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [] });
    const pair = new PairResolver(repo).resolve('src/a.ts', 'foo', 'static');
    const mapCauses = map.uncertain['u:src/a.ts'] ?? [];
    expect(mapCauses.length).toBeGreaterThan(0);
    expect(pair.causes.length).toBeGreaterThan(0);
    for (const cause of mapCauses) {
      expect(pair.causes.some((c) => c.includes(stripLine(cause)))).toBe(true);
    }
    expect(pair.causes.some((c) => c.includes('foo depends on a config that cannot be read'))).toBe(true);
  });

  it('is uncertain below a nested lockfile', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'tools/x/package-lock.json': LOCK,
      'tools/x/a.ts': "import 'lodash';\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [] });
    const pair = new PairResolver(repo).resolve('tools/x/a.ts', 'lodash', 'static');
    const mapCauses = map.uncertain['u:tools/x/a.ts'] ?? [];
    expect(mapCauses.length).toBeGreaterThan(0);
    expect(pair.causes.length).toBeGreaterThan(0);
    for (const cause of mapCauses) {
      expect(pair.causes.some((c) => c.includes(stripLine(cause)))).toBe(true);
    }
    expect(pair.edges['f:tools/x/a.ts']?.['f:tools/x/package-lock.json']).toBe(map.edges['f:tools/x/a.ts']?.['f:tools/x/package-lock.json']);
    expect(pair.edges['f:tools/x/a.ts']?.['f:tools/x/package-lock.json']).toBe(STATIC);
    expect(pair.nodes['f:tools/x/package-lock.json']).toBe(map.nodes['f:tools/x/package-lock.json']);
  });

  it('is uncertain for a package the lockfile lacks', () => {
    const repo = fakeRepo({
      'package-lock.json': LOCK,
      'src/a.ts': "import 'left-pad';\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [] });
    const pair = new PairResolver(repo).resolve('src/a.ts', 'left-pad', 'static');
    const mapCauses = map.uncertain['u:src/a.ts'] ?? [];
    expect(mapCauses.length).toBeGreaterThan(0);
    expect(pair.causes.length).toBeGreaterThan(0);
    for (const cause of mapCauses) {
      expect(pair.causes.some((c) => c.includes(stripLine(cause)))).toBe(true);
    }
    expect(pair.causes.some((c) => c.includes('left-pad is not in package-lock.json'))).toBe(true);
  });

  it('is uncertain with no lockfile', () => {
    const repo = fakeRepo({
      'src/a.ts': "import 'left-pad';\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [] });
    const pair = new PairResolver(repo).resolve('src/a.ts', 'left-pad', 'static');
    const mapCauses = map.uncertain['u:src/a.ts'] ?? [];
    expect(mapCauses.length).toBeGreaterThan(0);
    expect(pair.causes.length).toBeGreaterThan(0);
    for (const cause of mapCauses) {
      expect(pair.causes.some((c) => c.includes(stripLine(cause)))).toBe(true);
    }
    expect(pair.causes.some((c) => c.includes('left-pad: there is no lockfile'))).toBe(true);
  });

  it('is uncertain through an alias that names nothing', () => {
    const aliases = [{ find: '@', replacement: './nowhere' }];
    const repo = fakeRepo({
      'src/a.ts': "import '@/../../x';\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [], aliases });
    const pair = new PairResolver({ ...repo, aliases }).resolve('src/a.ts', '@/../../x', 'static');
    const mapCauses = map.uncertain['u:src/a.ts'] ?? [];
    expect(mapCauses.length).toBeGreaterThan(0);
    expect(pair.causes.length).toBeGreaterThan(0);
    for (const cause of mapCauses) {
      expect(pair.causes.some((c) => c.includes(stripLine(cause)))).toBe(true);
    }
    expect(pair.causes.some((c) => c.includes('through the alias'))).toBe(true);
  });

  it('follows a lockfile link as the map does', () => {
    const repo = fakeRepo({
      'package.json': '{"name":"root","private":true}\n',
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { name: 'root' },
          'node_modules/vendor-lib': { resolved: 'vendor/lib', link: true },
          'vendor/lib': { name: 'vendor-lib', version: '1.0.0' },
        },
      }),
      'vendor/lib/package.json': '{"name":"vendor-lib","main":"index.js"}\n',
      'vendor/lib/index.js': 'export const v = 1;\n',
      'src/a.ts': "import 'vendor-lib';\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [] });
    const pair = new PairResolver(repo).resolve('src/a.ts', 'vendor-lib', 'static');

    expect(pair.targets).toEqual(['vendor/lib/index.js']);
    expect(pair.packages).toEqual(['vendor-lib']);
    expect(pair.causes).toEqual([]);

    for (const [key, hash] of Object.entries(pair.nodes)) {
      expect(key in map.nodes).toBe(true);
      expect(hash).toBe(map.nodes[key]);
    }
    expect(pair.nodes['f:vendor/lib/index.js']).toBe(map.nodes['f:vendor/lib/index.js']);
    expect(pair.nodes['p:npm:node_modules/vendor-lib']).toBe(map.nodes['p:npm:node_modules/vendor-lib']);

    const pairEdges = pair.edges['f:src/a.ts'] ?? {};
    const mapEdges = map.edges['f:src/a.ts'] ?? {};
    expect(pairEdges).toEqual(mapEdges);
    for (const [from, out] of Object.entries(pair.edges)) {
      for (const [to, prov] of Object.entries(out)) {
        expect(map.edges[from]?.[to]).toBe(prov);
      }
    }
  });

  it('resolves a workspace package under require as the map does', () => {
    const repo = fakeRepo({
      'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}\n',
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { name: 'root', workspaces: ['packages/*'] },
          'packages/lib': { name: 'lib', version: '1.0.0' },
          'node_modules/lib': { resolved: 'packages/lib', link: true },
        },
      }),
      'packages/lib/package.json': JSON.stringify({
        name: 'lib',
        exports: { '.': { import: './esm.mjs', require: './cjs.cjs' } },
      }),
      'packages/lib/esm.mjs': 'export const m = 1;\n',
      'packages/lib/cjs.cjs': 'module.exports = { m: 1 };\n',
      'src/a.ts': "const lib = require('lib');\n",
    });
    const map = buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [] });
    const pair = new PairResolver(repo).resolve('src/a.ts', 'lib', 'require');

    expect(pair.targets).toEqual(['packages/lib/cjs.cjs', 'packages/lib/esm.mjs']);
    expect(pair.packages).toEqual(['lib']);
    expect(pair.causes).toEqual([]);

    const pairEdges = pair.edges['f:src/a.ts'] ?? {};
    const mapEdges = map.edges['f:src/a.ts'] ?? {};
    expect(pairEdges).toEqual(mapEdges);
    for (const [from, out] of Object.entries(pair.edges)) {
      for (const [to, prov] of Object.entries(out)) {
        expect(map.edges[from]?.[to]).toBe(prov);
      }
    }
    for (const [key, hash] of Object.entries(pair.nodes)) {
      expect(key in map.nodes).toBe(true);
      expect(hash).toBe(map.nodes[key]);
    }
  });
});
