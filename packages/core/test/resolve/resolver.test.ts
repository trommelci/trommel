import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../../src/canonical-json.ts';
import type { ImportKind } from '../../src/lex/ts.ts';
import { matchGlobs } from '../../src/resolve/glob.ts';
import { exportsTargets, globKey, MemoryVfs, Resolver, type Resolution } from '../../src/resolve/resolver.ts';

const globDigest = (patterns: readonly string[]) => createHash('sha256').update(canonicalJson(patterns)).digest('hex');

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'resolve');

interface Case {
  from: string;
  specifier: string | null;
  kind?: ImportKind;
  patterns?: string[] | null;
  expect: {
    kind: Resolution['kind'];
    targets: string[];
    packageName?: string;
    reason?: string;
    absentIncludes?: string[];
    absentExcludes?: string[];
    dirsIncludes?: string[];
    configsIncludes?: string[];
    globs?: { key: string; matches: string[] }[];
  };
}

function loadRepo(name: string): MemoryVfs {
  const dir = join(FIXTURES, name);
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const full = join(entry.parentPath, entry.name);
    const path = relative(dir, full).split(sep).join('/');
    if (entry.isFile() && path !== '_expected.json' && path !== '_symlinks.json') {
      files[path] = readFileSync(full, 'utf8');
    }
  }
  const symlinksPath = join(dir, '_symlinks.json');
  const symlinks = readdirSync(dir).includes('_symlinks.json') ? (JSON.parse(readFileSync(symlinksPath, 'utf8')) as Record<string, string>) : {};
  return new MemoryVfs(files, symlinks);
}

describe('resolver fixture repositories', () => {
  const repos = readdirSync(FIXTURES);
  it('has the five fixture repositories', () => {
    expect(repos.sort()).toEqual(['misc', 'relative', 'tsconfig-paths', 'workspaces-npm', 'workspaces-pnpm']);
  });

  for (const repo of repos) {
    const cases = JSON.parse(readFileSync(join(FIXTURES, repo, '_expected.json'), 'utf8')) as Case[];
    describe(repo, () => {
      const resolver = new Resolver(loadRepo(repo));
      it.each(cases.map((c) => [`${c.kind ?? 'static'} ${String(c.specifier ?? c.patterns)} from ${c.from}`, c] as const))('%s', (_label, c) => {
        const result = resolver.resolve({ from: c.from, specifier: c.specifier, kind: c.kind ?? 'static', patterns: c.patterns ?? null });
        const e = c.expect;
        expect(result.kind).toBe(e.kind);
        expect(result.targets).toEqual(e.targets);
        if (e.packageName !== undefined) expect(result.packageName).toBe(e.packageName);
        if (e.reason !== undefined) expect(result.reason).toBe(e.reason);
        for (const path of e.absentIncludes ?? []) expect(result.absent).toContain(path);
        for (const path of e.absentExcludes ?? []) expect(result.absent).not.toContain(path);
        for (const path of e.dirsIncludes ?? []) expect(result.dirs).toContain(path);
        for (const path of e.configsIncludes ?? []) expect(result.configs).toContain(path);
        if (e.globs !== undefined) expect(result.globs).toEqual(e.globs);
      });
    });
  }
});

describe('probe recording', () => {
  it('records every candidate of an extensionless relative import', () => {
    const resolver = new Resolver(new MemoryVfs({ 'src/a.ts': '', 'src/util.ts': '' }));
    const result = resolver.resolve({ from: 'src/a.ts', specifier: './util', kind: 'static', patterns: null });
    expect(result.targets).toEqual(['src/util.ts']);
    expect(result.absent).toEqual(
      ['', '.cjs', '.cts', '.js', '.json', '.jsx', '.mjs', '.mts', '.tsx'].map((ext) => `src/util${ext}`).sort(),
    );
    expect(result.dirs).toEqual(['src/util']);
  });
});

// Resolution hubs (ADR-0003): evidence that depends only on one path (`r:`) or one directory's
// config chain (`c:`), recorded once and shared by every importer.
describe('resolution hubs', () => {
  const EXTS = ['.cjs', '.cts', '.js', '.json', '.jsx', '.mjs', '.mts', '.ts', '.tsx'];
  const none = { targets: [], absent: [], dirs: [], configs: [] };

  it('puts the probes of an extensionless path in one r: hub that every importer shares', () => {
    const resolver = new Resolver(new MemoryVfs({ 'src/a.ts': '', 'src/c.ts': '', 'src/util.ts': '' }));
    const a = resolver.resolve({ from: 'src/a.ts', specifier: './util', kind: 'static' });
    const c = resolver.resolve({ from: 'src/c.ts', specifier: './util', kind: 'static' });
    for (const result of [a, c]) {
      expect(result.hubs).toEqual(['r:src/util']);
      expect(result.direct).toEqual(none);
      expect(result.targets).toEqual(['src/util.ts']);
    }
    expect(resolver.hub('r:src/util')).toEqual({
      key: 'r:src/util',
      targets: ['src/util.ts'],
      absent: ['src/util', ...EXTS.filter((ext) => ext !== '.ts').map((ext) => `src/util${ext}`)].sort(),
      dirs: ['src/util'],
      configs: [],
      hubs: [],
    });
  });

  it('gives a package directory one hub with its package.json, and a sub-hub per entry it tries', () => {
    const resolver = new Resolver(new MemoryVfs({ 'lib/pkg/package.json': '{"main":"main.js"}', 'lib/pkg/main.js': '', 'x.ts': '' }));
    const result = resolver.resolve({ from: 'x.ts', specifier: './lib/pkg', kind: 'static' });
    expect(result).toMatchObject({ kind: 'file', targets: ['lib/pkg/main.js'], hubs: ['r:lib/pkg'], direct: none });
    expect(resolver.hub('r:lib/pkg')).toEqual({
      key: 'r:lib/pkg',
      targets: [],
      absent: EXTS.map((ext) => `lib/pkg${ext}`),
      dirs: ['lib/pkg'],
      configs: ['lib/pkg/package.json'],
      hubs: ['r:lib/pkg/index', 'r:lib/pkg/main.js'],
    });
    expect(resolver.hub('r:lib/pkg/main.js')).toEqual({ key: 'r:lib/pkg/main.js', ...none, targets: ['lib/pkg/main.js'], hubs: [] });
  });

  it("records a directory's config chain as one c: hub, the evidence of fileConfigs", () => {
    const resolver = new Resolver(
      new MemoryVfs({ 'package.json': '{}', 'a/tsconfig.json': '{ "extends": "../tsconfig.base" }', 'tsconfig.base.json': '{}', 'a/b/f.ts': '', 'a/b/g.ts': '' }),
    );
    expect(resolver.hub('c:a/b')).toEqual({
      key: 'c:a/b',
      targets: [],
      absent: ['a/b/package.json', 'a/b/tsconfig.json', 'a/package.json', 'tsconfig.base'],
      dirs: [],
      configs: ['a/tsconfig.json', 'package.json', 'tsconfig.base.json'],
      hubs: [],
    });
    expect(resolver.fileConfigs('a/b/g.ts')).toEqual({ configs: resolver.hub('c:a/b').configs, absent: resolver.hub('c:a/b').absent });
  });

  it('marks a hub uncertain when it reads a config it cannot parse', () => {
    const resolver = new Resolver(new MemoryVfs({ 'tsconfig.json': '{', 'src/a.ts': '', 'src/p/package.json': 'not json' }));
    expect(resolver.hub('c:src').uncertain).toBe(true);
    expect(resolver.hub('r:src/p')).toMatchObject({ reason: 'invalid package.json', uncertain: true });
    expect(resolver.resolve({ from: 'src/a.ts', specifier: './p', kind: 'static' })).toMatchObject({ kind: 'unresolved', uncertain: true });
  });

  it('makes a bare import uncertain when its tsconfig cannot be read, and a leading-slash path not', () => {
    const resolver = new Resolver(new MemoryVfs({ 'tsconfig.json': '{', 'src/a.ts': '', 'src/b.ts': '' }));
    expect(resolver.resolve({ from: 'src/a.ts', specifier: 'lodash', kind: 'static' }).uncertain).toBe(true);
    expect(resolver.resolve({ from: 'src/a.ts', specifier: '/src/b.ts', kind: 'static' })).toMatchObject({ kind: 'file', targets: ['src/b.ts'] });
    expect(resolver.resolve({ from: 'src/a.ts', specifier: '/src/b.ts', kind: 'static' }).uncertain).toBeUndefined();
  });

  // Review finding L3: these resolve against the importer's package root, so the lookup of that
  // root is evidence too. Before, only the file's own config edges happened to cover it.
  it.each([
    ['a leading-slash path', { specifier: '/x.ts', kind: 'static' }],
    ['a bare package, through its root mocks', { specifier: 'lodash', kind: 'static' }],
    ['a subpath import', { specifier: '#x', kind: 'static' }],
    ['a leading-slash glob', { specifier: null, kind: 'glob', patterns: ['/*.ts'] }],
  ] as const)('records the package root lookup that %s resolves against', (_name, request) => {
    const resolver = new Resolver(new MemoryVfs({ 'package.json': '{}', 'a/package.json': '{"imports":{"#x":"./x.ts"}}', 'a/x.ts': '', 'a/b/f.ts': '' }));
    const result = resolver.resolve({ from: 'a/b/f.ts', ...request });
    expect(result.hubs).toContain('c:a/b');
    expect(result.configs).toContain('a/package.json');
    expect(result.absent).toContain('a/b/package.json');
  });

  it('makes a cycle of package entries uncertain instead of looping', () => {
    const resolver = new Resolver(new MemoryVfs({ 'p/package.json': '{"main":"sub"}', 'p/sub/package.json': '{"main":".."}', 'x.ts': '' }));
    const result = resolver.resolve({ from: 'x.ts', specifier: './p', kind: 'static' });
    expect(result).toMatchObject({ hubs: ['r:p'], uncertain: true });
    expect(resolver.hub('r:p/sub').hubs).toContain('r:p');
  });

  it('refuses a key that names no hub', () => {
    expect(() => new Resolver(new MemoryVfs({})).hub('f:x')).toThrow(/not a hub/);
  });
});

describe('exportsTargets', () => {
  it.each([
    ['string sugar', './index.js', '.', ['./index.js']],
    ['array fallbacks are a union', ['./a.js', './b.js'], '.', ['./a.js', './b.js']],
    ['conditions are a union, types excluded', { '.': { types: './i.d.ts', node: { import: './n.mjs', require: './n.cjs' }, default: './d.js' } }, '.', ['./n.mjs', './n.cjs', './d.js']],
    ['the most specific pattern wins', { './features/*.js': './src/*.js', './features/private-internal/*': null }, './features/private-internal/x', []],
    ['a pattern substitutes every star', { './x/*': { import: './esm/*.mjs', require: './cjs/*.cjs' } }, './x/a/b', ['./esm/a/b.mjs', './cjs/a/b.cjs']],
  ] as const)('%s', (_name, exports, subpath, expected) => {
    expect(exportsTargets(exports, subpath)).toEqual(expected);
  });

  it('returns null when nothing matches', () => {
    expect(exportsTargets({ '.': './i.js' }, './other')).toBeNull();
  });
});

// `new URL(spec, import.meta.url)`: an asset next to the module, or a directory whose files the
// code may read. A directory depends on everything below it, as a glob, so files that appear count.
describe('new URL(…, import.meta.url)', () => {
  const resolver = new Resolver(
    new MemoryVfs(
      {
        'src/a.ts': '',
        'src/logo.svg': '',
        'src/fixtures/one.json': '',
        'src/fixtures/deep/two.json': '',
        'app/[slug]/page.ts': '',
        'app/s/page.ts': '',
        'real/data.json': '',
        'top.ts': '',
      },
      { 'aliases/data.json': '../real/data.json', 'links/dir': '../real', 'links/up': '../../outside' },
    ),
  );
  const url = (from: string, specifier: string) => resolver.resolve({ from, specifier, kind: 'url' });

  it('resolves a file to that file', () => {
    expect(url('src/a.ts', './logo.svg')).toMatchObject({ kind: 'file', targets: ['src/logo.svg'], globs: [] });
  });

  it('resolves a directory to every file below it, recorded as a glob', () => {
    const files = ['src/fixtures/deep/two.json', 'src/fixtures/one.json'];
    for (const specifier of ['./fixtures/', './fixtures', 'fixtures/']) {
      const result = url('src/a.ts', specifier);
      expect(result, specifier).toMatchObject({ kind: 'file', targets: files, globs: [{ key: globDigest(['src/fixtures/**']), matches: files, patterns: ['src/fixtures/**'] }] });
      expect(result.dirs, specifier).toContain('src/fixtures');
      expect(result.reason, specifier).toBeUndefined();
    }
  });

  it("resolves '.' to the module's own directory, itself included", () => {
    expect(url('src/a.ts', '.').targets).toEqual(['src/a.ts', 'src/fixtures/deep/two.json', 'src/fixtures/one.json', 'src/logo.svg']);
  });

  it('resolves the repository root to every file', () => {
    const small = new Resolver(new MemoryVfs({ 'a/b/c.ts': '', 'd.json': '' }));
    const result = small.resolve({ from: 'a/b/c.ts', specifier: '../..', kind: 'url' });
    expect(result).toMatchObject({ kind: 'file', targets: ['a/b/c.ts', 'd.json'], globs: [{ key: globDigest(['**']), matches: ['a/b/c.ts', 'd.json'], patterns: ['**'] }] });
  });

  it('escapes glob characters in the directory name', () => {
    expect(url('app/[slug]/page.ts', '.')).toMatchObject({ targets: ['app/[slug]/page.ts'], globs: [{ key: globDigest(['app/[[]slug]/**']), patterns: ['app/[[]slug]/**'] }] });
  });

  it('follows a symlink below the directory to the file it names', () => {
    expect(url('top.ts', './aliases/').targets).toEqual(['aliases/data.json', 'real/data.json']);
  });

  it('leaves a directory unresolved when a symlink below it leads to a directory or out of the repository', () => {
    expect(url('top.ts', './links/')).toMatchObject({ kind: 'unresolved', reason: 'symlinked directory', targets: [] });
    expect(url('top.ts', '.')).toMatchObject({ kind: 'unresolved', targets: [] });
  });

  it('leaves a missing path, a path outside the repository and a symlinked directory unresolved', () => {
    expect(url('src/a.ts', './nowhere/')).toMatchObject({ kind: 'unresolved', reason: 'not found', absent: ['src/nowhere'], dirs: ['src/nowhere'] });
    expect(url('top.ts', '..')).toMatchObject({ kind: 'unresolved', reason: 'outside repository' });
    expect(url('top.ts', './links/dir/')).toMatchObject({ kind: 'unresolved', reason: 'symlinked directory' });
  });
});

// The resolver's soundness: a result may only depend on what it recorded. Adding a file that is
// not a probed path, a config, or under a probed directory, or removing a file that is not a
// target or config, must leave the result unchanged.
describe('evidence completeness (property)', () => {
  const DIRS = ['', 'a', 'a/b', 'a/x'];
  const NAMES = ['x', 'index', 'util'];
  const EXTS = ['', '.ts', '.js', '.json', '.mjs'];
  // package.json files move the importer's package root, which a leading-slash path and the root
  // mocks of a bare import resolve against (review finding L3).
  const UNIVERSE = [
    ...DIRS.flatMap((dir) => NAMES.flatMap((name) => EXTS.map((ext) => (dir === '' ? `${name}${ext}` : `${dir}/${name}${ext}`)))),
    ...DIRS.map((dir) => (dir === '' ? 'package.json' : `${dir}/package.json`)),
  ].filter((path) => !DIRS.includes(path));
  const SPECIFIERS = ['./x', './x.js', '../x', '../x.ts', './index', '..', '.', '../b', '../../x', '/x', '/x.ts', '/a/x', './util', '../x/util', './x/index', '../..', '../x/', './util/'];
  const IMPORTER = 'a/b/f.ts';
  const contentOf = (path: string) => (path.endsWith('package.json') ? '{}' : '');

  const covered = (result: Resolution, path: string): boolean =>
    result.targets.includes(path) ||
    result.absent.includes(path) ||
    result.configs.includes(path) ||
    result.dirs.some((dir) => path === dir || path.startsWith(`${dir}/`) || dir.startsWith(`${path}/`)) ||
    result.globs.some((glob) => glob.patterns !== undefined && matchGlobs([path], glob.patterns).length > 0);

  const resolveAs = (files: string[], specifier: string, kind: ImportKind): Resolution =>
    new Resolver(new MemoryVfs(Object.fromEntries([...files, IMPORTER].map((f) => [f, contentOf(f)])))).resolve({
      from: IMPORTER,
      specifier,
      kind,
      patterns: null,
    });

  // Paths that cannot coexist with the file set (a file where a directory is needed) are skipped.
  const coexists = (files: string[], path: string) =>
    !files.some((f) => f.startsWith(`${path}/`) || path.startsWith(`${f}/`)) && path !== IMPORTER && !IMPORTER.startsWith(`${path}/`);

  it.each(['static', 'url'] as const)('adding or removing unrecorded files never changes a %s resolution', (kind) => {
    fc.assert(
      fc.property(fc.subarray(UNIVERSE, { maxLength: 12 }), fc.constantFrom(...SPECIFIERS), (picked, specifier) => {
        const files = picked.filter((path, _i, all) => all.every((other) => other === path || !other.startsWith(`${path}/`)) && coexists([], path));
        const resolve = (set: string[]) => resolveAs(set, specifier, kind);
        const before = resolve(files);
        for (const extra of UNIVERSE) {
          if (!files.includes(extra) && coexists(files, extra) && !covered(before, extra)) {
            const after = resolve([...files, extra]);
            expect({ kind: after.kind, targets: after.targets }, `adding ${extra}`).toEqual({ kind: before.kind, targets: before.targets });
          }
        }
        for (const gone of files) {
          if (!before.targets.includes(gone) && !before.configs.includes(gone) && !covered(before, gone)) {
            const after = resolve(files.filter((f) => f !== gone));
            expect({ kind: after.kind, targets: after.targets }, `removing ${gone}`).toEqual({ kind: before.kind, targets: before.targets });
          }
        }
      }),
      { numRuns: 400 },
    );
  });

  // The map keeps a resolution's evidence as its direct part plus edges to hubs, so the two must
  // add up to exactly what the resolution recorded: nothing lost, nothing invented.
  it.each(['static', 'url', 'mock'] as const)('splits a %s resolution into direct evidence and hubs without losing any', (kind) => {
    const bare = ['lodash', 'x', '#x', '@s/p'];
    fc.assert(
      fc.property(fc.subarray(UNIVERSE, { maxLength: 12 }), fc.constantFrom(...SPECIFIERS, ...bare), (picked, specifier) => {
        const files = picked.filter((path, _i, all) => all.every((other) => other === path || !other.startsWith(`${path}/`)) && coexists([], path));
        const resolver = new Resolver(new MemoryVfs(Object.fromEntries([...files, IMPORTER].map((f) => [f, contentOf(f)]))));
        const result = resolver.resolve({ from: IMPORTER, specifier, kind, patterns: null });
        const sum = { targets: new Set(result.direct.targets), absent: new Set(result.direct.absent), dirs: new Set(result.direct.dirs), configs: new Set(result.direct.configs) };
        const seen = new Set<string>();
        const visit = (key: string): void => {
          if (seen.has(key)) {
            return;
          }
          seen.add(key);
          const hub = resolver.hub(key);
          hub.targets.forEach((p) => sum.targets.add(p));
          hub.absent.forEach((p) => sum.absent.add(p));
          hub.dirs.forEach((p) => sum.dirs.add(p));
          hub.configs.forEach((p) => sum.configs.add(p));
          hub.hubs.forEach(visit);
        };
        result.hubs.forEach(visit);
        const sorted = (set: Set<string>) => [...set].sort();
        expect(sorted(sum.targets)).toEqual(result.targets);
        expect(sorted(sum.absent).filter((p) => !sum.targets.has(p))).toEqual(result.absent);
        expect(sorted(sum.dirs)).toEqual(result.dirs);
        expect(sorted(sum.configs)).toEqual(result.configs);
      }),
      { numRuns: 400 },
    );
  });
});

// A file's own config dependencies: the tsconfig chain that governs it and the nearest
// package.json, whose `type` decides how Node loads it.
describe('packageOf', () => {
  const npm = new Resolver(
    new MemoryVfs({
      'package.json': '{"name":"root","workspaces":["packages/*","!packages/skip"]}',
      'packages/a/package.json': '{"name":"a"}',
      'packages/a/src/x.ts': '',
      'packages/a/test/fixtures/repo/package.json': '{"name":"fixture"}',
      'packages/a/test/fixtures/repo/src/y.ts': '',
      'packages/unnamed/package.json': '{}',
      'packages/skip/package.json': '{"name":"skip"}',
      'packages/nopkg/z.ts': '',
      'bench/package.json': '{"type":"module"}',
      'bench/b.ts': '',
    }),
  );

  it('is the deepest workspace member that holds the path, named or not', () => {
    expect(npm.packageOf('packages/a/src/x.ts')).toBe('packages/a');
    expect(npm.packageOf('packages/a')).toBe('packages/a');
    expect(npm.packageOf('packages/unnamed/index.js')).toBe('packages/unnamed');
  });

  it('ignores a package.json that is not a workspace member, such as a fixture or a type marker', () => {
    expect(npm.packageOf('packages/a/test/fixtures/repo/src/y.ts')).toBe('packages/a');
    expect(npm.packageOf('bench/b.ts')).toBe('');
  });

  it('is the root for excluded members, directories without a package.json and paths outside every member', () => {
    expect(npm.packageOf('packages/skip/s.ts')).toBe('');
    expect(npm.packageOf('packages/nopkg/z.ts')).toBe('');
    expect(npm.packageOf('packages/ab/c.ts')).toBe('');
    expect(npm.packageOf('README.md')).toBe('');
  });

  it('prefers a nested member to the member around it', () => {
    const nested = new Resolver(
      new MemoryVfs({
        'package.json': '{"workspaces":["packages/*","packages/a/plugins/*"]}',
        'packages/a/package.json': '{}',
        'packages/a/plugins/p/package.json': '{}',
      }),
    );
    expect(nested.packageOf('packages/a/plugins/p/x.ts')).toBe('packages/a/plugins/p');
    expect(nested.packageOf('packages/a/plugins/x.ts')).toBe('packages/a');
  });

  it('reads pnpm-workspace.yaml', () => {
    const pnpm = new Resolver(new MemoryVfs({ 'package.json': '{}', 'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n", 'apps/web/package.json': '{}' }));
    expect(pnpm.packageOf('apps/web/src/main.ts')).toBe('apps/web');
  });

  it('is the root for everything when the workspace list cannot be read', () => {
    const broken = new Resolver(new MemoryVfs({ 'package.json': '{"workspaces":', 'packages/a/package.json': '{}' }));
    expect(broken.packageOf('packages/a/x.ts')).toBe('');
  });
});

describe('fileConfigs', () => {
  it('records the tsconfig chain, the nearest package.json and every miss on the way up', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'package.json': '{}',
        'a/tsconfig.json': '{ "extends": "../tsconfig.base" }',
        'tsconfig.base.json': '{}',
        'a/b/f.ts': '',
      }),
    );
    expect(resolver.fileConfigs('a/b/f.ts')).toEqual({
      configs: ['a/tsconfig.json', 'package.json', 'tsconfig.base.json'],
      absent: ['a/b/package.json', 'a/b/tsconfig.json', 'a/package.json', 'tsconfig.base'],
    });
  });

  it('stops at the nearest package.json, even one without a type field', () => {
    const resolver = new Resolver(new MemoryVfs({ 'package.json': '{"type":"module"}', 'a/package.json': '{}', 'a/f.js': '' }));
    expect(resolver.fileConfigs('a/f.js')).toEqual({ configs: ['a/package.json'], absent: ['a/tsconfig.json', 'tsconfig.json'] });
  });

  it('records the root package.json and tsconfig.json as absent when nothing exists', () => {
    expect(new Resolver(new MemoryVfs({ 'f.ts': '' })).fileConfigs('f.ts')).toEqual({ configs: [], absent: ['package.json', 'tsconfig.json'] });
  });

  // Soundness, as for resolve(): the result may only depend on what it recorded.
  describe('evidence completeness (property)', () => {
    const DIRS = ['', 'a', 'a/b'];
    const NAMES = ['package.json', 'tsconfig.json', 'tsconfig.base.json', 'base', 'base.json', 'x.ts'];
    const UNIVERSE = DIRS.flatMap((dir) => NAMES.map((name) => (dir === '' ? name : `${dir}/${name}`)));
    const CONTENTS = ['{}', '{"extends":"./tsconfig.base.json"}', '{"extends":"../tsconfig.json"}', '{"extends":"./base"}', '{"extends":"../base.json"}', '{"extends":["./base.json","../tsconfig.base.json"]}', '{"extends":"@tsconfig/node22"}', 'not json'];
    const IMPORTER = 'a/b/f.ts';
    const configsOf = (files: Record<string, string>) => new Resolver(new MemoryVfs({ ...files, [IMPORTER]: '' })).fileConfigs(IMPORTER);

    it('adding, removing or editing an unrecorded file never changes the result', () => {
      fc.assert(
        fc.property(fc.dictionary(fc.constantFrom(...UNIVERSE), fc.constantFrom(...CONTENTS), { maxKeys: 10 }), fc.constantFrom(...CONTENTS), (files, other) => {
          const before = configsOf(files);
          const recorded = new Set([...before.configs, ...before.absent]);
          for (const path of UNIVERSE) {
            if (!recorded.has(path)) {
              const changed = path in files ? Object.fromEntries(Object.entries(files).filter(([p]) => p !== path)) : { ...files, [path]: other };
              expect(configsOf(changed), `toggling ${path}`).toEqual(before);
            }
          if (path in files && !before.configs.includes(path)) {
              expect(configsOf({ ...files, [path]: other }), `editing ${path}`).toEqual(before);
            }
          }
        }),
        { numRuns: 400 },
      );
    });
  });
});

describe('workspace root mocks (X1)', () => {
  const files = {
    'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
    'packages/lib/package.json': '{"name":"@acme/lib","main":"./src/index.ts"}',
    'packages/lib/src/index.ts': "export const v = 'real';",
    'packages/plain/package.json': '{"name":"plain","main":"./index.ts"}',
    'packages/plain/index.ts': "export const p = 'real';",
    '__mocks__/@acme/lib.ts': "export const v = 'mock';",
    '__mocks__/plain.ts': "export const p = 'mock';",
    'test/mocked.test.ts': '',
  };

  it.each(['mock', 'actual'] as const)('records root __mocks__ when %s targets a scoped workspace package', (kind) => {
    const resolver = new Resolver(new MemoryVfs(files));
    const result = resolver.resolve({ from: 'test/mocked.test.ts', specifier: '@acme/lib', kind });
    expect(result.kind).toBe('file');
    expect(result.targets).toContain('__mocks__/@acme/lib.ts');
    expect(result.targets).toContain('packages/lib/src/index.ts');
    expect(result.dirs).toContain('__mocks__');
    expect(result.dirs).toContain('__mocks__/@acme');
  });

  it('records root __mocks__ when mock targets an unscoped workspace package', () => {
    const resolver = new Resolver(new MemoryVfs(files));
    const result = resolver.resolve({ from: 'test/mocked.test.ts', specifier: 'plain', kind: 'mock' });
    expect(result.targets).toContain('__mocks__/plain.ts');
    expect(result.targets).toContain('packages/plain/index.ts');
  });

  it('does not add root __mocks__ for static imports of a workspace package', () => {
    const resolver = new Resolver(new MemoryVfs(files));
    const result = resolver.resolve({ from: 'test/mocked.test.ts', specifier: '@acme/lib', kind: 'static' });
    expect(result.targets).toEqual(['packages/lib/src/index.ts']);
    expect(result.dirs).not.toContain('__mocks__');
  });
});

describe('object browser field (F4)', () => {
  it('resolves bare workspace imports and relative imports inside the package', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'packages/lib/package.json': JSON.stringify({
          name: '@acme/lib',
          main: './src/node.ts',
          browser: { './src/node.ts': './src/browser.ts', './src/util.ts': './src/util-browser.ts' },
        }),
        'packages/lib/src/node.ts': '',
        'packages/lib/src/browser.ts': '',
        'packages/lib/src/util.ts': '',
        'packages/lib/src/util-browser.ts': '',
        'packages/app/package.json': '{"name":"@acme/app"}',
        'packages/app/test/app.test.ts': '',
      }),
    );
    const bare = resolver.resolve({ from: 'packages/app/test/app.test.ts', specifier: '@acme/lib', kind: 'static' });
    expect(bare.kind).toBe('file');
    expect(bare.targets).toEqual(['packages/lib/src/browser.ts', 'packages/lib/src/node.ts']);

    const rel = resolver.resolve({ from: 'packages/lib/src/node.ts', specifier: './util.ts', kind: 'static' });
    expect(rel.kind).toBe('file');
    expect(rel.targets).toEqual(['packages/lib/src/util-browser.ts', 'packages/lib/src/util.ts']);
    expect(rel.configs).toContain('packages/lib/package.json');

    const extensionless = resolver.resolve({ from: 'packages/lib/src/node.ts', specifier: './util', kind: 'static' });
    expect(extensionless.targets).toContain('packages/lib/src/util-browser.ts');
  });

  it('resolves browser overrides alongside exports, "." entry, and bare overrides in the importer package', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'packages/exp/package.json': JSON.stringify({
          name: '@acme/exp',
          exports: { '.': './dist/node.js' },
          browser: { './dist/node.js': './src/browser.ts' },
        }),
        'packages/exp/src/browser.ts': '',
        'packages/dot/package.json': JSON.stringify({
          name: '@acme/dot',
          browser: { '.': './src/browser' },
        }),
        'packages/dot/src/browser.ts': '',
        'packages/app/package.json': JSON.stringify({
          name: '@acme/app',
          browser: { lodash: './src/lodash-shim.ts', 'lodash/fp': './src/fp-shim.ts', ignored: false },
        }),
        'packages/app/src/lodash-shim.ts': '',
        'packages/app/src/fp-shim.ts': '',
        'packages/app/src/main.ts': '',
      }),
    );
    expect(resolver.resolve({ from: 'packages/app/src/main.ts', specifier: '@acme/exp', kind: 'static' })).toMatchObject({
      kind: 'file',
      targets: ['packages/exp/src/browser.ts'],
    });
    expect(resolver.resolve({ from: 'packages/app/src/main.ts', specifier: '@acme/dot', kind: 'static' })).toMatchObject({
      kind: 'file',
      targets: ['packages/dot/src/browser.ts'],
    });
    expect(resolver.resolve({ from: 'packages/app/src/main.ts', specifier: 'lodash', kind: 'static' })).toMatchObject({
      kind: 'file',
      targets: ['packages/app/src/lodash-shim.ts'],
      packageName: 'lodash',
    });
    expect(resolver.resolve({ from: 'packages/app/src/main.ts', specifier: 'lodash/fp', kind: 'static' })).toMatchObject({
      kind: 'file',
      targets: ['packages/app/src/fp-shim.ts', 'packages/app/src/lodash-shim.ts'],
      packageName: 'lodash',
    });
    expect(resolver.resolve({ from: 'packages/app/src/main.ts', specifier: 'ignored', kind: 'static' })).toMatchObject({
      kind: 'external',
      targets: [],
      packageName: 'ignored',
    });
  });

  it('handles false entries, records missing browser targets in absent, and guards against browser cycles without uncertainty', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'package.json': JSON.stringify({
          name: 'pkg',
          browser: {
            './src/disabled.ts': false,
            './src/missing.ts': './src/browser-missing.ts',
            './src/self.ts': './src/self.ts',
            './src/a.ts': './src/b.ts',
            './src/b.ts': './src/a.ts',
          },
        }),
        'src/entry.ts': '',
        'src/disabled.ts': '',
        'src/missing.ts': '',
        'src/self.ts': '',
        'src/a.ts': '',
        'src/b.ts': '',
      }),
    );
    const disabled = resolver.resolve({ from: 'src/entry.ts', specifier: './disabled.ts', kind: 'static' });
    expect(disabled.targets).toEqual(['src/disabled.ts']);
    expect(disabled.uncertain).toBeUndefined();

    const missing = resolver.resolve({ from: 'src/entry.ts', specifier: './missing.ts', kind: 'static' });
    expect(missing.targets).toEqual(['src/missing.ts']);
    expect(missing.absent).toContain('src/browser-missing.ts');

    const selfCycle = resolver.resolve({ from: 'src/entry.ts', specifier: './self.ts', kind: 'static' });
    expect(selfCycle.targets).toEqual(['src/self.ts']);
    expect(selfCycle.uncertain).toBeUndefined();
    expect(selfCycle.reason).toBeUndefined();

    const mutualA = resolver.resolve({ from: 'src/entry.ts', specifier: './a.ts', kind: 'static' });
    const mutualB = resolver.resolve({ from: 'src/entry.ts', specifier: './b.ts', kind: 'static' });
    expect(mutualA.targets).toEqual(['src/a.ts', 'src/b.ts']);
    expect(mutualB.targets).toEqual(['src/a.ts', 'src/b.ts']);
    expect(mutualA.uncertain).toBeUndefined();
    expect(mutualB.uncertain).toBeUndefined();
  });

  it('leaves hubs and fileConfigs unchanged when package.json has no object browser field', () => {
    const resolver = new Resolver(new MemoryVfs({ 'package.json': '{"name":"plain","browser":"./b.js"}', 'src/a.ts': '', 'src/b.ts': '' }));
    expect(resolver.hub('r:src/b.ts').configs).toEqual([]);
  });
});

describe('tsconfig ${configDir} (F5)', () => {
  it('expands ${configDir} in paths to the leaf tsconfig directory, even when shadowed by a workspace', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'package.json': '{"name":"root","private":true,"workspaces":["packages/*"]}',
        'tsconfig.base.json': JSON.stringify({
          compilerOptions: { paths: { '@acme/lib': ['${configDir}/src/mock.ts'], '~/*': ['${configDir}/src/*'] } },
        }),
        'packages/lib/package.json': '{"name":"@acme/lib","main":"./src/index.ts"}',
        'packages/lib/src/index.ts': '',
        'packages/app/package.json': '{"name":"@acme/app"}',
        'packages/app/tsconfig.json': '{"extends":"../../tsconfig.base.json"}',
        'packages/app/src/mock.ts': '',
        'packages/app/src/util.ts': '',
        'packages/app/test/app.test.ts': '',
      }),
    );
    const shadowed = resolver.resolve({ from: 'packages/app/test/app.test.ts', specifier: '@acme/lib', kind: 'static' });
    expect(shadowed.targets).toEqual(['packages/app/src/mock.ts', 'packages/lib/src/index.ts']);

    const tilde = resolver.resolve({ from: 'packages/app/test/app.test.ts', specifier: '~/util.ts', kind: 'static' });
    expect(tilde.targets).toEqual(['packages/app/src/util.ts']);
  });

  it('gives each leaf package extending the same base its own ${configDir} while resolving non-${configDir} entries against the base', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'tsconfig.base.json': JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: {
              '@shared/*': ['./shared/*'],
              '@leaf/*': ['${configDir}/src/*'],
              '@root': ['${configDir}'],
            },
          },
        }),
        'shared/s.ts': '',
        'packages/app/tsconfig.json': '{"extends":"../../tsconfig.base.json"}',
        'packages/app/src/a.ts': '',
        'packages/app/index.ts': '',
        'packages/web/tsconfig.json': '{"extends":"../../tsconfig.base.json"}',
        'packages/web/src/a.ts': '',
        'packages/web/index.ts': '',
      }),
    );
    expect(resolver.resolve({ from: 'packages/app/src/a.ts', specifier: '@leaf/a', kind: 'static' }).targets).toEqual(['packages/app/src/a.ts']);
    expect(resolver.resolve({ from: 'packages/web/src/a.ts', specifier: '@leaf/a', kind: 'static' }).targets).toEqual(['packages/web/src/a.ts']);
    expect(resolver.resolve({ from: 'packages/app/src/a.ts', specifier: '@shared/s', kind: 'static' }).targets).toEqual(['shared/s.ts']);
    expect(resolver.resolve({ from: 'packages/web/src/a.ts', specifier: '@shared/s', kind: 'static' }).targets).toEqual(['shared/s.ts']);
    expect(resolver.resolve({ from: 'packages/app/src/a.ts', specifier: '@root', kind: 'static' }).targets).toEqual(['packages/app/index.ts']);
    expect(resolver.resolve({ from: 'packages/web/src/a.ts', specifier: '@root', kind: 'static' }).targets).toEqual(['packages/web/index.ts']);
  });

  it('expands ${configDir} in baseUrl for both "${configDir}" and "${configDir}/src"', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'tsconfig.base.json': '{"compilerOptions":{"baseUrl":"${configDir}/src"}}',
        'packages/app/tsconfig.json': '{"extends":"../../tsconfig.base.json"}',
        'packages/app/src/mod.ts': '',
        'packages/app/test/t.ts': '',
        'packages/rootbase/tsconfig.json': '{"compilerOptions":{"baseUrl":"${configDir}"}}',
        'packages/rootbase/entry.ts': '',
        'packages/rootbase/test/t.ts': '',
      }),
    );
    expect(resolver.resolve({ from: 'packages/app/test/t.ts', specifier: 'mod', kind: 'static' }).targets).toEqual(['packages/app/src/mod.ts']);
    expect(resolver.resolve({ from: 'packages/rootbase/test/t.ts', specifier: 'entry', kind: 'static' }).targets).toEqual(['packages/rootbase/entry.ts']);
  });
});

describe('package.json imports with multiple packages (F9)', () => {
  it('collects sorted, deduplicated packageNames for conditional and array imports', () => {
    const resolver = new Resolver(
      new MemoryVfs({
        'package.json': JSON.stringify({
          name: 'app',
          imports: {
            '#dep': { node: 'pkg-a', default: 'pkg-b' },
            '#arr': ['pkg-b', 'pkg-a', 'pkg-b/sub'],
            '#mix': { node: './src/local.ts', default: 'pkg-a' },
          },
        }),
        'src/local.ts': '',
        'src/main.ts': '',
      }),
    );
    const dep = resolver.resolve({ from: 'src/main.ts', specifier: '#dep', kind: 'static' });
    expect(dep.kind).toBe('external');
    expect(dep.packageName).toBe('pkg-a');
    expect(dep.packageNames).toEqual(['pkg-a', 'pkg-b']);

    const arr = resolver.resolve({ from: 'src/main.ts', specifier: '#arr', kind: 'static' });
    expect(arr.kind).toBe('external');
    expect(arr.packageName).toBe('pkg-a');
    expect(arr.packageNames).toEqual(['pkg-a', 'pkg-b']);

    const mix = resolver.resolve({ from: 'src/main.ts', specifier: '#mix', kind: 'static' });
    expect(mix.kind).toBe('file');
    expect(mix.targets).toEqual(['src/local.ts']);
    expect(mix.packageName).toBe('pkg-a');
    expect(mix.packageNames).toEqual(['pkg-a']);
  });
});

describe('symlinks in configs, workspaces, mocks and probe (F6, F7)', () => {
  it('follows symlinked tsconfig.json while keeping the symlink directory for pathsBase', () => {
    const resolver = new Resolver(
      new MemoryVfs(
        {
          'tsconfig.base.json': '{"compilerOptions":{"paths":{"@acme/lib":["./src/local-lib.ts"]}}}',
          'packages/app/src/local-lib.ts': '',
          'packages/app/test/app.test.ts': '',
        },
        { 'packages/app/tsconfig.json': '../../tsconfig.base.json' },
      ),
    );
    const res = resolver.resolve({ from: 'packages/app/test/app.test.ts', specifier: '@acme/lib', kind: 'static' });
    expect(res.kind).toBe('file');
    expect(res.targets).toEqual(['packages/app/src/local-lib.ts']);
    expect(res.configs).toContain('packages/app/tsconfig.json');
    expect(res.configs).toContain('tsconfig.base.json');
    expect(res.uncertain).toBeUndefined();
  });

  it('follows symlinked tsconfig extends targets (with and without .json)', () => {
    const resolver = new Resolver(
      new MemoryVfs(
        {
          'shared/base.json': '{"compilerOptions":{"paths":{"@s/*":["./src/*"]}}}',
          'packages/a/tsconfig.json': '{"extends":"./ext"}',
          'packages/b/tsconfig.json': '{"extends":"./ext.json"}',
          'packages/a/src/x.ts': '',
          'packages/b/src/x.ts': '',
          'packages/a/test.ts': '',
          'packages/b/test.ts': '',
        },
        { 'packages/a/ext': '../../shared/base.json', 'packages/b/ext.json': '../../shared/base.json' },
      ),
    );
    const resA = resolver.resolve({ from: 'packages/a/test.ts', specifier: '@s/x', kind: 'static' });
    expect(resA).toMatchObject({ kind: 'file', targets: ['packages/a/src/x.ts'] });
    expect(resA.configs).toEqual(expect.arrayContaining(['packages/a/tsconfig.json', 'packages/a/ext', 'shared/base.json']));
    expect(resA.uncertain).toBeUndefined();

    const resB = resolver.resolve({ from: 'packages/b/test.ts', specifier: '@s/x', kind: 'static' });
    expect(resB).toMatchObject({ kind: 'file', targets: ['packages/b/src/x.ts'] });
    expect(resB.configs).toEqual(expect.arrayContaining(['packages/b/tsconfig.json', 'packages/b/ext.json', 'shared/base.json']));
    expect(resB.uncertain).toBeUndefined();
  });

  it('follows symlinked package.json in ownerDir, configChain, resolvePackage and resolveImportsField', () => {
    const resolver = new Resolver(
      new MemoryVfs(
        {
          'shared/app-pkg.json': '{"name":"app","imports":{"#local":"./src/local.ts"}}',
          'shared/lib-pkg.json': '{"name":"@acme/lib","main":"./src/index.ts"}',
          'app/src/local.ts': '',
          'app/src/main.ts': '',
          'lib/src/index.ts': '',
        },
        { 'app/package.json': '../shared/app-pkg.json', 'lib/package.json': '../shared/lib-pkg.json' },
      ),
    );
    expect(resolver.ownerDir('app/src/main.ts')).toBe('app');
    expect(resolver.fileConfigs('app/src/main.ts').configs).toEqual(['app/package.json', 'shared/app-pkg.json']);

    const imp = resolver.resolve({ from: 'app/src/main.ts', specifier: '#local', kind: 'static' });
    expect(imp).toMatchObject({ kind: 'file', targets: ['app/src/local.ts'] });
    expect(imp.configs).toEqual(expect.arrayContaining(['app/package.json', 'shared/app-pkg.json']));

    const pkg = resolver.resolve({ from: 'app/src/main.ts', specifier: '../../lib', kind: 'static' });
    expect(pkg).toMatchObject({ kind: 'file', targets: ['lib/src/index.ts'] });
    expect(pkg.configs).toEqual(expect.arrayContaining(['lib/package.json', 'shared/lib-pkg.json']));
  });

  it('follows symlinked pnpm-workspace.yaml and root/member package.json in workspaces()', () => {
    const pnpm = new Resolver(
      new MemoryVfs(
        {
          'config/root.json': '{"name":"root","private":true}',
          'config/ws.yaml': 'packages:\n  - packages/*\n',
          'config/a.json': '{"name":"@acme/a"}',
        },
        {
          'package.json': 'config/root.json',
          'pnpm-workspace.yaml': 'config/ws.yaml',
          'packages/a/package.json': '../../config/a.json',
        },
      ),
    );
    const ws = pnpm.workspaces();
    expect(ws.uncertain).toBe(false);
    expect(ws.byName.get('@acme/a')).toBe('packages/a');
    expect(ws.configs).toEqual(['package.json', 'config/root.json', 'pnpm-workspace.yaml', 'config/ws.yaml']);

    const npm = new Resolver(
      new MemoryVfs(
        {
          'config/root.json': '{"name":"root","workspaces":["packages/*"]}',
          'packages/b/package.json': '{"name":"@acme/b"}',
        },
        { 'package.json': 'config/root.json' },
      ),
    );
    expect(npm.workspaces().byName.get('@acme/b')).toBe('packages/b');
    expect(npm.workspaces().configs).toEqual(['package.json', 'config/root.json']);
  });

  it('follows symlinked __mocks__ files for mockCandidates and rootMocks', () => {
    const resolver = new Resolver(
      new MemoryVfs(
        {
          'package.json': '{"name":"app"}',
          'src/dep.ts': '',
          'shared/mock-dep.ts': '',
          'shared/mock-lodash.ts': '',
          'test/a.test.ts': '',
        },
        {
          'src/__mocks__/dep.ts': '../../shared/mock-dep.ts',
          '__mocks__/lodash.ts': '../shared/mock-lodash.ts',
        },
      ),
    );
    const modMock = resolver.resolve({ from: 'test/a.test.ts', specifier: '../src/dep.ts', kind: 'mock' });
    expect(modMock.targets).toEqual(['shared/mock-dep.ts', 'src/__mocks__/dep.ts', 'src/dep.ts']);
    expect(modMock.uncertain).toBeUndefined();

    const bareMock = resolver.resolve({ from: 'test/a.test.ts', specifier: 'lodash', kind: 'mock' });
    expect(bareMock.targets).toEqual(['__mocks__/lodash.ts', 'shared/mock-lodash.ts']);
    expect(bareMock.uncertain).toBeUndefined();
  });

  it('marks broken or unfollowable symlinks at config sites uncertain instead of failing silently', () => {
    const resolver = new Resolver(
      new MemoryVfs(
        {
          'src/a.ts': '',
          'sub/tsconfig.json': '{"extends":"./bad-ext.json"}',
          'sub/a.ts': '',
        },
        {
          'tsconfig.json': '/etc/tsconfig.json',
          'sub/bad-ext.json': '../../outside.json',
        },
      ),
    );
    expect(resolver.hub('c:src').uncertain).toBe(true);
    expect(resolver.hub('c:sub').uncertain).toBe(true);
    expect(resolver.resolve({ from: 'src/a.ts', specifier: 'pkg', kind: 'static' }).uncertain).toBe(true);
    expect(resolver.resolve({ from: 'sub/a.ts', specifier: 'pkg', kind: 'static' }).uncertain).toBe(true);

    const brokenPnpmWs = new Resolver(new MemoryVfs({}, { 'pnpm-workspace.yaml': 'missing.yaml' }));
    expect(brokenPnpmWs.workspaces().uncertain).toBe(true);

    const brokenRootPkg = new Resolver(new MemoryVfs({}, { 'package.json': '/etc/pkg.json' }));
    expect(brokenRootPkg.workspaces().uncertain).toBe(true);
    expect(brokenRootPkg.hub('c:').uncertain).toBe(true);

    const brokenMemberPkg = new Resolver(
      new MemoryVfs({ 'package.json': '{"workspaces":["packages/*"]}' }, { 'packages/a/package.json': 'missing.json' }),
    );
    expect(brokenMemberPkg.workspaces().uncertain).toBe(true);
  });

  it('keeps dangling in-repo file symlinks in targets without marking uncertain', () => {
    const resolver = new Resolver(new MemoryVfs({ 'src/a.ts': '' }, { 'src/link.ts': 'real.ts' }));
    const res = resolver.resolve({ from: 'src/a.ts', specifier: './link.ts', kind: 'static' });
    expect(res).toMatchObject({ kind: 'file', targets: ['src/link.ts'] });
    expect(res.absent).toContain('src/real.ts');
    expect(res.uncertain).toBeUndefined();
  });

  it('marks unfollowable symlinks in probe() uncertain even when a sibling candidate resolves', () => {
    const resolver = new Resolver(
      new MemoryVfs(
        {
          'real/target.ts': '',
          'dir/keep.ts': '',
          'src/sib.js': '',
          'src/dirSib.js': '',
          'src/absSib.js': '',
          'src/cycSib.js': '',
          'test.ts': '',
        },
        {
          alias: 'real',
          'src/entry.ts': '../alias/target.ts',
          'src/outside.ts': '/etc/hosts',
          'src/escape.ts': '../../outside.ts',
          'src/toDir.ts': '../dir',
          'src/cycA.ts': 'cycB.ts',
          'src/cycB.ts': 'cycA.ts',
          'src/sib.ts': '../alias/target.ts',
          'src/dirSib.ts': '../dir',
          'src/absSib.ts': '/etc/hosts',
          'src/cycSib.ts': 'cycA.ts',
          'src/d0.ts': 'd1.ts',
          'src/d1.ts': 'd2.ts',
          'src/d2.ts': 'd3.ts',
          'src/d3.ts': 'd4.ts',
          'src/d4.ts': 'd5.ts',
          'src/d5.ts': 'd6.ts',
          'src/d6.ts': 'd7.ts',
          'src/d7.ts': 'd8.ts',
          'src/d8.ts': 'd9.ts',
          'src/d9.ts': '../real/target.ts',
        },
      ),
    );
    expect(resolver.resolve({ from: 'test.ts', specifier: './src/entry.ts', kind: 'static' })).toMatchObject({
      kind: 'unresolved',
      targets: [],
      reason: 'symlinked directory',
      uncertain: true,
    });
    expect(resolver.resolve({ from: 'test.ts', specifier: './src/outside.ts', kind: 'static' })).toMatchObject({
      kind: 'unresolved',
      targets: [],
      reason: 'symlink outside repository',
      uncertain: true,
    });
    expect(resolver.resolve({ from: 'test.ts', specifier: './src/escape.ts', kind: 'static' })).toMatchObject({
      kind: 'unresolved',
      targets: [],
      reason: 'symlink outside repository',
      uncertain: true,
    });
    expect(resolver.resolve({ from: 'test.ts', specifier: './src/toDir.ts', kind: 'static' })).toMatchObject({
      kind: 'unresolved',
      targets: [],
      reason: 'symlinked directory',
      uncertain: true,
    });
    expect(resolver.resolve({ from: 'test.ts', specifier: './src/cycA.ts', kind: 'static' })).toMatchObject({
      kind: 'unresolved',
      targets: [],
      reason: 'resolution cycle',
      uncertain: true,
    });
    expect(resolver.resolve({ from: 'test.ts', specifier: './src/d0.ts', kind: 'static' })).toMatchObject({
      kind: 'unresolved',
      targets: [],
      uncertain: true,
    });
    for (const spec of ['./src/sib', './src/dirSib', './src/absSib', './src/cycSib']) {
      expect(resolver.resolve({ from: 'test.ts', specifier: spec, kind: 'static' }), spec).toMatchObject({
        kind: 'file',
        uncertain: true,
      });
    }
  });
});

describe('root index probing (F13)', () => {
  it("probes 'index.*' without a leading slash when resolving '..' or '.' to the repository root", () => {
    const noPkg = new Resolver(new MemoryVfs({ 'index.ts': '', 'test/dotdot.test.ts': '' }));
    const resNoPkg = noPkg.resolve({ from: 'test/dotdot.test.ts', specifier: '..', kind: 'static' });
    expect(resNoPkg).toMatchObject({ kind: 'file', targets: ['index.ts'] });
    expect(resNoPkg.absent.some((p) => p.startsWith('/'))).toBe(false);

    const withPkg = new Resolver(new MemoryVfs({ 'package.json': '{}', 'index.ts': '', 'main.ts': '' }));
    const resWithPkg = withPkg.resolve({ from: 'main.ts', specifier: '.', kind: 'static' });
    expect(resWithPkg).toMatchObject({ kind: 'file', targets: ['index.ts'] });
    expect(resWithPkg.absent.some((p) => p.startsWith('/'))).toBe(false);
  });
});

describe('import.meta.glob dialect normalization', () => {
  const glob = (files: Record<string, string>, from: string, patterns: readonly string[] | null, base?: string) =>
    new Resolver(new MemoryVfs(files)).resolve({ from, specifier: null, kind: 'glob', patterns, ...(base === undefined ? {} : { base }) });

  it('resolves a leading-slash base against the importer package root, including "/"', () => {
    const files = {
      'package.json': '{}',
      'src/plugins/a.ts': '',
      'src/plugins/d.ts': '',
      'src/pages/base.ts': '',
      'packages/app/package.json': '{}',
      'packages/app/src/plugins/p.ts': '',
      'packages/app/src/pages/base.ts': '',
    };
    expect(glob(files, 'src/pages/base.ts', ['./*.ts'], '/src/plugins')).toMatchObject({
      kind: 'file',
      targets: ['src/plugins/a.ts', 'src/plugins/d.ts'],
      globs: [{ key: globDigest(['src/plugins/*.ts']), matches: ['src/plugins/a.ts', 'src/plugins/d.ts'], patterns: ['src/plugins/*.ts'] }],
    });
    expect(glob(files, 'src/pages/base.ts', ['src/plugins/*.ts'], '/')).toMatchObject({
      kind: 'file',
      targets: ['src/plugins/a.ts', 'src/plugins/d.ts'],
    });
    const pkgBase = glob(files, 'packages/app/src/pages/base.ts', ['./*.ts'], '/src/plugins');
    expect(pkgBase).toMatchObject({
      kind: 'file',
      targets: ['packages/app/src/plugins/p.ts'],
      globs: [{ key: globDigest(['packages/app/src/plugins/*.ts']), matches: ['packages/app/src/plugins/p.ts'], patterns: ['packages/app/src/plugins/*.ts'] }],
    });
    expect(pkgBase.configs).toContain('packages/app/package.json');
    expect(glob(files, 'src/pages/base.ts', ['./*.ts'], '../plugins').targets).toEqual(['src/plugins/a.ts', 'src/plugins/d.ts']);
    expect(glob(files, 'src/pages/base.ts', ['./*.ts'], '/../outside')).toMatchObject({
      kind: 'unresolved',
      reason: 'outside repository',
    });
  });

  it('rewrites [!...] negation after joinPath while preserving literal [!] and unclosed [', () => {
    const files = {
      'src/plugins/a.ts': '',
      'src/plugins/c.ts': '',
      'src/plugins/d.ts': '',
      'src/plugins/.hidden.ts': '',
      'src/plugins/!neg.ts': '',
      'src/plugins/x/y.ts': '',
      'src/pages/neg.ts': '',
    };
    expect(glob(files, 'src/pages/neg.ts', ['../plugins/[!a-c].ts'])).toMatchObject({
      kind: 'file',
      targets: ['src/plugins/d.ts'],
      globs: [{ key: globDigest(['src/plugins/[^/a-c].ts']), matches: ['src/plugins/d.ts'], patterns: ['src/plugins/[^/a-c].ts'] }],
    });
    expect(glob(files, 'src/pages/neg.ts', ['../plugins/[!./a]*.ts'])).toMatchObject({
      kind: 'file',
      targets: ['src/plugins/!neg.ts', 'src/plugins/c.ts', 'src/plugins/d.ts'],
      globs: [
        {
          key: globDigest(['src/plugins/[^/./a]*.ts']),
          matches: ['src/plugins/!neg.ts', 'src/plugins/c.ts', 'src/plugins/d.ts'],
          patterns: ['src/plugins/[^/./a]*.ts'],
        },
      ],
    });
    expect(glob(files, 'src/pages/neg.ts', ['../plugins/[!a-c]*.ts']).targets).toEqual([
      'src/plugins/!neg.ts',
      'src/plugins/.hidden.ts',
      'src/plugins/d.ts',
    ]);
    expect(glob(files, 'src/pages/neg.ts', ['../plugins/[!]neg.ts']).targets).toEqual(['src/plugins/!neg.ts']);
    expect(glob(files, 'src/pages/neg.ts', ['../plugins/[!a'])).toMatchObject({ kind: 'file', targets: [] });
  });

  it('expands nested braces, wildcards inside braces, path-segment braces and negated excludes', () => {
    const files = {
      'src/plugins/a.ts': '',
      'src/plugins/b.mts': '',
      'src/plugins/c.ts': '',
      'src/plugins/d.ts': '',
      'src/plugins/sub/c.ts': '',
      'src/plugins/sub/x.jsx': '',
      'src/pages/nested.ts': '',
      'src/pages/local.ts': '',
    };
    expect(glob(files, 'src/pages/nested.ts', ['../plugins/{a,{c,x}}.ts'])).toMatchObject({
      kind: 'file',
      targets: ['src/plugins/a.ts', 'src/plugins/c.ts'],
      globs: [{
        key: globDigest(['src/plugins/a.ts', 'src/plugins/c.ts', 'src/plugins/x.ts']),
        matches: ['src/plugins/a.ts', 'src/plugins/c.ts'],
        patterns: ['src/plugins/a.ts', 'src/plugins/c.ts', 'src/plugins/x.ts'],
      }],
    });
    expect(glob(files, 'src/pages/nested.ts', ['../plugins/{a,sub/{c,x}}.ts']).targets).toEqual([
      'src/plugins/a.ts',
      'src/plugins/sub/c.ts',
    ]);
    expect(glob(files, 'src/pages/nested.ts', ['../plugins/*.{ts,{m,c}ts}']).targets).toEqual([
      'src/plugins/a.ts',
      'src/plugins/b.mts',
      'src/plugins/c.ts',
      'src/plugins/d.ts',
    ]);
    expect(glob(files, 'src/pages/nested.ts', ['../plugins/{*.ts,sub/*.{js,jsx}}']).targets).toEqual([
      'src/plugins/a.ts',
      'src/plugins/c.ts',
      'src/plugins/d.ts',
      'src/plugins/sub/x.jsx',
    ]);
    expect(glob(files, 'src/pages/nested.ts', ['../plugins/*.ts', '!../plugins/{a,{b,c}}.ts']).targets).toEqual([
      'src/plugins/d.ts',
    ]);
    expect(glob(files, 'src/pages/nested.ts', ['../plugins/{a,[!a-c]}.ts']).targets).toEqual([
      'src/plugins/a.ts',
      'src/plugins/d.ts',
    ]);
    expect(glob(files, 'src/pages/nested.ts', ['{./local,../plugins/d}.ts']).targets).toEqual([
      'src/pages/local.ts',
      'src/plugins/d.ts',
    ]);
  });

  it('keeps simple patterns and single-level literal braces byte-identical', () => {
    const files = { 'src/pages/home.ts': '', 'src/pages/a.ts': '', 'src/pages/b.ts': '', 'src/pages.ts': '' };
    expect(glob(files, 'src/pages.ts', ['./pages/*.ts']).globs).toEqual([
      { key: globDigest(['src/pages/*.ts']), matches: ['src/pages/a.ts', 'src/pages/b.ts', 'src/pages/home.ts'], patterns: ['src/pages/*.ts'] },
    ]);
    expect(glob(files, 'src/pages.ts', ['./pages/{a,b}.ts']).globs).toEqual([
      { key: globDigest(['src/pages/{a,b}.ts']), matches: ['src/pages/a.ts', 'src/pages/b.ts'], patterns: ['src/pages/{a,b}.ts'] },
    ]);
  });

  it('leaves braces inside [...] untouched and marks unbalanced or oversized brace expansions uncertain', () => {
    const files = { 'src/{.ts': '', 'src/,.ts': '', 'src/a.ts': '', 'src/index.ts': '' };
    expect(glob(files, 'src/index.ts', ['./[{a,b}].ts']).globs).toEqual([
      { key: globDigest(['src/[{a,b}].ts']), matches: ['src/,.ts', 'src/a.ts', 'src/{.ts'], patterns: ['src/[{a,b}].ts'] },
    ]);
    expect(glob(files, 'src/index.ts', ['./{a,{b,c}.ts'])).toMatchObject({
      kind: 'unresolved',
      reason: 'unsupported glob',
    });
    const tooMany = Array.from({ length: 5 }, () => '{a,{b,c,d}}').join('');
    expect(glob(files, 'src/index.ts', [`./${tooMany}.ts`])).toMatchObject({
      kind: 'unresolved',
      reason: 'unsupported glob',
    });
  });

  it('keeps extglobs matching nothing, matching Vite noextglob: true (D5)', () => {
    const files = { 'src/plugins/a.ts': '', 'src/plugins/b.mts': '', 'src/pages/ext.ts': '' };
    expect(glob(files, 'src/pages/ext.ts', ['../plugins/*.?(c|m)ts'])).toMatchObject({
      kind: 'file',
      targets: [],
    });
    expect(glob(files, 'src/pages/ext.ts', ['../plugins/*.@(ts|mts)'])).toMatchObject({
      kind: 'file',
      targets: [],
    });
  });

  it('keys globs by canonical JSON SHA-256 so vertical bars and distinct orders never collide (L2)', () => {
    const files = {
      'a.ts': '',
      'b.ts': '',
      'p/a.ts': '',
      'q/b.ts': '',
      'p|q/c.ts': '',
      'src/a.ts': '',
      'src/b.ts': '',
      'src/sub/c.ts': '',
      'src/p/x.ts': '',
      'src/q/y.ts': '',
      'src/data/one.json': '1',
    };
    const resolver = new Resolver(new MemoryVfs(files));
    const resolveGlob = (from: string, patterns: readonly string[]) => resolver.resolve({ from, specifier: null, kind: 'glob', patterns });

    const multiRoot = resolveGlob('a.ts', ['./p/*.ts', './q/*.ts']);
    const barRoot = resolveGlob('b.ts', ['./p/*.ts|q/*.ts']);
    const barSlashRoot = resolveGlob('b.ts', ['./p/*.ts|./q/*.ts']);
    expect(multiRoot.globs).toEqual([{ key: globDigest(['p/*.ts', 'q/*.ts']), matches: ['p/a.ts', 'q/b.ts'], patterns: ['p/*.ts', 'q/*.ts'] }]);
    expect(barRoot.globs).toEqual([{ key: globDigest(['p/*.ts|q/*.ts']), matches: [], patterns: ['p/*.ts|q/*.ts'] }]);
    expect(barSlashRoot.globs).toEqual([{ key: globDigest(['p/*.ts|./q/*.ts']), matches: [], patterns: ['p/*.ts|./q/*.ts'] }]);
    expect(new Set([multiRoot.globs[0]!.key, barRoot.globs[0]!.key, barSlashRoot.globs[0]!.key]).size).toBe(3);

    const multiSrc = resolveGlob('src/a.ts', ['./p/*.ts', './q/*.ts']);
    const barSrc = resolveGlob('src/b.ts', ['./p/*.ts|src/q/*.ts']);
    const reversedSrc = resolveGlob('src/b.ts', ['./q/*.ts', './p/*.ts']);
    expect(multiSrc.globs[0]!.key).toBe(globDigest(['src/p/*.ts', 'src/q/*.ts']));
    expect(barSrc.globs[0]!.key).toBe(globDigest(['src/p/*.ts|src/q/*.ts']));
    expect(reversedSrc.globs[0]!.key).toBe(globDigest(['src/q/*.ts', 'src/p/*.ts']));
    expect(new Set([multiSrc.globs[0]!.key, barSrc.globs[0]!.key, reversedSrc.globs[0]!.key]).size).toBe(3);

    // Identical normalized pattern lists produce the exact same key, including directory URLs vs import.meta.glob.
    const sameFromSub = resolveGlob('src/sub/c.ts', ['../p/*.ts', '../q/*.ts']);
    expect(sameFromSub.globs[0]!.key).toBe(multiSrc.globs[0]!.key);

    const dirUrl = resolver.resolve({ from: 'src/a.ts', specifier: './data/', kind: 'url' });
    const globData = resolveGlob('src/b.ts', ['./data/**']);
    expect(dirUrl.globs).toEqual([{ key: globDigest(['src/data/**']), matches: ['src/data/one.json'], patterns: ['src/data/**'] }]);
    expect(globData.globs[0]!.key).toBe(dirUrl.globs[0]!.key);

    const barDirUrl = resolver.resolve({ from: 'a.ts', specifier: './p|q/', kind: 'url' });
    const splitGlob = resolveGlob('b.ts', ['./p', './q/**']);
    expect(barDirUrl.globs[0]!.key).toBe(globDigest(['p|q/**']));
    expect(splitGlob.globs[0]!.key).toBe(globDigest(['p', 'q/**']));
    expect(barDirUrl.globs[0]!.key).not.toBe(splitGlob.globs[0]!.key);
    expect(globKey(['p/*.ts', 'q/*.ts'])).toBe(globDigest(['p/*.ts', 'q/*.ts']));
  });
});

describe('jsxImportSource (DECISIONS 44)', () => {
  const sourceOf = (files: Record<string, string>, dir: string) => new Resolver(new MemoryVfs(files)).jsxImportSource(dir);

  it("reads the nearest tsconfig.json's own option", () => {
    expect(sourceOf({ 'tsconfig.json': '{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"preact"}}' }, 'src/a')).toEqual({ source: 'preact', uncertain: false });
  });

  it('inherits it through extends, where the extending config and a later base win', () => {
    const base = { 'tsconfig.base.json': '{"compilerOptions":{"jsxImportSource":"preact"}}', 'other.json': '{"compilerOptions":{"jsxImportSource":"solid-js"}}' };
    expect(sourceOf({ ...base, 'a/tsconfig.json': '{"extends":"../tsconfig.base"}' }, 'a')).toEqual({ source: 'preact', uncertain: false });
    expect(sourceOf({ ...base, 'a/tsconfig.json': '{"extends":["../tsconfig.base.json","../other.json"]}' }, 'a')).toEqual({ source: 'solid-js', uncertain: false });
    expect(sourceOf({ ...base, 'a/tsconfig.json': '{"extends":"../tsconfig.base.json","compilerOptions":{"jsxImportSource":"vue"}}' }, 'a')).toEqual({ source: 'vue', uncertain: false });
  });

  it('is null when no config sets it, since the nearest tsconfig.json alone governs', () => {
    expect(sourceOf({}, 'src')).toEqual({ source: null, uncertain: false });
    expect(sourceOf({ 'tsconfig.json': '{"compilerOptions":{"jsxImportSource":"preact"}}', 'a/tsconfig.json': '{}' }, 'a/b')).toEqual({ source: null, uncertain: false });
  });

  it('is uncertain when the chain cannot be read', () => {
    expect(sourceOf({ 'tsconfig.json': '{' }, '')).toEqual({ source: null, uncertain: true });
    expect(sourceOf({ 'tsconfig.json': '{"extends":"some-preset/tsconfig.json"}' }, '')).toEqual({ source: null, uncertain: true });
  });

  // Soundness, as for fileConfigs: the option may only depend on the configs the c: hub records.
  it('depends only on what the c: hub records (property)', () => {
    const DIRS = ['', 'a', 'a/b'];
    const NAMES = ['tsconfig.json', 'tsconfig.base.json', 'base.json', 'x.ts'];
    const UNIVERSE = DIRS.flatMap((dir) => NAMES.map((name) => (dir === '' ? name : `${dir}/${name}`)));
    const CONTENTS = [
      '{}',
      '{"compilerOptions":{"jsxImportSource":"preact"}}',
      '{"extends":"./tsconfig.base.json"}',
      '{"extends":"../tsconfig.json","compilerOptions":{"jsxImportSource":"vue"}}',
      '{"extends":["./base.json","../tsconfig.base.json"]}',
      '{"extends":"@tsconfig/node22"}',
      'not json',
    ];
    const of = (files: Record<string, string>) => {
      const resolver = new Resolver(new MemoryVfs(files));
      return { option: resolver.jsxImportSource('a/b'), configs: resolver.hub('c:a/b') };
    };
    fc.assert(
      fc.property(fc.dictionary(fc.constantFrom(...UNIVERSE), fc.constantFrom(...CONTENTS), { maxKeys: 10 }), fc.constantFrom(...CONTENTS), (files, other) => {
        const before = of(files);
        const recorded = new Set([...before.configs.configs, ...before.configs.absent]);
        for (const path of UNIVERSE) {
          if (!recorded.has(path)) {
            const changed = path in files ? Object.fromEntries(Object.entries(files).filter(([p]) => p !== path)) : { ...files, [path]: other };
            expect(of(changed).option, `toggling ${path}`).toEqual(before.option);
          }
          if (path in files && !before.configs.configs.includes(path)) {
            expect(of({ ...files, [path]: other }).option, `editing ${path}`).toEqual(before.option);
          }
        }
      }),
      { numRuns: 400 },
    );
  });
});
