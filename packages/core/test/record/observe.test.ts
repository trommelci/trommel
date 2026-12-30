import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { fileHash, listingHash, readLockfile } from '../../src/graph/static.ts';
import { nestedProjects } from '../../src/lockfile/nested.ts';
import type { FileEvent } from '../../src/record/evidence.ts';
import { distinctEvents, observe, type ObserveContext } from '../../src/record/observe.ts';
import { fakeRepo } from '../graph/fake-repo.ts';

const NPM_LOCK = JSON.stringify({
  name: 'repo',
  lockfileVersion: 3,
  packages: {
    '': { name: 'repo', dependencies: { lodash: '^4.17.21' } },
    'node_modules/lodash': { version: '4.17.21', integrity: 'sha512-lodash' },
  },
});

function makeObserveContext(
  overrides: {
    worktreeOid?: (path: string) => string | null;
    ignored?: (path: string) => boolean;
    bookkeeping?: readonly string[];
  } = {},
): ObserveContext {
  const repo = fakeRepo({
    'package-lock.json': NPM_LOCK,
    'src/a.json': '{"a":1}',
    'src/b.json': '{"b":2}',
    'src/exec.sh': { mode: '100755', content: '#!/bin/sh\necho hi\n' },
    'fixtures/one.txt': 'one',
    'link.json': { mode: '120000', content: 'src/a.json' },
  });
  return {
    root: '/repo',
    index: repo.index,
    lockfile: readLockfile(repo.vfs),
    nested: [],
    bookkeeping: overrides.bookkeeping ?? [],
    worktreeOid: overrides.worktreeOid ?? ((path) => repo.index.entry(path)?.oid ?? null),
    ignored: overrides.ignored ?? ((path) => path === 'dist' || path.startsWith('dist/')),
  };
}

const readEvent = (path: string, overrides: Partial<FileEvent> = {}): FileEvent => ({
  op: 'read',
  path,
  real: path,
  found: 'file',
  t: 1,
  ...overrides,
});

describe('observe', () => {
  it("a read of a tracked file with S's bytes", () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/src/a.json')], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:src/a.json']));
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set(['src/a.json']));
    expect(res.ran).toEqual(new Set());
  });

  it('compares tracked executable files by git blob oid rather than mode-prefixed hash', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/src/exec.sh')], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:src/exec.sh']));
    expect(res.flags).toEqual([]);
  });

  it('a read of a tracked file the run changed', () => {
    const ctx = makeObserveContext({
      worktreeOid: (path) => (path === 'src/a.json' ? 'f'.repeat(40) : null),
    });
    const res = observe([readEvent('/repo/src/a.json')], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:src/a.json']));
    expect(res.flags).toEqual([['modified-read', 'src/a.json']]);
    expect(res.fsRead).toEqual(new Set(['src/a.json']));
  });

  it('a read of a file S lacks', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/src/new.json')], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:src/new.json']));
    expect(res.flags).toEqual([['untracked-read', 'src/new.json']]);
    expect(res.fsRead).toEqual(new Set(['src/new.json']));
  });

  it('a read after a write the record holds is an output', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 1 },
        readEvent('/repo/out.json', { t: 2 }),
      ],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set());
  });

  it('a read through a symlink the test made keeps the target\'s dependency', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/tmp/t1', real: '/tmp/t1', found: 'dir', t: 1 },
        { op: 'write', path: '/tmp/t1/link', real: '/tmp/t1/link', found: 'dir', t: 2 },
        { op: 'read', path: '/tmp/t1/link/one.txt', real: '/repo/fixtures/one.txt', found: 'file', t: 3 },
      ],
      [],
      ctx,
    );
    expect(res.nodes).toContain('f:fixtures/one.txt');
    expect(res.flags).toEqual([]);
  });

  it("a symlink write whose real is the link's target still counts the read as an output: the hooks must give the entry's own location", () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/tmp/t1', real: '/tmp/t1', found: 'dir', t: 1 },
        { op: 'write', path: '/tmp/t1/link', real: '/repo/fixtures', found: 'dir', t: 2 },
        { op: 'read', path: '/tmp/t1/link/one.txt', real: '/repo/fixtures/one.txt', found: 'file', t: 3 },
      ],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([]);
  });

  it('a write then a read through the same link is still an output', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/tmp/t1/link/new.txt', real: '/repo/fixtures/new.txt', found: 'file', t: 1 },
        { op: 'read', path: '/tmp/t1/link/new.txt', real: '/repo/fixtures/new.txt', found: 'file', t: 2 },
      ],
      [],
      ctx,
    );
    // The write needed its folder, and that is all.
    expect(res.nodes).toEqual(new Set(['d:fixtures']));
    expect(res.flags).toEqual([]);
  });

  it('a read under a directory the test made, with no link, is still an output', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/tmp/t2', real: '/tmp/t2', found: 'dir', t: 1 },
        { op: 'write', path: '/tmp/t2/a.txt', real: '/tmp/t2/a.txt', found: 'file', t: 2 },
        readEvent('/tmp/t2/a.txt', { t: 3 }),
      ],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([]);
  });

  it('a read before the write is not', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        readEvent('/repo/out.json', { t: 1 }),
        { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 2 },
      ],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:out.json']));
    expect(res.flags).toEqual([['untracked-read', 'out.json']]);
    expect(res.fsRead).toEqual(new Set(['out.json']));
  });

  it('a write in an event the record does not hold makes no output', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/out.json', { t: 2 })], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:out.json']));
    expect(res.flags).toEqual([['untracked-read', 'out.json']]);
    expect(res.fsRead).toEqual(new Set(['out.json']));
  });

  it("a read after another test's later write is flagged", () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 1 },
        readEvent('/repo/out.json', { t: 3 }),
      ],
      [],
      ctx,
      [{ op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 2 }],
    );
    expect(res.nodes).toEqual(new Set(['f:out.json']));
    expect(res.flags).toEqual([['untracked-read', 'out.json']]);
    expect(res.fsRead).toEqual(new Set(['out.json']));

    const trackedRes = observe(
      [
        { op: 'write', path: '/repo/src/a.json', real: '/repo/src/a.json', found: 'file', t: 1 },
        readEvent('/repo/src/a.json', { t: 3 }),
      ],
      [],
      ctx,
      [{ op: 'remove', path: '/repo/src/a.json', real: '/repo/src/a.json', found: null, t: 2 }],
    );
    expect(trackedRes.nodes).toEqual(new Set(['d:src', 'f:src/a.json']));
    expect(trackedRes.flags).toEqual([['modified-read', 'src/a.json']]);
    expect(trackedRes.fsRead).toEqual(new Set(['src/a.json']));
  });

  it('a read after another test removes its directory is flagged', () => {
    const ctx = makeObserveContext();
    const own: FileEvent[] = [
      { op: 'write', path: '/repo/out/x.json', real: '/repo/out/x.json', found: 'file', t: 1 },
      { op: 'read', path: '/repo/out/x.json', real: '/repo/out/x.json', found: null, t: 3 },
    ];
    const res = observe(own, [], ctx, [{ op: 'remove', path: '/repo/out', real: '/repo/out', found: null, t: 2 }]);
    expect(res.flags).toEqual([['untracked-read', 'out/x.json']]);

    const kept = observe(own, [], ctx);
    expect(kept.flags).toEqual([]);
  });

  it('a removal of an ancestor in another case undoes an output', () => {
    const ctx = makeObserveContext();
    const own: FileEvent[] = [
      { op: 'write', path: '/repo/out/x.json', real: '/repo/out/x.json', found: 'file', t: 1 },
      { op: 'read', path: '/repo/out/x.json', real: '/repo/out/x.json', found: null, t: 3 },
    ];
    const res = observe(own, [], ctx, [{ op: 'remove', path: '/repo/OUT', real: '/repo/OUT', found: null, t: 2 }]);
    expect(res.flags).toEqual([['untracked-read', 'out/x.json']]);
    // The same path in another case, written by another test, is the same path too.
    const same = observe(own, [], ctx, [{ op: 'write', path: '/repo/Out/X.json', real: '/repo/Out/X.json', found: 'file', t: 2 }]);
    expect(same.flags).toEqual([['untracked-read', 'out/x.json']]);
    // A record's own write does not undo an output of a path that differs in case.
    const folded = observe(
      [
        { op: 'write', path: '/repo/OUT/x.json', real: '/repo/OUT/x.json', found: 'file', t: 1 },
        { op: 'read', path: '/repo/out/x.json', real: '/repo/out/x.json', found: 'file', t: 3 },
      ],
      [],
      ctx,
    );
    expect(folded.flags).toEqual([['untracked-read', 'out/x.json']]);
  });

  it('a read after another test renames onto its directory is flagged', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/repo/out/x.json', real: '/repo/out/x.json', found: 'file', t: 1 },
        { op: 'read', path: '/repo/out/x.json', real: '/repo/out/x.json', found: 'file', t: 3 },
      ],
      [],
      ctx,
      [{ op: 'write', path: '/repo/out', real: '/repo/out', found: 'dir', t: 2 }],
    );
    expect(res.flags).toEqual([['untracked-read', 'out/x.json']]);
  });

  it("a read after the record's own last write is still an output", () => {
    const ctx = makeObserveContext();
    const res = observe(
      [
        { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 2 },
        readEvent('/repo/out.json', { t: 3 }),
      ],
      [],
      ctx,
      [
        { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 1 },
        { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 4 },
      ],
    );
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set());
  });

  it('a stat miss where S has the file', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [{ op: 'stat', path: '/repo/src/a.json', real: null, found: null, t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:src', 'f:src/a.json', 'd:src/a.json']));
    expect(res.flags).toEqual([['modified-read', 'src/a.json']]);
    expect(res.fsRead).toEqual(new Set());
  });

  it('a stat miss where S has nothing', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [{ op: 'stat', path: '/repo/src/nope.ts', real: null, found: null, t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:src', 'f:src/nope.ts', 'd:src/nope.ts']));
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set());
  });

  it('a miss depends on each ancestor of its path', () => {
    const ctx = makeObserveContext();
    const miss = observe(
      [{ op: 'stat', path: '/repo/x/y.json', real: '/repo/x/y.json', found: null, t: 1 }],
      [],
      ctx,
    );
    expect(miss.nodes).toEqual(new Set(['f:x', 'f:x/y.json', 'd:x/y.json']));
    expect(miss.flags).toEqual([]);

    const deep = observe(
      [{ op: 'read', path: '/repo/a/b/c.json', real: '/repo/a/b/c.json', found: null, t: 1 }],
      [],
      ctx,
    );
    expect(deep.nodes).toEqual(new Set(['f:a', 'f:a/b', 'f:a/b/c.json', 'd:a/b/c.json']));
    expect(deep.flags).toEqual([]);
  });

  it('a missing folder that comes to be there changes a node of the record', () => {
    const before = fakeRepo({ 'src/a.ts': '' });
    const after = fakeRepo({ 'src/a.ts': '', 'src/plugins/x.js': '' });
    for (const op of ['stat', 'list', 'read'] as const) {
      const { nodes, flags } = observe(
        [{ op, path: '/repo/src/plugins', real: '/repo/src/plugins', found: null, t: 1 }],
        [],
        { ...makeObserveContext(), index: before.index },
      );
      expect(flags).toEqual([]);
      const changed = [...nodes].filter((node) =>
        node.startsWith('d:')
          ? listingHash(before.index, node.slice(2)) !== listingHash(after.index, node.slice(2))
          : fileHash(before.index, node.slice(2)) !== fileHash(after.index, node.slice(2)),
      );
      expect(changed).toEqual(['d:src/plugins']);
    }
  });

  it('a write that needed its path to be absent depends on that, and is still the output of the test', () => {
    const ctx = makeObserveContext();
    const made = { op: 'write', path: '/repo/out', real: '/repo/out', found: 'dir', t: 1 } as const;
    const list = { op: 'list', path: '/repo/out', real: '/repo/out', found: 'dir', names: ['x'], t: 2 } as const;
    expect(observe([{ ...made, created: true }, list], [], ctx).nodes).toEqual(new Set(['f:out', 'd:out']));
    expect(observe([{ ...made, created: true }, list], [], ctx).flags).toEqual([]);
    expect(observe([made, list], [], ctx).nodes).toEqual(new Set());
  });

  it('a write depends on its folder, where S has one', () => {
    const ctx = makeObserveContext();
    const write = (path: string) => observe([{ op: 'write', path: `/repo/${path}`, real: `/repo/${path}`, found: 'file', t: 1 }], [], ctx);
    expect(write('fixtures/x.txt').nodes).toEqual(new Set(['d:fixtures']));
    expect(write('fixtures/one.txt').nodes).toEqual(new Set(['d:fixtures']));
    // The run made the folder, or it is the root, which is always there.
    expect(write('out/x.txt').nodes).toEqual(new Set());
    expect(write('x.txt').nodes).toEqual(new Set());
    expect(write('fixtures/x.txt').flags).toEqual([]);
  });

  it("a removal depends on S's entry, and on nothing else", () => {
    const ctx = makeObserveContext();
    const remove = (path: string) => observe([{ op: 'remove', path: `/repo/${path}`, real: `/repo/${path}`, found: null, t: 1 }], [], ctx);
    expect(remove('src/a.json').nodes).toEqual(new Set(['f:src/a.json']));
    expect(remove('fixtures').nodes).toEqual(new Set(['d:fixtures']));
    expect(remove('out/x.json').nodes).toEqual(new Set());
    expect(remove('src/a.json').flags).toEqual([]);
  });

  it('maps a stat of a directory S holds as a tree to d:<path>', () => {
    const ctx = makeObserveContext();
    const hit = observe([{ op: 'stat', path: '/repo/fixtures', real: '/repo/fixtures', found: 'dir', t: 1 }], [], ctx);
    expect(hit.nodes).toEqual(new Set(['d:fixtures']));
    expect(hit.flags).toEqual([]);

    const miss = observe([{ op: 'stat', path: '/repo/fixtures', real: null, found: null, t: 1 }], [], ctx);
    expect(miss.nodes).toEqual(new Set(['d:fixtures', 'f:fixtures']));
    expect(miss.flags).toEqual([['modified-read', 'd:fixtures']]);
  });

  it('a stat of a tracked file the run changed', () => {
    const base = makeObserveContext();
    const ctx = makeObserveContext({
      worktreeOid: (path) => (path === 'src/a.json' ? 'f'.repeat(40) : base.index.entry(path)?.oid ?? null),
    });
    const res = observe(
      [{ op: 'stat', path: '/repo/src/a.json', real: '/repo/src/a.json', found: 'file', t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:src/a.json']));
    expect(res.flags).toEqual([['modified-read', 'src/a.json']]);
  });

  it("what Vitest's search for test files lists in an ignored folder is left out, and nothing else is", () => {
    const ctx = makeObserveContext();
    const list = (path: string, search = true) => {
      const event: FileEvent = { op: 'list', path: `/repo/${path}`, real: `/repo/${path}`, found: 'dir', names: ['x.js'], t: 1 };
      return observe([search ? { ...event, by: 'runner' } : event], [], ctx);
    };
    expect(list('dist').nodes).toEqual(new Set());
    expect(list('dist').flags).toEqual([]);
    expect(list('dist', false).flags).toEqual([['untracked-read', 'd:dist']]);
    expect(list('made').flags).toEqual([['untracked-read', 'd:made']]);
    expect(list('fixtures').nodes).toEqual(new Set(['d:fixtures']));
    expect(list('fixtures').flags).toEqual([
      ['modified-read', 'd:fixtures'],
      ['untracked-read', 'd:fixtures'],
    ]);
  });

  it('a listing with an ignored extra name', () => {
    const ctx = makeObserveContext();
    const rootNames = [...ctx.index.children('').keys(), 'dist'];
    const res = observe(
      [{ op: 'list', path: '/repo', real: '/repo', found: 'dir', names: rootNames, t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['d:']));
    expect(res.flags).toEqual([]);
  });

  it('a root listing that also holds .git adds no flag (DECISIONS 66 item 13)', () => {
    const ctx = makeObserveContext();
    const rootNames = [...ctx.index.children('').keys(), '.git'];
    const res = observe([{ op: 'list', path: '/repo', real: '/repo', found: 'dir', names: rootNames, t: 1 }], [], ctx);
    expect(res.nodes).toEqual(new Set(['d:']));
    expect(res.flags).toEqual([]);
  });

  it('a root listing with .git and an untracked name is still flagged', () => {
    const ctx = makeObserveContext();
    const rootNames = [...ctx.index.children('').keys(), '.git', 'extra'];
    const res = observe([{ op: 'list', path: '/repo', real: '/repo', found: 'dir', names: rootNames, t: 1 }], [], ctx);
    expect(res.flags).toEqual([['untracked-read', 'd:']]);
  });

  it('a .git in the listing of another directory is still flagged', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [{ op: 'list', path: '/repo/fixtures', real: '/repo/fixtures', found: 'dir', names: ['one.txt', '.git'], t: 1 }],
      [],
      ctx,
    );
    expect(res.flags).toEqual([['untracked-read', 'd:fixtures']]);
  });

  it('a listing with an untracked extra name', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [{ op: 'list', path: '/repo/fixtures', real: '/repo/fixtures', found: 'dir', names: ['one.txt', 'two.txt'], t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['d:fixtures']));
    expect(res.flags).toEqual([['untracked-read', 'd:fixtures']]);
  });

  it('a listing that misses a name of S', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [{ op: 'list', path: '/repo/fixtures', real: '/repo/fixtures', found: 'dir', names: [], t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['d:fixtures']));
    expect(res.flags).toEqual([['modified-read', 'd:fixtures']]);
  });

  it('a read through a symlink compares bytes at the realpath', () => {
    const cleanCtx = makeObserveContext();
    const clean = observe(
      [readEvent('/repo/link.json', { real: '/repo/src/a.json' })],
      [],
      cleanCtx,
    );
    expect(clean.nodes).toEqual(new Set(['f:link.json', 'f:src/a.json']));
    expect(clean.flags).toEqual([]);
    expect(clean.fsRead).toEqual(new Set(['link.json', 'src/a.json']));

    const modifiedCtx = makeObserveContext({
      worktreeOid: (path) => (path === 'src/a.json' ? 'e'.repeat(40) : cleanCtx.index.entry(path)?.oid ?? null),
    });
    const modified = observe(
      [readEvent('/repo/link.json', { real: '/repo/src/a.json' })],
      [],
      modifiedCtx,
    );
    expect(modified.nodes).toEqual(new Set(['f:link.json', 'f:src/a.json']));
    expect(modified.flags).toEqual([['modified-read', 'src/a.json']]);
  });

  it('flags modified-read when reading a symlink where S holds a regular file', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/src/a.json', { real: '/repo/src/b.json' })], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:src/a.json', 'f:src/b.json']));
    expect(res.flags).toEqual([['modified-read', 'src/a.json']]);
  });

  it('flags modified-read when stating a symlink to a directory where S holds a regular file', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [{ op: 'stat', path: '/repo/src/a.json', real: '/repo/fixtures', found: 'dir', t: 1 }],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:src/a.json', 'd:fixtures']));
    expect(res.flags).toEqual([['modified-read', 'src/a.json']]);
  });

  it('flags modified-read when a tracked symlink is retargeted', () => {
    const base = makeObserveContext();
    const ctx = makeObserveContext({
      worktreeOid: (path) => (path === 'link.json' ? 'd'.repeat(40) : base.index.entry(path)?.oid ?? null),
    });
    const res = observe([readEvent('/repo/link.json', { real: '/repo/src/b.json' })], [], ctx);
    expect(res.nodes).toEqual(new Set(['f:link.json', 'f:src/b.json']));
    expect(res.flags).toEqual([['modified-read', 'link.json']]);
  });

  it('a miss through a tracked symlinked directory is flagged', () => {
    const repo = fakeRepo({
      'data/one.json': '1',
      link: { mode: '120000', content: 'data' },
    });
    const ctx: ObserveContext = {
      root: '/repo',
      index: repo.index,
      lockfile: readLockfile(repo.vfs),
      nested: [],
      bookkeeping: [],
      worktreeOid: (path) => repo.index.entry(path)?.oid ?? null,
      ignored: () => false,
    };

    const readMiss = observe(
      [{ op: 'read', path: '/repo/link/x.json', real: '/repo/data/x.json', found: null, t: 1 }],
      [],
      ctx,
    );
    expect(readMiss.flags).toEqual([['untracked-read', 'link/x.json']]);
    expect(readMiss.nodes).toEqual(new Set(['f:link', 'f:link/x.json', 'd:link/x.json', 'f:data', 'f:data/x.json', 'd:data/x.json']));

    const statMiss = observe(
      [{ op: 'stat', path: '/repo/link/x.json', real: '/repo/data/x.json', found: null, t: 1 }],
      [],
      ctx,
    );
    expect(statMiss.flags).toEqual([['untracked-read', 'link/x.json']]);
    expect(statMiss.nodes).toEqual(new Set(['f:link', 'f:link/x.json', 'd:link/x.json', 'f:data', 'f:data/x.json', 'd:data/x.json']));

    const listMiss = observe(
      [{ op: 'list', path: '/repo/link/sub', real: '/repo/data/sub', found: null, t: 1 }],
      [],
      ctx,
    );
    expect(listMiss.flags).toEqual([['untracked-read', 'link/sub']]);
    expect(listMiss.nodes).toEqual(new Set(['d:link/sub', 'f:link/sub', 'f:link', 'd:data/sub', 'f:data/sub', 'f:data']));
  });

  it('a read through a symlinked root maps through real', () => {
    const ctx = makeObserveContext();
    const res = observe(
      [readEvent('/work/repo/src/a.json', { real: '/repo/src/a.json' })],
      [],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:src/a.json']));
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set(['src/a.json']));
    expect(res.external).toEqual([]);
  });

  it('a read of a package file', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/node_modules/lodash/package.json')], [], ctx);
    expect(res.nodes).toEqual(new Set(['p:npm:node_modules/lodash']));
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set());
  });

  it('a read in node_modules that no node owns', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/repo/node_modules/nobody/x.json')], [], ctx);
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([['untracked-read', 'node_modules/nobody/x.json']]);
    expect(res.fsRead).toEqual(new Set());
  });

  it('a miss in node_modules that no node owns depends on the lockfile', () => {
    const rootCtx = makeObserveContext();
    const rootMiss = observe(
      [{ op: 'read', path: '/repo/node_modules/nobody/x.js', real: '/repo/node_modules/nobody/x.js', found: null, t: 1 }],
      [],
      rootCtx,
    );
    expect(rootMiss.nodes).toEqual(
      new Set(['f:node_modules', 'f:node_modules/nobody', 'f:node_modules/nobody/x.js', 'p:npm:#lockfile']),
    );
    expect(rootMiss.flags).toEqual([]);

    const nestedRepo = fakeRepo({
      'package-lock.json': NPM_LOCK,
      'tools/x/package-lock.json': NPM_LOCK,
    });
    const nestedCtx: ObserveContext = {
      root: '/repo',
      index: nestedRepo.index,
      lockfile: readLockfile(nestedRepo.vfs),
      nested: nestedProjects(nestedRepo.vfs.files(), []),
      bookkeeping: [],
      worktreeOid: () => null,
      ignored: () => false,
    };
    const nestedMiss = observe(
      [{ op: 'read', path: '/repo/tools/x/node_modules/nobody/x.js', real: '/repo/tools/x/node_modules/nobody/x.js', found: null, t: 1 }],
      [],
      nestedCtx,
    );
    expect(nestedMiss.nodes).toEqual(
      new Set([
        'f:tools',
        'f:tools/x',
        'f:tools/x/node_modules',
        'f:tools/x/node_modules/nobody',
        'f:tools/x/node_modules/nobody/x.js',
        'f:tools/x/package-lock.json',
      ]),
    );
    expect(nestedMiss.flags).toEqual([]);

    const noLockRepo = fakeRepo({ 'src/a.json': '{"a":1}' });
    const noLockCtx: ObserveContext = {
      root: '/repo',
      index: noLockRepo.index,
      lockfile: readLockfile(noLockRepo.vfs),
      nested: [],
      bookkeeping: [],
      worktreeOid: () => null,
      ignored: () => false,
    };
    const noLockMiss = observe(
      [{ op: 'read', path: '/repo/node_modules/nobody/x.js', real: '/repo/node_modules/nobody/x.js', found: null, t: 1 }],
      [],
      noLockCtx,
    );
    expect(noLockMiss.flags).toEqual([['untracked-read', 'node_modules/nobody/x.js']]);
  });

  it('maps a read whose realpath lies below a nested project as unmapped', () => {
    const nestedRepo = fakeRepo({
      'package-lock.json': NPM_LOCK,
      'tools/x/package-lock.json': NPM_LOCK,
      'link-nested.json': { mode: '120000', content: 'tools/x/node_modules/lodash/index.js' },
    });
    const ctx: ObserveContext = {
      root: '/repo',
      index: nestedRepo.index,
      lockfile: readLockfile(nestedRepo.vfs),
      nested: nestedProjects(nestedRepo.vfs.files(), []),
      bookkeeping: [],
      worktreeOid: (path) => nestedRepo.index.entry(path)?.oid ?? null,
      ignored: () => false,
    };
    const hit = observe(
      [readEvent('/repo/link-nested.json', { real: '/repo/tools/x/node_modules/lodash/index.js' })],
      [],
      ctx,
    );
    expect(hit.nodes).toEqual(new Set(['f:link-nested.json']));
    expect(hit.flags).toEqual([['untracked-read', 'tools/x/node_modules/lodash/index.js']]);

    const miss = observe(
      [{ op: 'read', path: '/repo/link-miss.json', real: '/repo/tools/x/node_modules/lodash/index.js', found: null, t: 1 }],
      [],
      ctx,
    );
    expect(miss.nodes).toEqual(
      new Set([
        'f:link-miss.json',
        'd:link-miss.json',
        'f:tools',
        'f:tools/x',
        'f:tools/x/node_modules',
        'f:tools/x/node_modules/lodash',
        'f:tools/x/node_modules/lodash/index.js',
        'f:tools/x/package-lock.json',
      ]),
    );
    expect(miss.flags).toEqual([['untracked-read', 'link-miss.json']]);
  });

  it('a miss of a relative path is flagged', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('missing/x.json', { found: null })], [], ctx);
    expect(res.flags).toEqual([['untracked-read', 'missing/x.json']]);
  });

  it('a relative miss with a node_modules segment is flagged', () => {
    const ctx = makeObserveContext();
    for (const form of ['node_modules/foo/x.js', '../node_modules/foo/x.js', './tools/x/node_modules/foo/x.js']) {
      const res = observe([readEvent(form, { found: null })], [], ctx);
      expect(res.flags, form).toEqual([['untracked-read', form]]);
      expect(res.nodes, form).toEqual(new Set());
    }
  });

  it('a read outside the repository', () => {
    const ctx = makeObserveContext();
    const res = observe([readEvent('/etc/hosts')], [], ctx);
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([]);
    expect(res.external).toEqual(['/etc/hosts']);
  });

  it('flags a relative script id instead of treating it as external', () => {
    const ctx = makeObserveContext();
    const res = observe([], ['src/a.ts'], ctx);
    expect(res.flags).toEqual([['unmapped-script', 'src/a.ts']]);
    expect(res.external).toEqual([]);
  });

  it('a script that maps to no node', () => {
    const ctx = makeObserveContext();
    const res = observe([], ['virtual:x'], ctx);
    expect(res.nodes).toEqual(new Set());
    expect(res.flags).toEqual([['unmapped-script', 'virtual:x']]);
    expect(res.ran).toEqual(new Set());
  });

  it('a script S lacks', () => {
    const ctx = makeObserveContext();
    const res = observe([], ['/repo/gen/x.js'], ctx);
    expect(res.nodes).toEqual(new Set(['f:gen/x.js']));
    expect(res.flags).toEqual([['untracked-read', 'gen/x.js']]);
    expect(res.ran).toEqual(new Set(['gen/x.js']));
  });

  it('normalizes Windows paths across reads, outputs, and external paths', () => {
    const repo = fakeRepo({ 'src/a.json': '{"a":1}' });
    const ctx: ObserveContext = {
      root: 'C:\\repo',
      index: repo.index,
      lockfile: readLockfile(repo.vfs),
      nested: [],
      bookkeeping: [],
      worktreeOid: (path) => repo.index.entry(path)?.oid ?? null,
      ignored: () => false,
    };
    const res = observe(
      [
        readEvent('C:\\repo\\src\\a.json', { real: 'c:/repo/src/a.json' }),
        { op: 'write', path: 'C:\\repo\\out.json', real: 'C:\\repo\\out.json', found: 'file', t: 1 },
        readEvent('c:/repo/out.json', { t: 2 }),
        readEvent('d:\\elsewhere\\..\\hosts'),
      ],
      ['file:///C:/repo/src/a.json'],
      ctx,
    );
    expect(res.nodes).toEqual(new Set(['f:src/a.json']));
    expect(res.flags).toEqual([]);
    expect(res.fsRead).toEqual(new Set(['src/a.json']));
    expect(res.ran).toEqual(new Set(['src/a.json']));
    expect(res.external).toEqual(['D:/hosts']);
  });

  describe('what the package manager writes about its own install (DECISIONS 66 item 16)', () => {
    const contextOf = (files: Record<string, string>): ObserveContext => {
      const repo = fakeRepo(files);
      return {
        root: '/repo',
        index: repo.index,
        lockfile: readLockfile(repo.vfs),
        nested: nestedProjects(repo.vfs.files(), []),
        bookkeeping: [],
        worktreeOid: (path) => repo.index.entry(path)?.oid ?? null,
        ignored: () => false,
      };
    };
    const dirStat = (path: string, overrides: Partial<FileEvent> = {}): FileEvent =>
      readEvent(path, { op: 'stat', found: 'dir', ...overrides });
    const STATE_FILES = ['.package-lock.json', '.modules.yaml', '.pnpm/lock.yaml', '.yarn-integrity', '.yarn-state.yml'];

    it('a stat that finds a node_modules folder depends on the lockfile', () => {
      const res = observe([dirStat('/repo/node_modules')], [], makeObserveContext());
      expect(res.nodes).toEqual(new Set(['f:node_modules', 'p:npm:#lockfile']));
      expect(res.flags).toEqual([]);
      const member = observe([dirStat('/repo/packages/a/node_modules')], [], makeObserveContext());
      expect(member.nodes).toEqual(new Set(['f:packages', 'f:packages/a', 'f:packages/a/node_modules', 'p:npm:#lockfile']));
      expect(member.flags).toEqual([]);
    });

    it.each(STATE_FILES)('a read and a stat of node_modules/%s depend on the lockfile', (name) => {
      for (const op of ['read', 'stat'] as const) {
        const res = observe([readEvent(`/repo/node_modules/${name}`, { op })], [], makeObserveContext());
        expect(res.nodes).toContain(`f:node_modules/${name}`);
        expect(res.nodes).toContain('p:npm:#lockfile');
        expect(res.flags).toEqual([]);
        expect(res.fsRead).toEqual(new Set());
      }
    });

    it('in a nested project depends on that project’s lockfile', () => {
      const ctx = contextOf({ 'package-lock.json': NPM_LOCK, 'tools/x/package-lock.json': NPM_LOCK });
      const res = observe(
        [dirStat('/repo/tools/x/node_modules'), readEvent('/repo/tools/x/node_modules/.package-lock.json')],
        [],
        ctx,
      );
      expect(res.nodes).toContain('f:tools/x/package-lock.json');
      expect(res.nodes).not.toContain('p:npm:#lockfile');
      expect(res.flags).toEqual([]);
    });

    it('stays flagged with no parsed lockfile', () => {
      const ctx = contextOf({ 'src/a.json': '{"a":1}' });
      const res = observe([dirStat('/repo/node_modules'), readEvent('/repo/node_modules/.package-lock.json')], [], ctx);
      expect(res.flags).toEqual([
        ['untracked-read', 'node_modules'],
        ['untracked-read', 'node_modules/.package-lock.json'],
      ]);
    });

    it('leaves a listing of node_modules as it is', () => {
      const res = observe([dirStat('/repo/node_modules', { op: 'list', names: [] })], [], makeObserveContext());
      expect(res.nodes).toEqual(new Set(['d:node_modules']));
      expect(res.flags).toEqual([['untracked-read', 'd:node_modules']]);
    });

    it('leaves any other file, and a folder no package owns, flagged', () => {
      const res = observe(
        [readEvent('/repo/node_modules/.other'), dirStat('/repo/node_modules/foo')],
        [],
        makeObserveContext(),
      );
      expect(res.nodes).toEqual(new Set());
      expect(res.flags).toEqual([
        ['untracked-read', 'node_modules/.other'],
        ['untracked-read', 'node_modules/foo'],
      ]);
    });

    it('still flags a file another test wrote', () => {
      const path = '/repo/node_modules/.package-lock.json';
      const write: FileEvent = { op: 'write', path, real: path, found: 'file', t: 1 };
      const res = observe([readEvent(path, { t: 2 })], [], makeObserveContext(), [write]);
      expect(res.flags).toEqual([['untracked-read', 'node_modules/.package-lock.json']]);
    });

    it('still flags a path S holds', () => {
      const ctx = contextOf({ 'package-lock.json': NPM_LOCK, 'node_modules/.package-lock.json': '{}' });
      const res = observe([readEvent('/repo/node_modules/.package-lock.json')], [], ctx);
      expect(res.flags).toEqual([['modified-read', 'node_modules/.package-lock.json']]);
    });

    it('keeps the listing node of a node_modules folder S holds', () => {
      const ctx = contextOf({ 'package-lock.json': NPM_LOCK, 'vendor/node_modules/a.js': 'a' });
      const res = observe([dirStat('/repo/vendor/node_modules')], [], ctx);
      expect(res.nodes).toContain('d:vendor/node_modules');
      expect(res.flags).toEqual([]);
    });

    it('does not apply when the real path is outside the root', () => {
      const res = observe(
        [
          dirStat('/repo/node_modules', { real: '/elsewhere/node_modules' }),
          readEvent('/repo/node_modules/.modules.yaml', { real: '/elsewhere/.modules.yaml' }),
        ],
        [],
        makeObserveContext(),
      );
      expect(res.nodes).not.toContain('p:npm:#lockfile');
      expect(res.flags).toEqual([
        ['untracked-read', 'node_modules'],
        ['untracked-read', 'node_modules/.modules.yaml'],
      ]);
    });
  });

  it('does not depend on the order of events or scripts', () => {
    const base = makeObserveContext();
    const ctx = makeObserveContext({
      worktreeOid: (path) => (path === 'src/b.json' ? 'e'.repeat(40) : base.index.entry(path)?.oid ?? null),
    });
    const events: FileEvent[] = [
      readEvent('/repo/src/a.json', { t: 1 }),
      readEvent('/repo/src/b.json', { t: 2 }),
      readEvent('/repo/src/new.json', { t: 3 }),
      { op: 'write', path: '/repo/out.json', real: '/repo/out.json', found: 'file', t: 1 },
      readEvent('/repo/out.json', { t: 4 }),
      { op: 'write', path: '/repo/shared.json', real: '/repo/shared.json', found: 'file', t: 1 },
      readEvent('/repo/shared.json', { t: 5 }),
      { op: 'stat', path: '/repo/fixtures', real: '/repo/fixtures', found: 'dir', t: 6 },
      { op: 'list', path: '/repo/fixtures', real: '/repo/fixtures', found: 'dir', names: ['one.txt', 'two.txt'], t: 7 },
      readEvent('/repo/link.json', { real: '/repo/src/a.json', t: 8 }),
      readEvent('/repo/node_modules/lodash/package.json', { t: 9 }),
      readEvent('/etc/hosts', { t: 10 }),
      { op: 'write', path: '/repo/multi.json', real: '/repo/multi.json', found: 'file', t: 1 },
      { op: 'write', path: '/repo/multi.json', real: '/repo/multi.json', found: 'file', t: 3 },
      { op: 'remove', path: '/repo/multi.json', real: '/repo/multi.json', found: null, t: 5 },
      readEvent('/repo/multi.json', { t: 6 }),
      readEvent('/repo/multi.json', { t: 2 }),
    ];
    const scripts = ['/repo/src/a.json', '/repo/gen/x.js', 'virtual:x', '/etc/script.js'];
    const others: FileEvent[] = [
      { op: 'write', path: '/repo/shared.json', real: '/repo/shared.json', found: 'file', t: 2 },
      { op: 'write', path: '/repo/multi.json', real: '/repo/multi.json', found: 'file', t: 4 },
      { op: 'remove', path: '/repo/shared.json', real: '/repo/shared.json', found: null, t: 3 },
      { op: 'remove', path: '/repo/gen', real: '/repo/gen', found: null, t: 0 },
    ];
    const baseline = observe(events, scripts, ctx, others);

    fc.assert(
      fc.property(
        fc.shuffledSubarray(events, { minLength: events.length, maxLength: events.length }),
        fc.shuffledSubarray(scripts, { minLength: scripts.length, maxLength: scripts.length }),
        fc.shuffledSubarray(others, { minLength: others.length, maxLength: others.length }),
        (shuffledEvents, shuffledScripts, shuffledOthers) => {
          expect(observe(shuffledEvents, shuffledScripts, ctx, shuffledOthers)).toEqual(baseline);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('distinctEvents', () => {
  const writeEvent = (path: string, t: number): FileEvent => ({ op: 'write', path, real: path, found: 'file', t });

  it('drops a repeat of a read, and keeps one that another write came before', () => {
    const a = (t: number): FileEvent => readEvent('/repo/src/a.json', { t });
    const b = (t: number): FileEvent => readEvent('/repo/src/b.json', { t });
    const events = [a(1), b(1), a(2), b(2), a(4), b(4), a(5), b(5)];
    expect(distinctEvents('/repo', events, [writeEvent('/repo/src/a.json', 3)])).toEqual([a(1), b(1), a(4)]);
    // A write to a folder counts as one to each path below it, whatever its case.
    expect(distinctEvents('/repo', events, [writeEvent('/repo/SRC', 3)])).toEqual([a(1), b(1), a(4), b(4)]);
  });

  it('keeps two reads that differ in anything but their time, and every write', () => {
    const events = [
      readEvent('/repo/src/a.json', { t: 1 }),
      readEvent('/repo/src/a.json', { t: 2, found: null }),
      readEvent('/repo/src/a.json', { t: 3, by: 'runner' }),
      readEvent('/repo/src/a.json', { t: 4, op: 'stat' }),
      writeEvent('/repo/out.txt', 5),
      writeEvent('/repo/out.txt', 6),
    ];
    expect(distinctEvents('/repo', events, events)).toEqual(events);
  });

  it('changes nothing that observe finds', () => {
    const path = fc.constantFrom('/repo/src', '/repo/src/a.json', '/repo/SRC/A.json', '/repo/link.json', '/repo/dist/x.js', '/out/y.js');
    const event = fc.record({
      op: fc.constantFrom('read', 'stat', 'list', 'write', 'remove'),
      path,
      real: fc.option(path),
      found: fc.constantFrom('file', 'dir', null),
      t: fc.nat(6),
    }) as fc.Arbitrary<FileEvent>;
    const events = fc.array(event, { maxLength: 14 });
    fc.assert(
      fc.property(events, events, (own, others) => {
        const ctx = makeObserveContext();
        const kept = distinctEvents(ctx.root, own, [...own, ...others]);
        expect(observe(kept, [], ctx, others)).toEqual(observe(own, [], ctx, others));
      }),
      { numRuns: 500 },
    );
  });
});
