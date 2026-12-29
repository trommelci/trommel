import { describe, expect, it } from 'vitest';

import { PairResolver, readLockfile, type CauseKind } from '../../src/graph/static.ts';
import { nestedProjects } from '../../src/lockfile/nested.ts';
import type { ObservedResolution } from '../../src/record/evidence.ts';
import type { MappingContext } from '../../src/record/map-path.ts';
import {
  clearedCauses,
  isCleared,
  judgeResolutions,
  unexplainedLoads,
  type ClearingInput,
  type Judged,
} from '../../src/record/resolution.ts';
import { fakeRepo } from '../graph/fake-repo.ts';

const LOCK = JSON.stringify({
  name: 'repo',
  lockfileVersion: 3,
  packages: {
    '': { name: 'repo', dependencies: { lodash: '^4.17.21' } },
    'node_modules/lodash': { version: '4.17.21', integrity: 'sha512-lodash' },
  },
});

function makeEnv(extraFiles: Record<string, string> = {}) {
  const repo = fakeRepo({
    'package-lock.json': LOCK,
    'src/a.ts': "import './b';\n",
    'src/b.ts': 'export const b = 1;\n',
    ...extraFiles,
  });
  const lockfile = readLockfile(repo.vfs);
  const ctx: MappingContext = {
    root: '/repo',
    index: repo.index,
    lockfile,
    nested: nestedProjects(repo.vfs.files(), []),
    bookkeeping: [],
  };
  const pairs = new PairResolver(repo);
  return { repo, ctx, pairs };
}

describe('judgeResolutions', () => {
  it('agrees when the target is a static target', () => {
    const { ctx, pairs } = makeEnv();
    const judged = judgeResolutions(
      [{ importer: '/repo/src/a.ts', specifier: './b', target: '/repo/src/b.ts', via: 'vite' }],
      pairs,
      ctx,
    );
    expect(judged.differ.size).toBe(0);
    expect(judged.agree.get('src/a.ts')).toHaveLength(1);
    expect(judged.agree.get('src/a.ts')![0]!.targets).toEqual(['src/b.ts']);
    expect(judged.targets).toEqual(new Set(['src/b.ts']));
  });

  it('judges the absolute path of a repository file as a relative one', () => {
    const { ctx, pairs } = makeEnv({ 'src/i.svg': '<svg/>' });
    const judge = (specifier: string, target: string | null) =>
      judgeResolutions([{ importer: '/repo/src/i.svg', specifier, target, via: 'vite' }], pairs, ctx);
    expect(judge('/repo/src/i.svg', '/repo/src/i.svg').agree.get('src/i.svg')![0]!.targets).toEqual(['src/i.svg']);
    expect(judge('/repo/src/i.svg?raw', '/repo/src/i.svg?raw').differ.size).toBe(0);
    expect(judge('/repo/package-lock.json', '/repo/package-lock.json').differ.size).toBe(0);
    // It resolved to another file, to nothing, or S does not hold it.
    expect(judge('/repo/src/i.svg', '/repo/src/b.ts').differ.size).toBe(1);
    expect(judge('/repo/src/i.svg', null).differ.size).toBe(1);
    expect(judge('/repo/src/gone.svg', '/repo/src/gone.svg').differ.size).toBe(1);
    expect(judge('/elsewhere/i.svg', '/elsewhere/i.svg').differ.size).toBe(1);
  });

  it('judges an absolute path without its extension as a relative one, as an alias writes it', () => {
    const { ctx, pairs } = makeEnv({ 'src/deep/c.ts': '', 'src/dir/index.ts': '' });
    const judge = (specifier: string, target: string | null) =>
      judgeResolutions([{ importer: '/repo/src/a.ts', specifier, target, via: 'vite' }], pairs, ctx);
    const judged = judge('/repo/src/deep/c', '/repo/src/deep/c.ts');
    expect(judged.differ.size).toBe(0);
    // A file that would be tried before it counts, as for `./deep/c`.
    expect(judged.agree.get('src/a.ts')![0]!.nodes).toEqual(pairs.resolve('src/a.ts', './deep/c', 'static').nodes);
    expect(judge('/repo/src/dir', '/repo/src/dir/index.ts').differ.size).toBe(0);
    expect(judge('/repo/src/deep/c', '/repo/src/b.ts').differ.size).toBe(1);
    expect(judge('/repo/src/deep/c', null).differ.size).toBe(1);
  });

  it('a Node module that Vite answers for in a browser depends on no package having its name', () => {
    const { ctx, pairs } = makeEnv();
    const judge = (specifier: string, target: string, inside = ctx) =>
      judgeResolutions([{ importer: '/repo/src/a.ts', specifier, target, via: 'vite' }], pairs, inside);
    const judged = judge('util', '__vite-browser-external:util');
    expect(judged.differ.size).toBe(0);
    expect(judged.agree.get('src/a.ts')![0]!.nodes).toMatchObject({ 'p:npm:node_modules/util': null });
    expect(judge('node:util', '__vite-browser-external:node:util').differ.size).toBe(0);
    // Vitest 5 sees both the module's name and Vite's answer, in either order.
    const seen = ['util', '__vite-browser-external:util'].map((target) => ({ importer: '/repo/src/a.ts', specifier: 'util', target, via: 'vite' as const }));
    for (const pair of [seen, seen.toReversed()]) {
      expect(judgeResolutions(pair, pairs, ctx).agree.get('src/a.ts')!.some(({ nodes }) => 'p:npm:node_modules/util' in nodes)).toBe(true);
    }
    // A `browser` field of a package.json, which the resolver does not read this way, or a name of no Node module.
    expect(judge('util', '__vite-browser-external').differ.size).toBe(1);
    expect(judge('./b', '__vite-browser-external:./b').differ.size).toBe(1);
    // A package of the repository, or one of a nested project, may have the name.
    const named = makeEnv({ 'package.json': '{"workspaces":["packages/*"]}', 'packages/util/package.json': '{"name":"util"}', 'packages/util/index.js': '' });
    expect(
      judgeResolutions([{ importer: '/repo/src/a.ts', specifier: 'util', target: '__vite-browser-external:util', via: 'vite' }], named.pairs, named.ctx).differ.size,
    ).toBe(1);
  });

  it('leaves out the helper that Vite imports for a computed import', () => {
    const { ctx, pairs } = makeEnv();
    const id = '\0vite/dynamic-import-helper.js';
    const judged = judgeResolutions([{ importer: '/repo/src/a.ts', specifier: id, target: id, via: 'vite' }], pairs, ctx);
    expect([judged.differ.size, judged.agree.size, judged.unattributed]).toEqual([0, 0, []]);
  });

  it('agrees on a package by name', () => {
    const { ctx, pairs } = makeEnv();
    const judged = judgeResolutions(
      [{ importer: '/repo/src/a.ts', specifier: 'lodash', target: '/repo/node_modules/lodash/lodash.js', via: 'vite' }],
      pairs,
      ctx,
    );
    expect(judged.differ.size).toBe(0);
    expect(judged.agree.get('src/a.ts')).toHaveLength(1);
    expect(judged.agree.get('src/a.ts')![0]!.packages).toEqual(['lodash']);
    expect(judged.targets).toEqual(new Set());
  });

  it('agrees when both are builtins, and when both fail', () => {
    const { ctx, pairs } = makeEnv();
    const judged = judgeResolutions(
      [
        { importer: '/repo/src/a.ts', specifier: 'node:fs', target: 'node:fs', via: 'vite' },
        { importer: '/repo/src/a.ts', specifier: 'data:text/javascript,1', target: null, via: 'vite' },
      ],
      pairs,
      ctx,
    );
    expect(judged.differ.size).toBe(0);
    expect(judged.agree.get('src/a.ts')).toHaveLength(2);

    // An unresolved literal specifier raises an uncertainty cause in PairResolver, so under DECISIONS 64 item 7 it differs.
    const unresolved = judgeResolutions(
      [{ importer: '/repo/src/a.ts', specifier: './missing', target: null, via: 'vite' }],
      pairs,
      ctx,
    );
    expect(unresolved.agree.size).toBe(0);
    expect(unresolved.differ.get('src/a.ts')).toEqual([
      { importer: '/repo/src/a.ts', specifier: './missing', target: null, via: 'vite' },
    ]);
  });

  it('differs when Vite found what the static resolver did not', () => {
    const { ctx, pairs } = makeEnv();
    const pair: ObservedResolution = {
      importer: '/repo/src/a.ts',
      specifier: '@/b',
      target: '/repo/src/b.ts',
      via: 'vite',
    };
    const judged = judgeResolutions([pair], pairs, ctx);
    expect(judged.agree.size).toBe(0);
    expect(judged.differ.get('src/a.ts')).toEqual([pair]);
    expect(judged.targets).toEqual(new Set(['src/b.ts']));
  });

  it("clears nothing when a pair's importer cannot be mapped", () => {
    const { ctx, pairs } = makeEnv();
    const pair: ObservedResolution = { importer: 'src/dyn.ts', specifier: './b', target: '/repo/src/b.ts', via: 'vite' };
    const judged = judgeResolutions([pair], pairs, ctx);
    expect(judged.unattributed).toEqual([pair]);
    const input: ClearingInput = {
      uncertain: { 'u:src/dyn.ts': ['c1'] },
      causeKinds: { 'u:src/dyn.ts': ['non-literal'] },
      ran: new Set(['src/dyn.ts']),
      transformed: new Set(['src/dyn.ts']),
      judged,
      enabled: true,
    };
    expect(clearedCauses(['u:src/dyn.ts'], input)).toEqual([]);
    expect(clearedCauses(['u:src/dyn.ts'], { ...input, judged: { ...judged, unattributed: [] } })).toEqual([
      ['u:src/dyn.ts', 'c1'],
    ]);
  });

  it('judges a pair whose importer is given through a pnpm workspace link', () => {
    const pnpm = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      '      foo:',
      '        specifier: workspace:*',
      '        version: link:packages/foo',
      '  packages/foo: {}',
      '',
    ].join('\n');
    const repo = fakeRepo({
      'package.json': '{"name":"r"}',
      'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
      'pnpm-lock.yaml': pnpm,
      'packages/foo/package.json': '{"name":"foo"}',
      'packages/foo/index.ts': 'export const load = (n: string) => import(n);\n',
      'packages/foo/x.ts': '',
    });
    const ctx: MappingContext = {
      root: '/repo',
      index: repo.index,
      lockfile: readLockfile(repo.vfs),
      nested: nestedProjects(repo.vfs.files(), []),
      bookkeeping: [],
    };
    const pair: ObservedResolution = {
      importer: '/repo/node_modules/foo/index.ts',
      specifier: './x',
      target: '/repo/packages/foo/y.ts',
      via: 'vite',
    };
    const judged = judgeResolutions([pair], new PairResolver(repo), ctx);
    expect(judged.differ.get('packages/foo/index.ts')).toEqual([pair]);
    expect(judged.unattributed).toEqual([]);
    const cleared = clearedCauses(['u:packages/foo/index.ts'], {
      uncertain: { 'u:packages/foo/index.ts': ['c1'] },
      causeKinds: { 'u:packages/foo/index.ts': ['non-literal'] },
      ran: new Set(['packages/foo/index.ts']),
      transformed: new Set(['packages/foo/index.ts']),
      judged,
      enabled: true,
    });
    expect(cleared).toEqual([]);
  });

  it('an absolute importer in an unowned package or bookkeeping is skipped, not unattributed', () => {
    const { ctx, pairs } = makeEnv();
    const withBookkeeping: MappingContext = { ...ctx, bookkeeping: ['/repo/node_modules/.vite'] };
    for (const importer of [
      '/repo/node_modules/nobody/x.js',
      '/repo/node_modules/.vite/vitest/deps/chunk.js',
      '/repo/tools/x/node_modules/foo/y.js',
    ]) {
      const pair: ObservedResolution = { importer, specifier: './y', target: '/repo/src/b.ts', via: 'vite' };
      const judged = judgeResolutions([pair], pairs, withBookkeeping);
      expect(judged.unattributed, importer).toEqual([]);
      expect(judged.agree.size, importer).toBe(0);
      expect(judged.differ.size, importer).toBe(0);
    }
  });

  it('a virtual importer is skipped', () => {
    const { ctx, pairs } = makeEnv();
    for (const importer of ['\0virtual:x', '/@id/__x00__virtual:x', '/@id/virtual:x']) {
      const pair: ObservedResolution = { importer, specifier: './y', target: '/repo/src/b.ts', via: 'vite' };
      const judged = judgeResolutions([pair], pairs, ctx);
      expect(judged.unattributed, importer).toEqual([]);
      expect(judged.agree.size + judged.differ.size, importer).toBe(0);
    }
  });

  it('a /@fs/ importer is unattributed', () => {
    const { ctx, pairs } = makeEnv();
    const pair: ObservedResolution = { importer: '/@fs/repo/src/a.ts', specifier: './b', target: '/repo/src/b.ts', via: 'vite' };
    const judged = judgeResolutions([pair], pairs, ctx);
    expect(judged.unattributed).toEqual([pair]);
    expect(judged.agree.size + judged.differ.size).toBe(0);
  });

  it('differs on a virtual target', () => {
    const { ctx, pairs } = makeEnv();
    const pair: ObservedResolution = {
      importer: '/repo/src/a.ts',
      specifier: 'virtual:x',
      target: '\0virtual:x',
      via: 'vite',
    };
    const judged = judgeResolutions([pair], pairs, ctx);
    expect(judged.agree.size).toBe(0);
    expect(judged.differ.get('src/a.ts')).toEqual([pair]);
  });

  it("differs when the map's own resolution is uncertain", () => {
    const { ctx, pairs } = makeEnv();
    const pair: ObservedResolution = {
      importer: '/repo/src/a.ts',
      specifier: 'left-pad',
      target: '/repo/node_modules/left-pad/index.js',
      via: 'vite',
    };
    const judged = judgeResolutions([pair], pairs, ctx);
    expect(judged.agree.size).toBe(0);
    expect(judged.differ.get('src/a.ts')).toEqual([pair]);

    const unreadable = makeEnv({
      'tsconfig.json': JSON.stringify({ extends: '@company/tsconfig-base' }),
    });
    const uncertainPair: ObservedResolution = {
      importer: '/repo/src/a.ts',
      specifier: 'lodash',
      target: '/repo/node_modules/lodash/index.js',
      via: 'vite',
    };
    const judgedUncertain = judgeResolutions([uncertainPair], unreadable.pairs, unreadable.ctx);
    expect(judgedUncertain.agree.size).toBe(0);
    expect(judgedUncertain.differ.get('src/a.ts')).toEqual([uncertainPair]);
  });

  it('skips importers outside the repository or in node_modules', () => {
    const { ctx, pairs } = makeEnv();
    const judged = judgeResolutions(
      [
        { importer: '/elsewhere/x.ts', specifier: './y', target: '/repo/src/b.ts', via: 'vite' },
        { importer: '/repo/node_modules/lodash/index.js', specifier: './fp', target: '/repo/src/b.ts', via: 'require' },
      ],
      pairs,
      ctx,
    );
    expect(judged.agree.size).toBe(0);
    expect(judged.differ.size).toBe(0);
    expect(judged.targets.size).toBe(0);
  });

  it('leaves out a path outside the repository that Node was given, and judges one that led back into it', () => {
    const { ctx, pairs } = makeEnv();
    const judge = (specifier: string, target: string | null, via: 'require' | 'import' | 'vite') =>
      judgeResolutions([{ importer: '/repo/src/a.ts', specifier, target, via }], pairs, ctx);
    for (const { agree, differ } of [
      judge('/tmp/x-1/a.cjs', '/tmp/x-1/a.cjs', 'require'),
      judge('file:///tmp/x-1/a.mjs', '/tmp/x-1/a.mjs', 'import'),
      judge('file:///tmp/x-1/a.yaml', '/tmp/x-1/a.yaml', 'import'),
    ]) {
      expect([agree.size, differ.size]).toEqual([0, 0]);
    }
    // A link outside that leads into the repository, a name that leads out of it, a path that is not there, and one
    // that Vite looks for below its root first.
    expect(judge('/tmp/link/b.ts', '/repo/src/b.ts', 'require').differ.size).toBe(1);
    expect(judge('lib', '/elsewhere/lib/index.js', 'require').differ.size).toBe(1);
    expect(judge('/tmp/x-1/gone.cjs', null, 'require').differ.size).toBe(1);
    expect(judge('/tmp/x-1/a.cjs', '/tmp/x-1/a.cjs', 'vite').differ.size).toBe(1);
  });

  it('judges an import only where it found a file that Node cannot load', () => {
    const { ctx, pairs } = makeEnv({
      'package.json': '{"name":"repo","workspaces":["packages/*"]}',
      'packages/lib/package.json': '{"name":"lib","exports":{"./data":"./a.yaml"}}',
      'packages/lib/a.yaml': '',
    });
    const judge = (specifier: string, target: string | null) =>
      judgeResolutions([{ importer: '/repo/src/a.ts', specifier, target, via: 'import' }], pairs, ctx);
    expect(judge('lib/data', '/repo/packages/lib/a.yaml').agree.get('src/a.ts')![0]!.targets).toEqual(['packages/lib/a.yaml']);
    for (const { agree, differ } of [judge('/repo/src/b.ts', '/repo/src/b.ts'), judge('lib/gone', null)]) {
      expect([agree.size, differ.size]).toEqual([0, 0]);
    }
  });

  it('judges an absolute path into a folder whose name starts with a dot', () => {
    const { ctx, pairs } = makeEnv({ 'setup.ts': '', '.storybook/preview.ts': '' });
    const judged = judgeResolutions(
      [{ importer: '/repo/setup.ts', specifier: '/repo/.storybook/preview', target: '/repo/.storybook/preview.ts', via: 'vite' }],
      pairs,
      ctx,
    );
    expect(judged.differ.size).toBe(0);
  });

  it('agrees on a file behind a declared alias, although no package has its name', () => {
    const { repo, ctx } = makeEnv({ 'src/deep/c.js': '' });
    const pairs = new PairResolver({ ...repo, aliases: [{ find: '@', replacement: './src' }] });
    const judge = (specifier: string, target: string | null) =>
      judgeResolutions([{ importer: '/repo/test/t.test.js', specifier, target, via: 'vite' }], pairs, ctx);
    const judged = judge('@/deep/c', '/repo/src/deep/c.js');
    expect(judged.differ.size).toBe(0);
    expect(judged.agree.get('test/t.test.js')![0]!.targets).toEqual(['src/deep/c.js']);
    // The alias leads to no file: what the name may be is still unknown.
    expect(judge('@/gone', null).differ.size).toBe(1);
    expect(judge('left-pad', null).differ.size).toBe(1);
  });

  it("holds the files that Vite would have taken first by the project's own extensions", () => {
    const { ctx, pairs } = makeEnv({ 'src/deep/c.js': '', 'src/dir/index.js': '', 'src/deep/c.json': '' });
    const nodesOf = (specifier: string, target: string, extensions?: readonly string[]) => {
      const judged = judgeResolutions([{ importer: '/repo/src/a.ts', specifier, target, via: 'vite' }], pairs, ctx, extensions);
      expect(judged.differ.size).toBe(0);
      const [pair] = judged.agree.get('src/a.ts')!;
      const held = Object.keys(pair!.edges['f:src/a.ts']!);
      return Object.entries(pair!.nodes).flatMap(([node, hash]) => (hash === null && held.includes(node) ? [node] : []));
    };
    const own = ['.web.js', '.js', '.json'];
    expect(nodesOf('./deep/c', '/repo/src/deep/c.js')).not.toContain('f:src/deep/c.web.js');
    expect(nodesOf('./deep/c', '/repo/src/deep/c.js', own)).toContain('f:src/deep/c.web.js');
    // One that is there comes later in the list, or Vite would have taken it.
    expect(nodesOf('./deep/c', '/repo/src/deep/c.js', own)).not.toContain('f:src/deep/c.json');
    expect(nodesOf('./dir', '/repo/src/dir/index.js', own)).toEqual(expect.arrayContaining(['f:src/dir.web.js', 'f:src/dir/index.web.js']));
  });

  it('uses require resolution rules when via is require', () => {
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
      'src/a.ts': '',
    });
    const ctx: MappingContext = {
      root: '/repo',
      index: repo.index,
      lockfile: readLockfile(repo.vfs),
      nested: nestedProjects(repo.vfs.files(), []),
      bookkeeping: [],
    };
    const judged = judgeResolutions(
      [{ importer: '/repo/src/a.ts', specifier: 'lib', target: '/repo/packages/lib/cjs.cjs', via: 'require' }],
      new PairResolver(repo),
      ctx,
    );
    expect(judged.differ.size).toBe(0);
    expect(judged.agree.get('src/a.ts')![0]!.targets).toContain('packages/lib/cjs.cjs');
    expect(judged.targets).toEqual(new Set(['packages/lib/cjs.cjs']));
  });
});

describe('clearedCauses and isCleared', () => {
  const emptyJudged: Judged = {
    agree: new Map(),
    differ: new Map(),
    targets: new Set(),
    unattributed: [],
  };

  function runClearing(opts: {
    key?: string;
    causes?: readonly string[];
    kinds: readonly CauseKind[];
    ran: boolean;
    transformed: boolean;
    hasDiffer: boolean;
    enabled: boolean;
  }) {
    const key = opts.key ?? 'u:src/a.ts';
    const file = key.slice(2);
    const causes = opts.causes ?? opts.kinds.map((_, i) => `c${i + 1}`);
    const uncertain: Record<string, readonly string[]> = { [key]: causes };
    const causeKinds: Record<string, readonly CauseKind[]> = { [key]: opts.kinds };
    const differ = new Map<string, readonly ObservedResolution[]>();
    if (opts.hasDiffer) {
      differ.set(file, [{ importer: `/repo/${file}`, specifier: './x', target: '/repo/src/b.ts', via: 'vite' }]);
    }
    const input: ClearingInput = {
      uncertain,
      causeKinds,
      ran: opts.ran ? new Set([file]) : new Set(),
      transformed: opts.transformed ? new Set([file]) : new Set(),
      judged: { ...emptyJudged, differ },
      enabled: opts.enabled,
    };
    const cleared = clearedCauses([key], input);
    return { cleared, nodeCleared: isCleared(key, cleared, uncertain) };
  }

  it('clears all clearable causes when ran, transformed, no differ, and enabled', () => {
    const res = runClearing({ kinds: ['lexer', 'non-literal'], ran: true, transformed: true, hasDiffer: false, enabled: true });
    expect(res.cleared).toEqual([
      ['u:src/a.ts', 'c1'],
      ['u:src/a.ts', 'c2'],
    ]);
    expect(res.nodeCleared).toBe(true);
  });

  it('clears clearable cause but leaves node uncleared when another cause is not clearable', () => {
    const res = runClearing({ kinds: ['lexer', 'resolution'], ran: true, transformed: true, hasDiffer: false, enabled: true });
    expect(res.cleared).toEqual([['u:src/a.ts', 'c1']]);
    expect(res.nodeCleared).toBe(false);
  });

  it('does not clear a text that a cause which is not clearable shares', () => {
    const res = runClearing({
      kinds: ['non-literal', 'resolution'],
      causes: ['same text', 'same text'],
      ran: true,
      transformed: true,
      hasDiffer: false,
      enabled: true,
    });
    expect(res.cleared).toEqual([]);
    expect(res.nodeCleared).toBe(false);
  });

  it('clears nothing when the file did not run', () => {
    const res = runClearing({ kinds: ['lexer'], ran: false, transformed: true, hasDiffer: false, enabled: true });
    expect(res.cleared).toEqual([]);
    expect(res.nodeCleared).toBe(false);
  });

  it('clears nothing when Vite did not transform the file', () => {
    const res = runClearing({ kinds: ['lexer'], ran: true, transformed: false, hasDiffer: false, enabled: true });
    expect(res.cleared).toEqual([]);
    expect(res.nodeCleared).toBe(false);
  });

  it('clears nothing when an observed resolution differs', () => {
    const res = runClearing({ kinds: ['lexer'], ran: true, transformed: true, hasDiffer: true, enabled: true });
    expect(res.cleared).toEqual([]);
    expect(res.nodeCleared).toBe(false);
  });

  it('clears nothing when clearing is disabled', () => {
    const res = runClearing({ kinds: ['lexer'], ran: true, transformed: true, hasDiffer: false, enabled: false });
    expect(res.cleared).toEqual([]);
    expect(res.nodeCleared).toBe(false);
  });

  it('never clears stylesheet causes', () => {
    const res = runClearing({ kinds: ['stylesheet'], ran: true, transformed: true, hasDiffer: false, enabled: true });
    expect(res.cleared).toEqual([]);
    expect(res.nodeCleared).toBe(false);
  });

  it('clears unlexed causes for a transformed non-JS module', () => {
    const res = runClearing({
      key: 'u:src/C.vue',
      causes: ['not lexed'],
      kinds: ['unlexed'],
      ran: true,
      transformed: true,
      hasDiffer: false,
      enabled: true,
    });
    expect(res.cleared).toEqual([['u:src/C.vue', 'not lexed']]);
    expect(res.nodeCleared).toBe(true);
  });
});

describe('unexplainedLoads', () => {
  it('explains a loaded file', () => {
    expect(unexplainedLoads(new Set(['src/a.ts', 'src/x.ts']), new Set(['src/a.ts']))).toEqual(['src/x.ts']);
  });
});
