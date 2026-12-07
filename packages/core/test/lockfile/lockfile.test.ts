import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../../src/canonical-json.ts';
import { readLockfile } from '../../src/graph/static.ts';
import { diffLockfiles } from '../../src/lockfile/lockfile.ts';
import type { Lockfile } from '../../src/lockfile/lockfile.ts';
import { lockfileFromModel } from '../../src/lockfile/model.ts';
import { npmLockfile, parseNpmLockfile } from '../../src/lockfile/npm.ts';
import { parsePnpmLockfile } from '../../src/lockfile/pnpm.ts';
import { fakeRepo } from '../graph/fake-repo.ts';

const V3 = JSON.stringify({
  name: 'root',
  lockfileVersion: 3,
  packages: {
    '': { name: 'root', dependencies: { lodash: '^4' } },
    'node_modules/lodash': { version: '4.17.21', integrity: 'sha512-AAA' },
    'node_modules/shared': { version: '1.2.0', integrity: 'sha512-EEE', dev: true },
  },
});
const PNPM = readFileSync(new URL('../fixtures/lockfile/pnpm-one-document.yaml', import.meta.url), 'utf8');

function npm(text: string): Lockfile {
  const parsed = parseNpmLockfile(text);
  if (parsed.kind !== 'npm') {
    throw new Error(parsed.reason);
  }
  return npmLockfile(parsed, 'package-lock.json');
}

function pnpm(text: string): Lockfile {
  const model = parsePnpmLockfile(text);
  if ('kind' in model) {
    throw new Error(model.reason);
  }
  return lockfileFromModel('pnpm', 'pnpm-lock.yaml', model);
}

describe('diffLockfiles', () => {
  it('reports p: keys added, changed and removed (npm)', () => {
    const changed = JSON.parse(V3) as { packages: Record<string, Record<string, unknown>> };
    changed.packages['node_modules/lodash']!['integrity'] = 'sha512-NEW';
    delete changed.packages['node_modules/shared'];
    changed.packages['node_modules/zod'] = { version: '4.0.0', integrity: 'sha512-ZZZ' };
    expect(diffLockfiles(npm(V3), npm(JSON.stringify(changed)))).toEqual({
      added: ['p:npm:node_modules/zod'],
      // The set of install locations changed, so the lockfile node did (DECISIONS 45).
      changed: ['p:npm:#lockfile', 'p:npm:node_modules/lodash'],
      removed: ['p:npm:node_modules/shared'],
    });
  });

  it('reports p: keys added, changed and removed (pnpm)', () => {
    const edited = PNPM.replaceAll('sha512-zod}', 'sha512-zod-new}').replaceAll('sha512-tinyspy}', 'sha512-tinyspy-new}');
    const result = diffLockfiles(pnpm(PNPM), pnpm(edited));
    expect(result.added).toEqual([]);
    expect(result.removed).toEqual([]);
    expect(result.changed).toEqual(['p:pnpm:tinyspy@3.0.0', 'p:pnpm:zod@3.24.3']);
    const extra = '  zzz@1.0.0:\n    resolution: {integrity: sha512-zzz}\n\n';
    const grown = pnpm(PNPM.replace('  zod@3.24.3:\n', `${extra}  zod@3.24.3:\n`).replace('  zod@3.24.3: {}\n', '  zzz@1.0.0: {}\n\n  zod@3.24.3: {}\n'));
    // A new name brings its name node, and changes the lockfile node's list of them (DECISIONS 45).
    expect(diffLockfiles(pnpm(PNPM), grown).added).toEqual(['p:pnpm:zzz@*', 'p:pnpm:zzz@1.0.0']);
    expect(diffLockfiles(pnpm(PNPM), grown).changed).toEqual(['p:pnpm:#lockfile']);
    expect(diffLockfiles(grown, pnpm(PNPM)).removed).toEqual(['p:pnpm:zzz@*', 'p:pnpm:zzz@1.0.0']);
  });

  it('treats a null (⊥) hash as a hash like any other', () => {
    const lock = (nodes: [string, string | null][]): Lockfile => ({ kind: 'npm', path: 'x', nodes: new Map(nodes), hash: () => undefined, dependencies: () => [], locate: () => null });
    expect(diffLockfiles(lock([['p:npm:a', null], ['p:npm:b', 'h'], ['p:npm:c', null]]), lock([['p:npm:a', null], ['p:npm:b', null], ['p:npm:d', null]]))).toEqual({
      added: ['p:npm:d'],
      changed: ['p:npm:b'],
      removed: ['p:npm:c'],
    });
  });

  it('sorts each list by UTF-16 code unit', () => {
    const lock = (keys: string[]): Lockfile => ({ kind: 'npm', path: 'x', nodes: new Map(keys.map((k) => [k, 'h'])), hash: () => undefined, dependencies: () => [], locate: () => null });
    expect(diffLockfiles(lock([]), lock(['p:npm:b', 'p:npm:B', 'p:npm:a'])).added).toEqual(['p:npm:B', 'p:npm:a', 'p:npm:b']);
  });
});

// The phantom-dependency fix (golden-graphs spec §8.2, DECISIONS 45): one node per lockfile that every
// entry, and for npm every install location, depends on. It has an edge to every name node, or for npm
// to every install location, and its hash covers those edges, as a hub's does (DECISIONS 32).
describe('the lockfile node', () => {
  /** The root declares x, x depends on y, and `z` adds a root declaration of a name the lockfile did not know. */
  interface Shape {
    readonly y: string;
    readonly z: boolean;
  }
  interface Case {
    readonly kind: string;
    readonly files: (shape: Shape) => Record<string, string>;
    readonly key: string;
    /** Its edges at the base shape. */
    readonly edges: readonly string[];
    /** The nodes that must have an edge to it at the base shape: the entries, or npm's install locations. */
    readonly dependents: readonly string[];
  }
  const ROOT = (z: boolean) => JSON.stringify({ name: 'root', dependencies: { x: '^1.0.0', ...(z ? { z: '^1.0.0' } : {}) } });
  const CASES: readonly Case[] = [
    {
      kind: 'npm',
      files: ({ y, z }) => ({
        'package.json': ROOT(z),
        'package-lock.json': JSON.stringify({
          lockfileVersion: 3,
          packages: {
            '': { name: 'root', dependencies: { x: '^1.0.0' } },
            'node_modules/x': { version: '1.0.0', integrity: 'sha512-x', dependencies: { y: '^1.0.0', w: '^1.0.0' } },
            'node_modules/y': { version: y, integrity: `sha512-y${y}` },
            ...(z ? { 'node_modules/z': { version: '1.0.0', integrity: 'sha512-z' } } : {}),
          },
        }),
      }),
      key: 'p:npm:#lockfile',
      // w is declared by x and not installed: its ⊥ node is no install location.
      edges: ['p:npm:node_modules/x', 'p:npm:node_modules/y'],
      dependents: ['p:npm:node_modules/x', 'p:npm:node_modules/y'],
    },
    {
      kind: 'pnpm',
      files: ({ y, z }) => ({
        'package.json': ROOT(z),
        'pnpm-lock.yaml': [
          "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      x:\n        specifier: ^1.0.0\n        version: 1.0.0\n",
          z ? '      z:\n        specifier: ^1.0.0\n        version: 1.0.0\n' : '',
          `\npackages:\n\n  x@1.0.0:\n    resolution: {integrity: sha512-x}\n\n  y@${y}:\n    resolution: {integrity: sha512-y${y}}\n`,
          z ? '\n  z@1.0.0:\n    resolution: {integrity: sha512-z}\n' : '',
          `\nsnapshots:\n\n  x@1.0.0:\n    dependencies:\n      y: ${y}\n\n  y@${y}: {}\n`,
          z ? '\n  z@1.0.0: {}\n' : '',
        ].join(''),
      }),
      key: 'p:pnpm:#lockfile',
      edges: ['p:pnpm:x@*', 'p:pnpm:y@*'],
      dependents: ['p:pnpm:x@1.0.0', 'p:pnpm:y@1.0.0'],
    },
    {
      kind: 'yarn-berry',
      files: ({ y, z }) => ({
        'package.json': ROOT(z),
        'yarn.lock': [
          '__metadata:\n  version: 8\n  cacheKey: 10c0\n',
          `\n"root@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "root@workspace:."\n  dependencies:\n    x: "npm:^1.0.0"\n${z ? '    z: "npm:^1.0.0"\n' : ''}  languageName: unknown\n  linkType: soft\n`,
          '\n"x@npm:^1.0.0":\n  version: 1.0.0\n  resolution: "x@npm:1.0.0"\n  dependencies:\n    y: "npm:^1.0.0"\n  peerDependencies:\n    p: "*"\n  checksum: 10c0/x\n  languageName: node\n  linkType: hard\n',
          `\n"y@npm:^1.0.0":\n  version: ${y}\n  resolution: "y@npm:${y}"\n  checksum: 10c0/y${y}\n  languageName: node\n  linkType: hard\n`,
          z ? '\n"z@npm:^1.0.0":\n  version: 1.0.0\n  resolution: "z@npm:1.0.0"\n  checksum: 10c0/z\n  languageName: node\n  linkType: hard\n' : '',
        ].join(''),
      }),
      key: 'p:yarn:#lockfile',
      // p is only x's peer: a name node with hash ⊥, which the lockfile node still covers.
      edges: ['p:yarn:p@*', 'p:yarn:x@*', 'p:yarn:y@*'],
      dependents: ['p:yarn:x@npm:1.0.0', 'p:yarn:y@npm:1.0.0'],
    },
    {
      kind: 'yarn-classic',
      files: ({ y, z }) => ({
        'package.json': ROOT(z),
        'yarn.lock': [
          '# yarn lockfile v1\n\n\nx@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/x/-/x-1.0.0.tgz#x"\n  integrity sha512-x\n  dependencies:\n    y "^1.0.0"\n',
          `\ny@^1.0.0:\n  version "${y}"\n  resolved "https://registry.yarnpkg.com/y/-/y-${y}.tgz#y"\n  integrity sha512-y${y}\n`,
          z ? '\nz@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/z/-/z-1.0.0.tgz#z"\n  integrity sha512-z\n' : '',
        ].join(''),
      }),
      key: 'p:yarn:#lockfile',
      dependents: ['p:yarn:x@1.0.0', 'p:yarn:y@1.0.0'],
      edges: ['p:yarn:x@*', 'p:yarn:y@*'],
    },
  ];
  const read = (files: Record<string, string>): Lockfile => {
    const state = readLockfile(fakeRepo(files).vfs);
    if (state.kind !== 'parsed') {
      throw new Error(`expected a parsed lockfile, got ${state.kind}`);
    }
    return state.lockfile;
  };
  const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
  const BASE: Shape = { y: '1.0.0', z: false };

  describe.each(CASES)('$kind', ({ kind, files, key, edges, dependents }) => {
    const lock = read(files(BASE));

    it('is a node whose edges go to every name node, or for npm every install location', () => {
      expect(lock.kind).toBe(kind);
      expect(lock.dependencies(key)).toEqual(edges);
      for (const edge of edges) {
        expect(lock.nodes.has(edge), edge).toBe(true);
      }
    });

    it('has a hash that covers its edges', () => {
      expect(lock.nodes.get(key)).toBe(sha256(canonicalJson(edges)));
      expect(lock.hash(key)).toBe(lock.nodes.get(key));
    });

    it('is a dependency of every entry, or for npm every install location, and of nothing else', () => {
      for (const dependent of dependents) {
        expect(lock.dependencies(dependent), dependent).toContain(key);
      }
      const others = [...lock.nodes.keys()].filter((other) => !dependents.includes(other));
      for (const other of others) {
        expect(lock.dependencies(other), other).not.toContain(key);
      }
    });

    it('changes hash when a name appears, and not when a copy of a known name is bumped', () => {
      const bumped = read(files({ ...BASE, y: '1.1.0' }));
      const grown = read(files({ ...BASE, z: true }));
      expect(bumped.hash(key)).toBe(lock.hash(key));
      expect(diffLockfiles(lock, bumped).changed.length + diffLockfiles(lock, bumped).added.length).toBeGreaterThan(0);
      expect(grown.hash(key)).not.toBe(lock.hash(key));
      expect(diffLockfiles(lock, grown).changed).toContain(key);
    });
  });
});
