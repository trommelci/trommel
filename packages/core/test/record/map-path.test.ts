import { describe, expect, it } from 'vitest';

import { readLockfile } from '../../src/graph/static.ts';
import { nestedProjects, type NestedProject } from '../../src/lockfile/nested.ts';
import { mapLocation, packageNode, type MappingContext } from '../../src/record/map-path.ts';
import { fakeRepo } from '../graph/fake-repo.ts';

function makeContext(
  files: Record<string, string>,
  options: { root?: string; bookkeeping?: readonly string[]; nested?: readonly NestedProject[] } = {},
): MappingContext {
  const repo = fakeRepo(files);
  const lockfile = readLockfile(repo.vfs);
  return {
    root: options.root ?? '/repo',
    index: repo.index,
    lockfile,
    nested: options.nested ?? nestedProjects(repo.vfs.files(), []),
    bookkeeping: options.bookkeeping ?? [],
  };
}

const NPM_LOCK = JSON.stringify({
  name: 'repo',
  lockfileVersion: 3,
  packages: {
    '': { name: 'repo', dependencies: { lodash: '^4.17.21' } },
    'node_modules/lodash': { version: '4.17.21', integrity: 'sha512-lodash' },
    'node_modules/a': { version: '1.0.0', integrity: 'sha512-a', dependencies: { b: '^2.0.0' } },
    'node_modules/a/node_modules/b': { version: '2.0.0', integrity: 'sha512-b' },
  },
});

const PNPM_LOCK = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      foo:',
  '        specifier: 1.0.0',
  '        version: 1.0.0',
  "      '@s/bar':",
  '        specifier: 2.0.0',
  '        version: 2.0.0',
  'packages:',
  '  foo@1.0.0:',
  '    resolution: {integrity: sha512-foo}',
  "  '@s/bar@2.0.0':",
  '    resolution: {integrity: sha512-bar}',
  'snapshots:',
  '  foo@1.0.0: {}',
  "  '@s/bar@2.0.0': {}",
  '',
].join('\n');

describe('mapLocation', () => {
  const npmCtx = makeContext(
    { 'package-lock.json': NPM_LOCK, 'src/a.ts': 'export const a = 1;' },
    { bookkeeping: ['/repo/node_modules/.vite'] },
  );
  const winCtx = makeContext(
    { 'package-lock.json': NPM_LOCK, 'src/a.ts': 'export const a = 1;' },
    { root: 'C:\\repo', bookkeeping: ['C:\\repo\\node_modules\\.vite'] },
  );
  const pnpmCtx = makeContext({ 'pnpm-lock.yaml': PNPM_LOCK, 'src/a.ts': 'export const a = 1;' });
  const npmNestedCtx = makeContext({
    'package-lock.json': NPM_LOCK,
    'tools/x/package-lock.json': NPM_LOCK,
    'src/a.ts': 'export const a = 1;',
  });
  const pnpmNestedCtx = makeContext({
    'pnpm-lock.yaml': PNPM_LOCK,
    'tools/x/pnpm-lock.yaml': PNPM_LOCK,
    'src/a.ts': 'export const a = 1;',
  });

  it('maps repository files, file: URLs, and Vite /@fs/ and /@id/ ids', () => {
    expect(mapLocation('/repo/src/a.ts', 'run', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
    expect(mapLocation('file:///repo/src/a.ts?v=123', 'run', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
    expect(mapLocation('/@fs/repo/src/a.ts?import', 'run', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
    expect(mapLocation('/@fs//repo/src/a.ts?import', 'run', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
    expect(mapLocation('/@id//repo/src/a.ts?v=1', 'run', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
  });

  // Vitest 3 asks the disk for such an id as if it were a path, and nothing is there.
  it("takes a file event's path as it is: a folder named @fs or @id on the disk is outside the repository", () => {
    for (const loc of ['/@fs/repo/src/a.ts', '/@fs//repo/src/a.ts', '/@id//repo/src/a.ts']) {
      expect(mapLocation(loc, 'read', npmCtx)).toEqual({ kind: 'none', why: 'outside' });
    }
  });

  it('maps Windows paths and file: URLs to the same repository nodes', () => {
    for (const loc of ['C:\\repo\\src\\a.ts', 'c:/repo/src/a.ts', 'file:///C:/repo/src/a.ts', '/@fs/C:/repo/src/a.ts?import']) {
      expect(mapLocation(loc, 'run', winCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
    }
  });

  it('keeps a Windows device prefix and never cuts a file event at a question mark', () => {
    for (const use of ['read', 'run'] as const) {
      expect(mapLocation('\\\\?\\C:\\repo\\src\\a.ts', use, winCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
      expect(mapLocation('//?/C:/repo/src/a.ts', use, winCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.ts'] });
    }
    expect(mapLocation('/repo/src/a.json?x', 'read', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.json?x'] });
    expect(mapLocation('/repo/src/a.json?x', 'run', npmCtx)).toEqual({ kind: 'nodes', nodes: ['f:src/a.json'] });
  });

  it('ignores node: builtins and Node internal script ids', () => {
    expect(mapLocation('node:fs', 'run', npmCtx)).toEqual({ kind: 'none', why: 'node' });
    expect(mapLocation('node:internal/modules/run_main', 'run', npmCtx)).toEqual({ kind: 'none', why: 'node' });
    expect(mapLocation('internal/modules/cjs/loader', 'run', npmCtx)).toEqual({ kind: 'none', why: 'node' });
  });

  it('ignores paths outside the repository', () => {
    expect(mapLocation('/elsewhere/x.js', 'read', npmCtx)).toEqual({ kind: 'none', why: 'outside' });
    expect(mapLocation('file:///elsewhere/x.js', 'run', npmCtx)).toEqual({ kind: 'none', why: 'outside' });
    expect(mapLocation('D:\\elsewhere\\x.js', 'run', winCtx)).toEqual({ kind: 'none', why: 'outside' });
  });

  it.each([
    'src/a.ts',
    './src/a.ts',
    'lodash',
    '/@id/lodash',
    'vite/client',
    '@vite/env',
    'http://localhost:5173/src/a.ts',
    'wasm://wasm/abc',
    'blob:nodedata:abc',
    'evalmachine.<anonymous>',
    '[eval]',
    '',
    'file:relative/path',
  ])('marks non-absolute script id %j as unmapped rather than outside', (id) => {
    expect(mapLocation(id, 'run', npmCtx)).toEqual({ kind: 'unmapped', detail: id });
  });

  it('maps npm packages by last node_modules install location', () => {
    expect(mapLocation('/repo/node_modules/lodash/index.js', 'run', npmCtx)).toEqual({
      kind: 'nodes',
      nodes: ['p:npm:node_modules/lodash'],
    });
    expect(mapLocation('/repo/node_modules/a/node_modules/b/x.js', 'run', npmCtx)).toEqual({
      kind: 'nodes',
      nodes: ['p:npm:node_modules/a/node_modules/b'],
    });
  });

  it('maps pnpm packages to their name nodes', () => {
    expect(mapLocation('/repo/node_modules/.pnpm/foo@1.0.0/node_modules/foo/i.js', 'run', pnpmCtx)).toEqual({
      kind: 'nodes',
      nodes: ['p:pnpm:foo@*'],
    });
    expect(mapLocation('/repo/node_modules/.pnpm/@s+bar@2.0.0/node_modules/@s/bar/i.js', 'run', pnpmCtx)).toEqual({
      kind: 'nodes',
      nodes: ['p:pnpm:@s/bar@*'],
    });
  });

  it('maps a script through a workspace link to the file behind it', () => {
    const npmLinksLock = JSON.stringify({
      name: 'repo',
      lockfileVersion: 3,
      packages: {
        '': { name: 'repo', workspaces: ['packages/*'] },
        'packages/pkg': { name: '@scope/pkg', version: '1.0.0' },
        'node_modules/@scope/pkg': { resolved: 'packages/pkg', link: true },
        'node_modules/@scope/ext': { resolved: '../outside', link: true },
        'node_modules/@scope/empty': { link: true },
      },
    });
    const npmLinkCtx = makeContext({
      'package-lock.json': npmLinksLock,
      'packages/pkg/index.js': 'export const p = 1;',
    });
    expect(mapLocation('/repo/node_modules/@scope/pkg/index.js', 'run', npmLinkCtx)).toEqual({
      kind: 'nodes',
      nodes: ['f:packages/pkg/index.js'],
    });
    expect(mapLocation('/repo/node_modules/@scope/pkg/index.js', 'read', npmLinkCtx)).toEqual({
      kind: 'nodes',
      nodes: ['p:npm:node_modules/@scope/pkg'],
    });
    expect(mapLocation('/repo/node_modules/@scope/ext/index.js', 'run', npmLinkCtx)).toEqual({
      kind: 'unmapped',
      detail: 'node_modules/@scope/ext/index.js',
    });
    expect(mapLocation('/repo/node_modules/@scope/empty/index.js', 'run', npmLinkCtx)).toEqual({
      kind: 'unmapped',
      detail: 'node_modules/@scope/empty/index.js',
    });

    const pnpmLinksLock = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      "      '@scope/pkg':",
      '        specifier: workspace:*',
      '        version: link:packages/pkg',
      "      '@scope/dup':",
      '        specifier: workspace:*',
      '        version: link:packages/dup1',
      '  apps/web:',
      '    dependencies:',
      "      '@scope/dup':",
      '        specifier: workspace:*',
      '        version: link:../../packages/dup2',
      '',
    ].join('\n');
    const pnpmLinkCtx = makeContext({
      'pnpm-lock.yaml': pnpmLinksLock,
      'packages/pkg/index.js': 'export const p = 1;',
    });
    expect(mapLocation('/repo/node_modules/@scope/pkg/index.js', 'run', pnpmLinkCtx)).toEqual({
      kind: 'nodes',
      nodes: ['f:packages/pkg/index.js', 'p:pnpm:@scope/pkg@*'],
    });
    expect(mapLocation('/repo/node_modules/@scope/pkg/index.js', 'read', pnpmLinkCtx)).toEqual({
      kind: 'nodes',
      nodes: ['p:pnpm:@scope/pkg@*'],
    });
    expect(mapLocation('/repo/node_modules/@scope/dup/index.js', 'run', pnpmLinkCtx)).toEqual({
      kind: 'unmapped',
      detail: 'node_modules/@scope/dup/index.js',
    });
  });

  it('a module that Vite makes itself is no file', () => {
    const ctx = makeContext({ 'src/a.ts': '' });
    for (const id of ['__vite-browser-external:fs', '__vite-browser-external:node:url', '\0vite/dynamic-import-helper.js', '\0vite\\dynamic-import-helper.js', 'util']) {
      expect(mapLocation(id, 'run', ctx), id).toEqual({ kind: 'none', why: 'runner' });
    }
    for (const id of ['__vite-browser-external', '__vite-browser-external:./a.js', '\0vite/other.js', '\0plugin/dynamic-import-helper.js']) {
      expect(mapLocation(id, 'run', ctx).kind, id).toBe('unmapped');
    }
    expect(mapLocation('util', 'read', ctx).kind).toBe('unmapped');
  });

  it('maps a virtual-store copy of the root package, which a member links', () => {
    const lock = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .: {}',
      '  adapters/one:',
      '    dependencies:',
      '      foo:',
      '        specifier: workspace:*',
      '        version: link:../..',
      'packages:',
      '  foo@1.0.0:',
      '    resolution: {integrity: sha512-foo}',
      'snapshots:',
      '  foo@1.0.0: {}',
      '',
    ].join('\n');
    const ctx = makeContext({
      'package.json': '{"name":"foo"}',
      'pnpm-workspace.yaml': "packages:\n  - 'adapters/*'\n",
      'pnpm-lock.yaml': lock,
      'adapters/one/package.json': '{"name":"one"}',
      'index.js': 'root',
    });
    expect(mapLocation('/repo/node_modules/.pnpm/foo@1.0.0/node_modules/foo/index.js', 'run', ctx)).toEqual({
      kind: 'nodes',
      nodes: ['f:index.js', 'p:pnpm:foo@*'],
    });
  });

  it('maps a virtual-store copy of a name that is also linked to its name node', () => {
    const pnpmDualLock = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      '      foo:',
      '        specifier: 1.0.0',
      '        version: 1.0.0',
      '  packages/app:',
      '    dependencies:',
      '      foo:',
      '        specifier: link:../../forks/foo',
      '        version: link:../../forks/foo',
      'packages:',
      '  foo@1.0.0:',
      '    resolution: {integrity: sha512-foo}',
      'snapshots:',
      '  foo@1.0.0: {}',
      '',
    ].join('\n');
    const ctx = makeContext({
      'package.json': '{"name":"r"}',
      'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
      'pnpm-lock.yaml': pnpmDualLock,
      'packages/app/package.json': '{"name":"app"}',
      'forks/foo/index.js': 'fork',
    });
    const result = mapLocation('/repo/node_modules/.pnpm/foo@1.0.0/node_modules/foo/index.js', 'run', ctx);
    expect(result).toEqual({
      kind: 'nodes',
      nodes: ['f:forks/foo/index.js', 'p:pnpm:foo@*'],
    });

    const yarnDualLock = [
      '__metadata:',
      '  version: 8',
      '  cacheKey: 10c0',
      '',
      '"foo@npm:1.0.0":',
      '  version: 1.0.0',
      '  resolution: "foo@npm:1.0.0"',
      '  checksum: 10c0/foo',
      '  languageName: node',
      '  linkType: hard',
      '',
      '"foo@workspace:packages/foo":',
      '  version: 0.0.0-use.local',
      '  resolution: "foo@workspace:packages/foo"',
      '  languageName: unknown',
      '  linkType: soft',
      '',
      '"bar@npm:1.0.0":',
      '  version: 1.0.0',
      '  resolution: "bar@npm:1.0.0"',
      '  dependencies:',
      '    foo: "npm:1.0.0"',
      '  checksum: 10c0/bar',
      '  languageName: node',
      '  linkType: hard',
      '',
      '"root@workspace:.":',
      '  version: 0.0.0-use.local',
      '  resolution: "root@workspace:."',
      '  dependencies:',
      '    bar: "npm:1.0.0"',
      '    foo: "workspace:packages/foo"',
      '  languageName: unknown',
      '  linkType: soft',
      '',
    ].join('\n');
    const yarnCtx = makeContext({
      'package.json': '{"name":"root","workspaces":["packages/*"]}',
      'yarn.lock': yarnDualLock,
      'packages/foo/package.json': '{"name":"foo"}',
      'packages/foo/index.js': 'ws',
    });
    expect(mapLocation('/repo/node_modules/bar/node_modules/foo/index.js', 'run', yarnCtx)).toEqual({
      kind: 'nodes',
      nodes: ['f:packages/foo/index.js', 'p:yarn:foo@*'],
    });
  });

  it('marks unowned node_modules paths as unmapped', () => {
    expect(mapLocation('/repo/node_modules/nobody/i.js', 'run', npmCtx)).toEqual({
      kind: 'unmapped',
      detail: 'node_modules/nobody/i.js',
    });
    expect(mapLocation('/repo/node_modules/nobody/i.js', 'run', pnpmCtx)).toEqual({
      kind: 'unmapped',
      detail: 'node_modules/nobody/i.js',
    });
  });

  it('maps node_modules below a nested project to no package node', () => {
    expect(mapLocation('/repo/tools/x/node_modules/lodash/index.js', 'run', npmNestedCtx)).toEqual({
      kind: 'unmapped',
      detail: 'tools/x/node_modules/lodash/index.js',
    });
    expect(mapLocation('/repo/tools/x/node_modules/lodash/index.js', 'read', npmNestedCtx)).toEqual({
      kind: 'unmapped',
      detail: 'tools/x/node_modules/lodash/index.js',
    });
    expect(
      mapLocation('/repo/tools/x/node_modules/.pnpm/foo@1.0.0/node_modules/foo/i.js', 'run', pnpmNestedCtx),
    ).toEqual({
      kind: 'unmapped',
      detail: 'tools/x/node_modules/.pnpm/foo@1.0.0/node_modules/foo/i.js',
    });
    expect(mapLocation('/repo/tools/x/node_modules/foo/i.js', 'read', pnpmNestedCtx)).toEqual({
      kind: 'unmapped',
      detail: 'tools/x/node_modules/foo/i.js',
    });
  });

  it('ignores bookkeeping on read, but flags it as unmapped on run', () => {
    expect(mapLocation('/repo/node_modules/.vite/vitest/deps/x.js', 'read', npmCtx)).toEqual({
      kind: 'none',
      why: 'bookkeeping',
    });
    expect(mapLocation('/repo/node_modules/.vite/vitest/deps/x.js', 'run', npmCtx)).toEqual({
      kind: 'unmapped',
      detail: 'node_modules/.vite/vitest/deps/x.js',
    });
  });

  it('ignores a bookkeeping prefix that holds a tracked file', () => {
    const ctx = makeContext(
      { 'package-lock.json': NPM_LOCK, 'src/a.ts': 'export const a = 1;' },
      { bookkeeping: ['/repo/src'] },
    );
    expect(mapLocation('/repo/src/a.ts', 'read', ctx)).toEqual({
      kind: 'nodes',
      nodes: ['f:src/a.ts'],
    });
  });

  it('matches bookkeeping prefixes only on segment boundaries', () => {
    const ctx = makeContext(
      { 'package-lock.json': NPM_LOCK, 'src/a.ts': 'export const a = 1;' },
      { bookkeeping: ['/repo/.cache'] },
    );
    expect(mapLocation('/repo/.cache/x.json', 'read', ctx)).toEqual({
      kind: 'none',
      why: 'bookkeeping',
    });
    expect(mapLocation('/repo/.cache-fixtures/data.json', 'read', ctx)).toEqual({
      kind: 'nodes',
      nodes: ['f:.cache-fixtures/data.json'],
    });
  });

  it('marks virtual and data: ids as unmapped without their query', () => {
    expect(mapLocation('\0virtual:x', 'run', npmCtx)).toEqual({ kind: 'unmapped', detail: '\0virtual:x' });
    expect(mapLocation('virtual:x?v=1', 'run', npmCtx)).toEqual({ kind: 'unmapped', detail: 'virtual:x' });
    expect(mapLocation('/@id/__x00__virtual:x?t=9', 'run', npmCtx)).toEqual({
      kind: 'unmapped',
      detail: '/@id/__x00__virtual:x',
    });
    expect(mapLocation('data:text/javascript,1', 'run', npmCtx)).toEqual({
      kind: 'unmapped',
      detail: 'data:text/javascript,1',
    });
  });
});

describe('packageNode', () => {
  it('treats dot-prefixed entries as non-packages and resolves yarn name nodes', () => {
    const yarnLock = ['__metadata:', '  version: 8', 'foo@npm:1.0.0:', '  version: 1.0.0', '  resolution: "foo@npm:1.0.0"', ''].join('\n');
    const yarnRepo = fakeRepo({ 'yarn.lock': yarnLock });
    const lockfile = readLockfile(yarnRepo.vfs);
    expect(packageNode('node_modules/.bin/tsc', lockfile, [])).toBeNull();
    expect(packageNode('node_modules/foo/index.js', lockfile, [])).toBe('p:yarn:foo@*');
  });
});
