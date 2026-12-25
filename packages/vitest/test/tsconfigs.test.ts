// Every file that Rolldown's search for a TypeScript configuration can read is a read (DECISIONS 66 item 17).
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { watchRolldown, type RolldownSink } from '../src/bundlers.ts';
import { tsconfigReads, type TsconfigLookup } from '../src/tsconfigs.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0, dirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function repo(files: Readonly<Record<string, unknown>>): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'trommel-tsconfigs-')));
  dirs.push(dir);
  const root = join(dir, 'repo');
  fs.mkdirSync(root);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(dirname(join(root, name)), { recursive: true });
    fs.writeFileSync(join(root, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

function reads(root: string, lookups: readonly Partial<TsconfigLookup>[]): { found: string[]; missing: string[]; complete: boolean } {
  const { events, complete } = tsconfigReads(
    lookups.map(({ path = '', named = false, t = 1 }) => ({ path: join(root, path), named, t })),
    root,
    fs,
  );
  expect(events.every((event) => event.op === 'read' && event.by === undefined)).toBe(true);
  const names = (found: boolean): string[] =>
    events
      .filter((event) => (event.found === 'file') === found)
      .map((event) => relative(root, event.path).replaceAll('\\', '/'))
      .sort();
  return { found: names(true), missing: names(false), complete };
}

describe('the search for a TypeScript configuration', () => {
  it('reads what a solution file refers to, with all that those files extend', () => {
    const root = repo({
      'tsconfig.json': '// the template\n{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./node" }], }',
      'tsconfig.app.json': { extends: ['./conf/a', './conf/b.json'] },
      'conf/a.json': { extends: '../conf/deep.json' },
      'conf/b.json': {},
      'conf/deep.json': {},
      'node/tsconfig.json': {},
      'other/tsconfig.json': {},
    });
    const { found, complete } = reads(root, [{ path: 'src' }]);
    expect(found).toEqual(['conf/a.json', 'conf/b.json', 'conf/deep.json', 'node/tsconfig.json', 'tsconfig.app.json', 'tsconfig.json']);
    expect(complete).toBe(true);
  });

  it('goes on above a file that may not include the module, up to the root and no further', () => {
    const root = repo({ 'tsconfig.json': {}, 'pkg/tsconfig.json': { include: ['lib'] }, '../tsconfig.json': {} });
    expect(reads(root, [{ path: 'pkg/test' }])).toEqual({
      found: ['pkg/tsconfig.json', 'tsconfig.json'],
      missing: ['pkg/test/tsconfig.json'],
      complete: true,
    });
  });

  it('goes on above the root while it has found none', () => {
    const root = repo({ '../tsconfig.json': { extends: './base.json' }, '../base.json': {} });
    expect(reads(root, [{ path: 'src' }]).found).toEqual(['../base.json', '../tsconfig.json']);
  });

  it('uses a file that is named, and searches for no other', () => {
    const root = repo({ 'tsconfig.json': {}, 'conf/ts.json': { extends: './base.json' }, 'conf/base.json': {} });
    expect(reads(root, [{ path: 'conf/ts.json', named: true }])).toEqual({
      found: ['conf/base.json', 'conf/ts.json'],
      missing: [],
      complete: true,
    });
  });

  it('logs a base or a reference that is missing, so its arrival is seen', () => {
    const root = repo({ 'tsconfig.json': { extends: './gone.json', references: [{ path: './away' }] } });
    const { missing, complete } = reads(root, [{ path: '' }]);
    expect(missing).toEqual(expect.arrayContaining(['away/tsconfig.json', 'gone.json']));
    expect(complete).toBe(true);
  });

  it('finds a base in a package, and is incomplete where only a linked package can say which file it is', () => {
    const root = repo({
      'a/tsconfig.json': { extends: '@scope/plain' },
      'node_modules/@scope/plain/package.json': {},
      'node_modules/@scope/plain/tsconfig.json': { extends: './base.json' },
      'node_modules/@scope/plain/base.json': {},
      'b/tsconfig.json': { extends: 'mapped/base' },
      'node_modules/mapped/package.json': { exports: { './base': './deep/base.json' } },
      'c/tsconfig.json': { extends: 'linked/base' },
      'packages/linked/package.json': { exports: { './base': './deep/base.json' } },
      'd/tsconfig.json': { extends: 'nowhere' },
    });
    fs.symlinkSync(join(root, 'packages', 'linked'), join(root, 'node_modules', 'linked'), 'junction');
    const plain = reads(root, [{ path: 'a' }]);
    expect(plain.found).toEqual(['a/tsconfig.json', 'node_modules/@scope/plain/base.json', 'node_modules/@scope/plain/tsconfig.json']);
    expect(plain.complete).toBe(true);
    // The lockfile's version of an installed package covers each of its files.
    const mapped = reads(root, [{ path: 'b' }]);
    expect(mapped.found).toEqual(['b/tsconfig.json', 'node_modules/mapped/package.json']);
    expect(mapped.complete).toBe(true);
    expect(reads(root, [{ path: 'c' }]).complete).toBe(false);
    expect(reads(root, [{ path: 'd' }]).complete).toBe(false);
  });

  it('ends on a cycle, and is incomplete on a file it cannot read', () => {
    const root = repo({ 'a/tsconfig.json': { extends: './b.json' }, 'a/b.json': { extends: './tsconfig.json' }, 'c/tsconfig.json': '{ "extends": ' });
    expect(reads(root, [{ path: 'a' }])).toMatchObject({ found: ['a/b.json', 'a/tsconfig.json'], complete: true });
    expect(reads(root, [{ path: 'c' }]).complete).toBe(false);
  });

  it('dates each read by the last lookup that made it', () => {
    const root = repo({ 'tsconfig.json': { extends: './base.json' }, 'base.json': {} });
    const { events } = tsconfigReads(
      [
        { path: join(root, 'src'), named: false, t: 5 },
        { path: join(root, 'test'), named: false, t: 9 },
        { path: join(root, 'src'), named: false, t: 7 },
      ],
      root,
      fs,
    );
    expect(events.filter((event) => event.found === 'file').map((event) => event.t)).toEqual([9, 9]);
  });
});

describe("the exports of Rolldown's addon", () => {
  const quiet = class {
    close(): boolean {
      return true;
    }
  };
  const addon = (over: Readonly<Record<string, unknown>> = {}): Record<string, unknown> => ({
    BindingBundler: class {
      generate(): string {
        return 'generated';
      }
      getWatchFiles(): string[] {
        return [];
      }
    },
    BindingWatcher: quiet,
    BindingWatcherBundler: quiet,
    BindingDevEngine: quiet,
    ResolverFactory: class {
      static default(): object {
        return {};
      }
      sync(): object {
        return {};
      }
    },
    BindingCallableBuiltinPlugin: class {
      resolveId(id: string): string {
        return `resolved ${id}`;
      }
    },
    TsconfigCache: quiet,
    enhancedTransform: () => 'async',
    enhancedTransformSync: () => 'sync',
    resolveTsconfig: () => null,
    ...over,
  });
  const watch = (exports: unknown, byVite = true): { builds: unknown[]; tsconfigs: unknown[] } => {
    const builds: unknown[] = [];
    const tsconfigs: unknown[] = [];
    const sink: RolldownSink = {
      onBuild: (entries) => builds.push(entries),
      onTsconfig: (path, named) => tsconfigs.push([path, named]),
      byVite: () => byVite,
    };
    watchRolldown(exports, sink);
    return { builds, tsconfigs };
  };
  type Loose = Record<string, new (...args: unknown[]) => Record<string, (...args: unknown[]) => unknown>>;
  const root = tmpdir();

  it('count as a build when one is missing or cannot be replaced', () => {
    expect(watch(addon()).builds).toEqual([]);
    expect(watch(null).builds).toEqual([null]);
    for (const name of Object.keys(addon())) {
      expect(watch(addon({ [name]: undefined })).builds, name).toEqual([null]);
    }
    expect(watch(Object.freeze(addon())).builds).toHaveLength(Object.keys(addon()).length);
  });

  it('say what a build reads, and leave its result alone', () => {
    const exports = addon();
    const { builds } = watch(exports);
    const bundler = new (exports as Loose)['BindingBundler']!();
    expect(bundler['getWatchFiles']!()).toEqual([]);
    expect(builds).toEqual([]);
    expect(bundler['generate']!({ inputOptions: { cwd: root, input: [{ import: 'a.js' }] } })).toBe('generated');
    expect(bundler['generate']!({})).toBe('generated');
    expect(builds).toEqual([[join(root, 'a.js')], null]);
  });

  it('count a resolver as a build, however it is made', () => {
    const made = addon();
    const first = watch(made);
    new (made as Loose)['ResolverFactory']!();
    expect(first.builds).toEqual([null]);
    const factory = addon();
    const second = watch(factory);
    (factory['ResolverFactory'] as { default(): object }).default();
    expect(second.builds).toEqual([null]);
  });

  it("allow Vite's own resolver, and no other code's", () => {
    const binding = (name: string, resolveOptions: object = {}, rest: object = {}): object => ({ __name: name, options: { resolveOptions, ...rest } });
    const make = (value: object, byVite: boolean): { builds: unknown[]; tsconfigs: unknown[]; plugin: Record<string, (...args: unknown[]) => unknown> } => {
      const exports = addon();
      const seen = watch(exports, byVite);
      return { ...seen, plugin: new (exports as Loose)['BindingCallableBuiltinPlugin']!(value) };
    };
    expect(make(binding('builtin:vite-resolve'), true).builds).toEqual([]);
    expect(make(binding('builtin:vite-resolve'), false).builds).toEqual([null]);
    expect(make(binding('builtin:vite-json'), false).builds).toEqual([]);
    expect(make(binding('builtin:new-one'), true).builds).toEqual([null]);
    // With `tsconfigPaths`, each importer's configuration is searched for.
    const paths = make(binding('builtin:vite-resolve', { tsconfigPaths: true, root }, { tsconfig: 'conf/ts.json' }), true);
    expect(paths.plugin['resolveId']!('./x', join(root, 'src', 'a.js?query'))).toBe('resolved ./x');
    expect(paths.tsconfigs).toEqual([
      [join(root, 'conf', 'ts.json'), true],
      [join(root, 'src'), false],
    ]);
  });

  it('say where a transform looks for its configuration', () => {
    const exports = addon();
    const { builds, tsconfigs } = watch(exports);
    const call = (name: string, ...args: unknown[]): unknown => (exports[name] as (...a: unknown[]) => unknown)(...args);
    const file = join(root, 'src', 'x.foo?vue&type=script');
    expect(call('enhancedTransformSync', file, '', {})).toBe('sync');
    expect(call('enhancedTransform', 'src/x.ts', '', { cwd: root, tsconfig: true })).toBe('async');
    expect(call('resolveTsconfig', '\0virtual.ts')).toBeNull();
    call('enhancedTransformSync', file, '', { cwd: root, tsconfig: 'conf/ts.json' });
    call('enhancedTransformSync', file, '', { tsconfig: false });
    call('enhancedTransformSync', file, '', { tsconfig: { compilerOptions: {} } });
    new (exports as Loose)['TsconfigCache']!(false, join(root, 'cache.json'));
    new (exports as Loose)['TsconfigCache']!(false);
    expect(tsconfigs).toEqual([
      [join(root, 'src'), false],
      [join(root, 'src'), false],
      [process.cwd(), false],
      [join(root, 'conf', 'ts.json'), true],
      [join(root, 'cache.json'), true],
    ]);
    expect(builds).toEqual([]);
  });
});
