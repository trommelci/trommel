import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { envHash } from '../../src/environment.ts';
import { ENGINE, fileHash } from '../../src/graph/static.ts';
import { buildRecords } from '../../src/record/build.ts';
import type { FileEvent, RunEvidence, Window } from '../../src/record/evidence.ts';
import { closureDigest, encodeRecords } from '../../src/record/file.ts';
import { EvidenceError } from '../../src/record/scope.ts';
import { RECORDER, type TestRecord } from '../../src/record/types.ts';
import {
  HASHED_ENV,
  makeBuildContext,
  projectEvidence,
  read,
  REPO_FILES,
  reportedConfig,
  runEvidence,
  stat,
  toWindows,
  windowFor,
} from './run.ts';

function recordOf(records: readonly TestRecord[], test: string): TestRecord {
  const found = records.find((record) => record.test === test);
  if (found === undefined) {
    throw new Error(`no record for ${test}`);
  }
  return found;
}

// Marks a main-process event as Vite's or Vitest's own (DECISIONS 66 item 15).
const BY_RUNNER = { by: 'runner' } as const;

describe('buildRecords', () => {
  it('records a passing test with its dynamic read', () => {
    const ctx = makeBuildContext();
    const { file } = buildRecords(runEvidence(), ctx);
    expect(file.format).toBe('trommel-records-1');
    expect(file.records.map((r) => r.test)).toEqual(['test/a.test.ts', 'test/b.test.ts']);
    const record = recordOf(file.records, 'test/a.test.ts');
    const keys = record.closure.map(([key]) => key);
    expect(keys).toContain('f:fixtures/data.json');
    expect(keys).toContain('f:src/x.ts');
    expect(record.digest).toBe(closureDigest(record.closure));
    expect(record.flags).toEqual([]);
    expect(record.engine).toBe(ENGINE);
    expect(record.recorder).toBe(RECORDER);
    expect(record.recorder).toBe('trommel-vitest-1');
    expect(record.sources.dynamic).toBeGreaterThanOrEqual(2);
    expect(record.snapshot).toEqual(ctx.snapshot);
    expect(record.time).toBe('2026-12-13T09:00:00Z');
    expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).not.toContain('f:src/x.ts');
  });

  it('clears the non-literal import that the run resolved', () => {
    const ctx = makeBuildContext();
    const cause = ctx.analysis.map.uncertain['u:src/dyn.ts']!;
    expect(cause).toHaveLength(1);
    const { file } = buildRecords(runEvidence(), ctx);
    expect(recordOf(file.records, 'test/a.test.ts').discharged).toEqual([['u:src/dyn.ts', cause[0]]]);
  });

  it('keeps the cause when the run does not clear', () => {
    const { file } = buildRecords(runEvidence({ clearing: false }), makeBuildContext());
    expect(recordOf(file.records, 'test/a.test.ts').discharged).toEqual([]);
  });

  it("keeps S's hash for a file the run changed", () => {
    const base = makeBuildContext();
    const ctx = makeBuildContext({
      worktreeOid: (path) => (path === 'fixtures/data.json' ? 'f'.repeat(40) : (base.index.entry(path)?.oid ?? null)),
    });
    const { file } = buildRecords(runEvidence(), ctx);
    const record = recordOf(file.records, 'test/a.test.ts');
    expect(record.closure).toContainEqual(['f:fixtures/data.json', fileHash(ctx.index, 'fixtures/data.json')]);
    expect(record.flags).toEqual([['modified-read', 'fixtures/data.json']]);
    expect(recordOf(file.records, 'test/b.test.ts').flags).toEqual([]);
  });

  it('flags every record when the preload is missing', () => {
    const { file } = buildRecords(runEvidence({ preload: false }), makeBuildContext());
    for (const record of file.records) {
      expect(record.flags).toEqual([['preload-missing', '']]);
    }
  });

  it('flags every record for a main-process child, and one record for a window’s child', () => {
    const ctx = makeBuildContext();
    const main = buildRecords(runEvidence({ children: [{ command: 'sass', allowed: false }] }), ctx).file;
    for (const record of main.records) {
      expect(record.flags).toEqual([['subprocess', 'sass']]);
    }
    const allowed = buildRecords(runEvidence({ children: [{ command: 'esbuild', allowed: true }] }), ctx).file;
    for (const record of allowed.records) {
      expect(record.flags).toEqual([]);
    }
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/b.test.ts' ? { ...w, children: [{ command: 'git', allowed: false }] } : w,
    );
    const windowChild = buildRecords({ ...base, windows }, ctx).file;
    expect(recordOf(windowChild.records, 'test/b.test.ts').flags).toEqual([['subprocess', 'git']]);
    expect(recordOf(windowChild.records, 'test/a.test.ts').flags).toEqual([]);
  });

  it('flags every record for a native reader of the main process, and one record for a window\u2019s', () => {
    const ctx = makeBuildContext();
    const main = buildRecords(runEvidence({ natives: [{ reader: 'sharp', allowed: false }] }), ctx).file;
    for (const record of main.records) {
      expect(record.flags).toEqual([['native-read', 'sharp']]);
    }
    const allowed = buildRecords(runEvidence({ natives: [{ reader: '@rollup/rollup-linux-x64-gnu', allowed: true }] }), ctx).file;
    for (const record of allowed.records) {
      expect(record.flags).toEqual([]);
    }
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/b.test.ts' ? { ...w, natives: [{ reader: 'node:sqlite', allowed: false }] } : w,
    );
    const windowNative = buildRecords({ ...base, windows }, ctx).file;
    expect(recordOf(windowNative.records, 'test/b.test.ts').flags).toEqual([['native-read', 'node:sqlite']]);
    expect(recordOf(windowNative.records, 'test/a.test.ts').flags).toEqual([]);
  });

  it('gives an addon that is no package its repository path, and one outside the repository its name', () => {
    const natives = [
      { reader: '/repo/native/addon.node', allowed: false },
      { reader: '/elsewhere/build/other.node', allowed: false },
    ];
    const { file } = buildRecords(runEvidence({ natives }), makeBuildContext());
    expect(file.records[0]!.flags).toEqual([
      ['native-read', 'native/addon.node'],
      ['native-read', 'other.node'],
    ]);
    expect(encodeRecords(file)).toContain('native-read');
  });

  it.each([
    ['no list', undefined],
    ['a reader that is no string', [{ reader: 1, allowed: false }]],
    ['an empty reader', [{ reader: '', allowed: false }]],
    ['no allowed', [{ reader: 'sharp' }]],
    ['an entry that is no object', ['sharp']],
  ])('refuses evidence whose native readers are wrong: %s', (_name, natives) => {
    const ctx = makeBuildContext();
    expect(() => buildRecords(runEvidence({ natives: natives as never }), ctx)).toThrow(EvidenceError);
    const base = runEvidence();
    const windows = base.windows.map((w) => ({ ...w, natives: natives as never }));
    expect(() => buildRecords({ ...base, windows }, ctx)).toThrow(EvidenceError);
  });

  it('flags a resolution mismatch on the tests that ran the importer', () => {
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/a.test.ts'
        ? { ...w, resolutions: [{ importer: '/repo/src/dyn.ts', specifier: './x', target: '/repo/src/b.ts', via: 'vite' as const }] }
        : w,
    );
    const { file } = buildRecords({ ...base, windows }, makeBuildContext());
    const a = recordOf(file.records, 'test/a.test.ts');
    expect(a.flags).toEqual([['resolution-mismatch', 'src/dyn.ts ./x']]);
    expect(a.discharged).toEqual([]);
    expect(recordOf(file.records, 'test/b.test.ts').flags).toEqual([]);
  });

  it('flags a pair whose importer cannot be placed on every record', () => {
    const base = runEvidence();
    const resolutions = [...base.resolutions, { importer: 'src/dyn.ts', specifier: './x', target: '/repo/src/x.ts', via: 'vite' as const }];
    const { file } = buildRecords({ ...base, resolutions }, makeBuildContext());
    for (const record of file.records) {
      expect(record.flags).toEqual([['resolution-mismatch', 'src/dyn.ts ./x']]);
      expect(record.discharged).toEqual([]);
    }
  });

  it('flags an unexplained load', () => {
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/b.test.ts' ? { ...w, scripts: [...w.scripts, '/repo/src/x.ts'] } : w,
    );
    const { file } = buildRecords({ ...base, windows }, makeBuildContext());
    expect(recordOf(file.records, 'test/b.test.ts').flags).toEqual([['unexplained-load', 'src/x.ts']]);
    expect(recordOf(file.records, 'test/a.test.ts').flags).toEqual([]);
  });

  describe("the recorder's own files, which Node loads natively (DECISIONS 66 item 18)", () => {
    const files = {
      ...REPO_FILES,
      'rec/preload.ts': "import { h } from './hooks';\nvoid h;\n",
      'rec/hooks.ts': 'export const h = 1;\n',
      'rec/provider.ts': "import { u } from './util';\nvoid u;\n",
      'rec/util.ts': "import { d } from './deeper';\nexport const u = (n: string) => [d, import(n)];\n",
      'rec/deeper.ts': 'export const d = 1;\n',
    };
    const loaded = Object.keys(files).filter((file) => file.startsWith('rec/'));
    const flagsWith = (recorderEntries: readonly string[]) => {
      const base = runEvidence({ recorderEntries });
      const windows = base.windows.map((w) =>
        w.testFiles[0] === '/repo/test/b.test.ts' ? { ...w, scripts: [...w.scripts, ...loaded.map((file) => `/repo/${file}`)] } : w,
      );
      const record = recordOf(buildRecords({ ...base, windows }, makeBuildContext({ files })).file.records, 'test/b.test.ts');
      const closure = record.closure.map(([key]) => key);
      for (const file of loaded) {
        expect(closure).toContain(`f:${file}`);
      }
      return record.flags.map(([kind, path]) => `${kind} ${path}`);
    };

    it('explains the entries and what they import, up to a file with an uncertainty cause', () => {
      // `util.ts` holds a dynamic import, so what it alone imports is not explained by it.
      expect(flagsWith(['/repo/rec/preload.ts', '/repo/rec/provider.ts'])).toEqual(['unexplained-load rec/deeper.ts']);
    });

    it('explains nothing from an entry outside the repository, or without one', () => {
      const all = loaded.map((file) => `unexplained-load ${file}`).sort();
      expect(flagsWith([])).toEqual(all);
      expect(flagsWith(['/elsewhere/rec/preload.ts'])).toEqual(all);
    });

    it.each([
      ['missing', undefined],
      ['no list', 'rec/preload.ts'],
      ['an empty string', ['']],
      ['not a string', [1]],
    ])('refuses evidence whose recorder entries are wrong: %s', (_name, recorderEntries) => {
      const run = runEvidence({ recorderEntries: recorderEntries as never });
      expect(() => buildRecords(run, makeBuildContext())).toThrow(EvidenceError);
    });
  });

  it('does not count the main process’s reads as a window’s fs reads', () => {
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/b.test.ts' ? { ...w, scripts: [...w.scripts, '/repo/src/x.ts'] } : w,
    );
    const { file } = buildRecords(
      { ...base, windows, files: [read('/repo/src/x.ts', 1, BY_RUNNER)] },
      makeBuildContext(),
    );
    expect(recordOf(file.records, 'test/b.test.ts').flags).toEqual([['unexplained-load', 'src/x.ts']]);
  });

  it('explains a load by a file the window read through fs', () => {
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/b.test.ts'
        ? { ...w, scripts: [...w.scripts, '/repo/src/x.ts'], files: [read('/repo/src/x.ts', 5, BY_RUNNER)] }
        : w,
    );
    const { file } = buildRecords({ ...base, windows }, makeBuildContext());
    expect(recordOf(file.records, 'test/b.test.ts').flags).toEqual([]);
  });

  it('lists the failing test as unrecorded and writes no record for it', () => {
    const base = runEvidence();
    const outcomes = base.outcomes.map((o) => (o.test === '/repo/test/b.test.ts' ? { ...o, state: 'fail' as const } : o));
    const { file, report } = buildRecords({ ...base, outcomes }, makeBuildContext());
    expect(file.records.map((r) => r.test)).toEqual(['test/a.test.ts']);
    expect(file.unrecorded).toEqual([{ test: 'test/b.test.ts', project: '', reason: 'failed' }]);
    expect(report.unrecorded).toEqual(file.unrecorded);
  });

  it("stores each project's reported config under its runner-config digest", () => {
    const base = runEvidence({
      projects: [
        projectEvidence({
          reported: reportedConfig({
            configImports: ['/repo/src/b.ts', '/elsewhere/shared.ts'],
            setupFiles: ['/repo/src/x.ts'],
            alias: [{ find: '@', replacement: '/repo/src' }],
            outside: 1,
          }),
        }),
      ],
    });
    const { file } = buildRecords(base, makeBuildContext());
    const digests = Object.keys(file.configs);
    expect(digests).toHaveLength(1);
    const stored = file.configs[digests[0]!]!;
    expect(stored.configFile).toBe('vitest.config.ts');
    expect(stored.configImports).toEqual(['src/b.ts']);
    expect(stored.setupFiles).toEqual(['src/x.ts']);
    expect(stored.alias).toEqual([{ find: '@', replacement: './src' }]);
    expect(stored.outside).toBe(2);
    for (const record of file.records) {
      expect(record.environment['runner-config']).toBe(digests[0]);
    }
  });

  it('makes the config’s files part of every record’s closure', () => {
    const base = runEvidence({
      projects: [projectEvidence({ reported: reportedConfig({ setupFiles: ['/repo/src/x.ts'] }) })],
    });
    const { file } = buildRecords(base, makeBuildContext());
    for (const record of file.records) {
      const keys = record.closure.map(([key]) => key);
      expect(keys).toContain('f:vitest.config.ts');
      expect(keys).toContain('f:src/x.ts');
    }
  });

  it('flags a package the config names when there is no parsed lockfile', () => {
    const base = runEvidence({
      projects: [projectEvidence({ reported: reportedConfig({ environment: 'jsdom' }) })],
    });
    const { file } = buildRecords(base, makeBuildContext());
    for (const record of file.records) {
      expect(record.flags).toEqual([['untracked-read', 'jsdom']]);
    }
  });

  it('follows a package the config names through the lockfile', () => {
    const lock = JSON.stringify({
      name: 'repo',
      lockfileVersion: 3,
      packages: {
        '': { name: 'repo', devDependencies: { jsdom: '^1.0.0' } },
        'node_modules/jsdom': { version: '1.0.0', integrity: 'sha512-jsdom' },
      },
    });
    const ctx = makeBuildContext({
      files: { ...REPO_FILES, 'package-lock.json': lock, 'package.json': '{"name":"repo"}\n' },
    });
    const base = runEvidence({
      projects: [projectEvidence({ reported: reportedConfig({ environment: 'jsdom' }) })],
    });
    const { file } = buildRecords(base, ctx);
    for (const record of file.records) {
      expect(record.flags).toEqual([]);
      expect(record.closure.map(([key]) => key)).toContain('p:npm:node_modules/jsdom');
    }
  });

  it('adds the module edges of a transformed file to the closure of a test that reaches it', () => {
    const base = runEvidence({
      transformed: [{ file: '/repo/src/b.ts', deps: ['/repo/fixtures/data.json'] }],
    });
    const { file } = buildRecords(base, makeBuildContext());
    for (const record of file.records) {
      expect(record.closure.map(([key]) => key)).toContain('f:fixtures/data.json');
    }
  });

  it('a main-process read of a transformed module’s own source is not run scope', () => {
    const plain = runEvidence();
    // Test a really ran src/x.ts, so its main-process read is not a main-only module's.
    const base = {
      ...plain,
      windows: plain.windows.map((window) =>
        window.testFiles[0] === '/repo/test/a.test.ts' ? { ...window, scripts: [...window.scripts, '/repo/src/x.ts'] } : window,
      ),
    };
    const reads = base.transformed.map((module, i) => read(module.file, i + 1, BY_RUNNER));
    const bookkeeping = '/repo/node_modules/.vite';
    const write = { op: 'write' as const, path: `${bookkeeping}/deps.json`, real: `${bookkeeping}/deps.json`, found: 'file' as const, t: 50 };
    const ctx = makeBuildContext({ bookkeeping: [bookkeeping] });
    const { file } = buildRecords({ ...base, files: [...reads, write], bookkeeping: [bookkeeping] }, ctx);
    const b = recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    expect(b).toContain('f:src/b.ts');
    expect(b).not.toContain('f:src/a.ts');
    expect(b).not.toContain('f:src/x.ts');
    expect(b).not.toContain('f:src/dyn.ts');
    // Other main-process reads stay run scope.
    const other = buildRecords({ ...base, files: [...reads, read('/repo/fixtures/data.json', 60)] }, makeBuildContext()).file;
    expect(recordOf(other.records, 'test/b.test.ts').closure.map(([key]) => key)).toContain('f:fixtures/data.json');
  });

  it('keeps transformed modules’ reads in run scope while the main process wrote under the root', () => {
    const base = runEvidence();
    const reads = base.transformed.map((module, i) => read(module.file, i + 1, BY_RUNNER));
    const write = { op: 'write' as const, path: '/repo/gen/out.txt', real: '/repo/gen/out.txt', found: 'file' as const, t: 50 };
    const { file } = buildRecords({ ...base, files: [...reads, write] }, makeBuildContext());
    const b = recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    expect(b).toContain('f:src/a.ts');
    expect(b).toContain('f:src/x.ts');
  });

  it('does not count creating a parent directory of bookkeeping as writing under root', () => {
    const plain = runEvidence();
    const base = {
      ...plain,
      windows: plain.windows.map((window) =>
        window.testFiles[0] === '/repo/test/a.test.ts' ? { ...window, scripts: [...window.scripts, '/repo/src/x.ts'] } : window,
      ),
    };
    const reads = base.transformed.map((module, i) => read(module.file, i + 1, BY_RUNNER));
    const bookkeeping = '/repo/node_modules/.vite';
    const mkdirParent = { op: 'write' as const, path: '/repo/node_modules', real: '/repo/node_modules', found: 'dir' as const, t: 40 };
    const cacheFile = { op: 'write' as const, path: `${bookkeeping}/CACHEDIR.TAG`, real: `${bookkeeping}/CACHEDIR.TAG`, found: 'file' as const, t: 50 };
    const ctx = makeBuildContext({ bookkeeping: [bookkeeping] });
    const { file } = buildRecords({ ...base, files: [...reads, mkdirParent, cacheFile], bookkeeping: [bookkeeping] }, ctx);
    const b = recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    expect(b).toContain('f:src/b.ts');
    expect(b).not.toContain('f:src/a.ts');
    expect(b).not.toContain('f:src/x.ts');
  });

  describe('a directory above bookkeeping that the run found things below (DECISIONS 66 item 12)', () => {
    const bookkeeping = '/repo/node_modules/.vite';
    const scenario = (below: Parameters<typeof read>[2], extra: readonly ReturnType<typeof read>[] = []) => {
      const plain = runEvidence();
      const files = [
        ...plain.transformed.map((module, i) => read(module.file, i + 1, BY_RUNNER)),
        ...extra,
        { op: 'write' as const, path: '/repo/node_modules', real: '/repo/node_modules', found: 'dir' as const, t: 40 },
      ];
      const windows = plain.windows.map((window) =>
        window.testFiles[0] === '/repo/test/b.test.ts' ? { ...window, files: [read('/repo/node_modules/gen/a.js', 60, below)] } : window,
      );
      const { file } = buildRecords({ ...plain, files, windows, bookkeeping: [bookkeeping] }, makeBuildContext({ bookkeeping: [bookkeeping] }));
      return recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    };

    it('counts the write when a test found a file below it (rename and cp bring files with a directory)', () => {
      const staged = [
        { op: 'read' as const, path: '/stage', real: '/stage', found: 'dir' as const, t: 39 },
        { op: 'remove' as const, path: '/stage', real: '/stage', found: null, t: 40 },
      ];
      expect(scenario({ found: 'file' }, staged)).toContain('f:src/a.ts');
    });

    it('keeps the exception when the read below it found nothing', () => {
      const keys = scenario({ found: null });
      expect(keys).toContain('f:src/b.ts');
      expect(keys).not.toContain('f:src/a.ts');
    });
  });

  describe('only a read or stat the recorder marked as the runner’s is the module itself (DECISIONS 66 item 15)', () => {
    // Test a ran src/x.ts and test b did not, so nothing but run scope puts it in test b's record.
    const keys = (event: FileEvent) => {
      const plain = runEvidence();
      const windows = plain.windows.map((window) =>
        window.testFiles[0] === '/repo/test/a.test.ts' ? { ...window, scripts: [...window.scripts, '/repo/src/x.ts'] } : window,
      );
      const { file } = buildRecords({ ...plain, windows, files: [event] }, makeBuildContext());
      return recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    };

    it.each([
      ['read', read('/repo/src/x.ts', 5)],
      ['stat', stat('/repo/src/x.ts', 5)],
    ])('a %s by any other caller stays run scope', (_op, event) => {
      expect(keys(event)).toContain('f:src/x.ts');
      expect(keys({ ...event, by: 'runner' })).not.toContain('f:src/x.ts');
    });
  });

  describe('main-process stats', () => {
    const ranX = (ran: boolean) => {
      const plain = runEvidence();
      return {
        ...plain,
        windows: plain.windows.map((window) =>
          ran && window.testFiles[0] === '/repo/test/a.test.ts' ? { ...window, scripts: [...window.scripts, '/repo/src/x.ts'] } : window,
        ),
      };
    };
    const keys = (file: { records: readonly TestRecord[] }, test: string) => recordOf(file.records, test).closure.map(([key]) => key);

    it('a main-process stat of a transformed module that a window ran is that module', () => {
      const base = ranX(true);
      const { file } = buildRecords({ ...base, files: [{ ...stat('/repo/src/x.ts', 5), ...BY_RUNNER }] }, makeBuildContext());
      expect(keys(file, 'test/b.test.ts')).not.toContain('f:src/x.ts');
    });

    it('a main-process stat of a module no window ran stays run scope', () => {
      const base = ranX(false);
      const { file } = buildRecords({ ...base, files: [{ ...stat('/repo/src/x.ts', 5), ...BY_RUNNER }] }, makeBuildContext());
      expect(keys(file, 'test/a.test.ts')).toContain('f:src/x.ts');
      expect(keys(file, 'test/b.test.ts')).toContain('f:src/x.ts');
    });

    it('a main-process write under the root keeps stats in run scope', () => {
      const base = ranX(true);
      const write = { op: 'write' as const, path: '/repo/out.txt', real: '/repo/out.txt', found: 'file' as const, t: 50 };
      const { file } = buildRecords({ ...base, files: [{ ...stat('/repo/src/x.ts', 5), ...BY_RUNNER }, write] }, makeBuildContext());
      expect(keys(file, 'test/a.test.ts')).toContain('f:src/x.ts');
      expect(keys(file, 'test/b.test.ts')).toContain('f:src/x.ts');
    });
  });

  it('a main-process read of a module that another test rewrote first stays run scope', () => {
    const base = runEvidence();
    // test/a.test.ts rewrites src/b.ts at t=5 and restores it at t=9; the main process transforms it at t=6.
    const write = { op: 'write' as const, path: '/repo/src/B.ts', real: '/repo/src/B.ts', found: 'file' as const, t: 5 };
    const restore = { ...write, t: 9 };
    const windows = base.windows.map((window) =>
      window.testFiles[0] === '/repo/test/a.test.ts' ? { ...window, files: [...window.files, write, restore] } : window,
    );
    const reads = base.transformed.map((module, i) => read(module.file, module.file.endsWith('/src/b.ts') ? 6 : i + 1, BY_RUNNER));
    const { file } = buildRecords({ ...base, windows, files: reads }, makeBuildContext());
    const b = recordOf(file.records, 'test/b.test.ts');
    expect(b.flags).toEqual([['modified-read', 'src/b.ts']]);
    expect(b.closure.map(([key]) => key)).toContain('f:src/b.ts');
    // A read before the write is still dropped.
    const early = base.transformed.map((module, i) => read(module.file, i + 1, BY_RUNNER));
    const same = buildRecords({ ...base, windows, files: early }, makeBuildContext()).file;
    expect(recordOf(same.records, 'test/b.test.ts').flags).toEqual([]);
  });

  it('a differing pair from a globalSetup import flags every record and keeps its target', () => {
    const files = {
      ...REPO_FILES,
      'test/global.ts': "import { s } from './srv';\nexport default () => { void s; };\n",
      'test/srv.ts': 'export const s = 1;\n',
    };
    const base = runEvidence();
    const project = projectEvidence({ reported: reportedConfig({ globalSetup: ['/repo/test/global.ts'] }) });
    // A plugin sends './srv' to src/x.ts; the static resolver says test/srv.ts. No window runs the importer.
    const pair = { importer: '/repo/test/global.ts', specifier: './srv', target: '/repo/src/x.ts', via: 'vite' as const };
    const transformed = [...base.transformed, { file: '/repo/test/global.ts', deps: [] }];
    const reads = transformed.map((module, i) => read(module.file, i + 1, BY_RUNNER));
    const run = { ...base, projects: [project], resolutions: [...base.resolutions, pair], transformed, files: reads };
    const { file } = buildRecords(run, makeBuildContext({ files }));
    for (const record of file.records) {
      expect(record.flags).toContainEqual(['resolution-mismatch', 'test/global.ts ./srv']);
    }
    expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).toContain('f:src/x.ts');
    expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).toContain('f:test/global.ts');
  });

  it('flags a transformed file whose dependency maps to no node, on tests that reach it', () => {
    const base = runEvidence({
      transformed: [{ file: '/repo/src/dyn.ts', deps: ['/repo/node_modules/ghost/index.js'] }],
    });
    const { file } = buildRecords(base, makeBuildContext());
    expect(recordOf(file.records, 'test/a.test.ts').flags).toEqual([['unmapped-script', 'node_modules/ghost/index.js']]);
    expect(recordOf(file.records, 'test/b.test.ts').flags).toEqual([]);
  });

  it('a package module’s transform deps reach the records that load it', () => {
    const lock = JSON.stringify({
      name: 'repo',
      lockfileVersion: 3,
      packages: { '': { name: 'repo' }, 'node_modules/lib': { version: '1.0.0', integrity: 'sha512-lib' } },
    });
    const files = { ...REPO_FILES, 'package-lock.json': lock, 'package.json': '{"name":"repo"}\n', 'src/theme.scss': '$c: red;\n' };
    const ctx = makeBuildContext({ files });
    const base = runEvidence();
    const windows = base.windows.map((window) =>
      window.testFiles[0] === '/repo/test/a.test.ts'
        ? { ...window, scripts: [...window.scripts, '/repo/node_modules/lib/index.js', '/@id/__x00__virtual:x', '/elsewhere/y.scss'] }
        : window,
    );
    const transformed = [
      ...base.transformed,
      { file: '/repo/node_modules/lib/style.scss', deps: ['/repo/src/theme.scss'] },
      { file: '\0virtual:x', deps: ['/repo/src/theme.scss'] },
      { file: '/elsewhere/y.scss', deps: ['/repo/src/theme.scss'] },
    ];
    const { file } = buildRecords({ ...base, windows, transformed }, ctx);
    const a = recordOf(file.records, 'test/a.test.ts');
    const keys = a.closure.map(([key]) => key);
    expect(keys).toContain('p:npm:node_modules/lib');
    expect(keys).toContain('f:src/theme.scss');
    expect(a.flags).toEqual([
      ['unmapped-script', '\0virtual:x'],
      ['unmapped-script', '/@id/__x00__virtual:x'],
      ['unmapped-script', '/elsewhere/y.scss'],
    ]);
    const b = recordOf(file.records, 'test/b.test.ts');
    expect(b.closure.map(([key]) => key)).not.toContain('f:src/theme.scss');
    expect(b.flags).toEqual([]);
  });

  it('hashes the environment and adds runner and runner-config', () => {
    const { file } = buildRecords(runEvidence(), makeBuildContext());
    for (const record of file.records) {
      expect(Object.keys(record.environment).sort()).toEqual(
        [...Object.keys(HASHED_ENV), 'runner', 'runner-config'].sort(),
      );
      expect(Object.keys(record.environment).filter((k) => k.startsWith('env/')).length).toBeGreaterThan(0);
      expect(record.environment['runner']).toBe(envHash('vitest 3.0.6'));
      for (const [key, value] of Object.entries(HASHED_ENV)) {
        expect(record.environment[key]).toBe(value);
      }
    }
  });

  it('an environment value that is not a hash is a recorder error', () => {
    const base = runEvidence();
    const windows = base.windows.map((window) => ({ ...window, environment: { ...window.environment, 'env/SECRET': 'hunter2' } }));
    let message = '';
    try {
      buildRecords({ ...base, windows }, makeBuildContext());
    } catch (error) {
      expect(error).toBeInstanceOf(EvidenceError);
      message = (error as Error).message;
    }
    expect(message).toContain('env/SECRET');
    expect(message).not.toContain('hunter2');
  });

  it('throws when the windows of a record disagree on the environment', () => {
    const base = runEvidence({
      projects: [projectEvidence({ isolated: false })],
    });
    const windows = base.windows.map((w, i) =>
      i === 0 ? w : { ...w, environment: { ...w.environment, runtime: envHash('node 99.0.0') } },
    );
    expect(() => buildRecords({ ...base, windows }, makeBuildContext())).toThrow(EvidenceError);
  });

  it('collects the sorted, unique environment names the windows read', () => {
    const base = runEvidence();
    const windows = base.windows.map((w) =>
      w.testFiles[0] === '/repo/test/a.test.ts' ? { ...w, envRead: ['TZ', 'CI', 'TZ'] } : w,
    );
    const { file } = buildRecords({ ...base, windows }, makeBuildContext());
    expect(recordOf(file.records, 'test/a.test.ts').envRead).toEqual(['CI', 'TZ']);
  });

  describe('a file that a package loaded by name (DECISIONS 67)', () => {
    const lock = JSON.stringify({
      name: 'repo',
      lockfileVersion: 3,
      packages: {
        '': { name: 'repo', workspaces: ['packages/*'] },
        'node_modules/member': { resolved: 'packages/member', link: true },
        'node_modules/third': { version: '1.0.0', integrity: 'sha512-third' },
        'packages/member': { name: 'member', version: '1.0.0' },
      },
    });
    const files = {
      ...REPO_FILES,
      'package.json': '{"name":"repo","workspaces":["packages/*"]}\n',
      'package-lock.json': lock,
      'packages/member/package.json': '{"name":"member","version":"1.0.0","main":"a.json"}\n',
      'packages/member/a.json': '"one"\n',
      'packages/stub/package.json': '{"name":"stub","main":"../member/a.json"}\n',
      'fixtures/page.html': '<p></p>\n',
      'pages/page.html': '<p></p>\n',
    };
    const DECIDERS = ['f:packages/member/package.json', 'd:packages/member', 'd:packages', 'd:'];
    const THIRD = '/repo/node_modules/third/index.js';
    const MEMBER = '/repo/packages/member/a.json';

    /** The closures of tests a and b when b's window also ran `third` and saw `more`. */
    const closuresWith = (more: Partial<Window>, run: Partial<RunEvidence> = {}) => {
      const base = runEvidence(run);
      const windows = base.windows.map((w) =>
        w.testFiles[0] === '/repo/test/b.test.ts'
          ? { ...w, scripts: [...w.scripts, THIRD], files: more.files ?? [], resolutions: more.resolutions ?? [] }
          : w,
      );
      const { file } = buildRecords({ ...base, windows }, makeBuildContext({ files }));
      const keysOf = (test: string) => {
        const record = recordOf(file.records, test);
        expect(record.flags).toEqual([]);
        return record.closure.map(([key]) => key);
      };
      return { a: keysOf('test/a.test.ts'), b: keysOf('test/b.test.ts') };
    };

    it('brings what chose it, for a require that a package made', () => {
      const required = { importer: THIRD, specifier: 'member', target: MEMBER, via: 'require' as const };
      const { a, b } = closuresWith({ resolutions: [required] });
      expect(b).toEqual(expect.arrayContaining(DECIDERS));
      expect(a).not.toContain('f:packages/member/package.json');
      // Another package.json may name the file too.
      expect(b).toContain('f:packages/stub/package.json');
    });

    it('brings what chose it, for a read: Node says nothing about who imported an ES module', () => {
      const { a, b } = closuresWith({ files: [read(MEMBER, 20)] });
      expect(b).toEqual(expect.arrayContaining(DECIDERS));
      expect(a).not.toContain('f:packages/member/package.json');
    });

    it('brings what chose it into every record, for a read of the main process', () => {
      const { a, b } = closuresWith({}, { files: [read(MEMBER, 1)] });
      expect(a).toEqual(expect.arrayContaining(DECIDERS));
      expect(b).toEqual(expect.arrayContaining(DECIDERS));
    });

    // How another test imports the file says nothing about how the package found it.
    it('brings what chose it, although a repository file imports it and Vite transformed it', () => {
      const base = runEvidence();
      const run = {
        transformed: [...base.transformed, { file: MEMBER, deps: [] }],
        resolutions: [
          ...base.resolutions,
          { importer: '/repo/src/x.ts', specifier: '../packages/member/a.json', target: MEMBER, via: 'vite' as const },
        ],
      };
      const { b } = closuresWith({ files: [read(MEMBER, 20)] }, run);
      expect(b).toEqual(expect.arrayContaining(DECIDERS));
    });

    // `try { require('member/plugin') } catch {}`: a file that comes to be there changes what the package does.
    it.each([
      ['a name of the repository', 'member/plugin', 'd:packages/member'],
      ['an absolute path', '/repo/tool/x.config.js', 'd:tool'],
      ['a relative path', '../../tool/x.config.js', 'd:tool'],
      ['a relative path through a link', '../member/plugin', 'd:packages/member'],
    ])('brings what would change a require that found nothing: %s', (_name, specifier, node) => {
      const missed = { importer: THIRD, specifier, target: null, via: 'require' as const };
      const { a, b } = closuresWith({ resolutions: [missed] });
      expect(b).toContain(node);
      expect(a).not.toContain(node);
    });

    // On Windows, Node takes `.\` for a relative path too.
    it.each(['..\\..\\tool\\x.config.js', '..\\../tool/x.config.js'])('brings what would change it on Windows: %s', (specifier) => {
      const base = runEvidence();
      const missed = { importer: THIRD, specifier, target: null, via: 'require' as const };
      const windows = base.windows.map((w) => ({ ...w, scripts: [...w.scripts, THIRD], resolutions: [missed] }));
      const run = JSON.parse(JSON.stringify({ ...base, windows }).replaceAll('/repo', 'C:/repo')) as RunEvidence;
      const { file } = buildRecords(run, makeBuildContext({ files }));
      expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).toContain('d:tool');
    });

    // Config loaders ask from a path of the working directory, which need not be a file.
    it.each(['/repo/noop.js', '/repo/package.json'])('brings what chose it, for a require made from %s', (importer) => {
      const required = { importer, specifier: 'member', target: MEMBER, via: 'require' as const };
      const { b } = closuresWith({ resolutions: [required] });
      expect(b).toEqual(expect.arrayContaining(['f:packages/member/package.json', 'f:packages/member/a.json']));
      const inMain = closuresWith({}, { resolutions: [...runEvidence().resolutions, required] });
      expect(inMain.a).toContain('f:packages/member/package.json');
    });

    // Node says which file asked, and not whether code made from a string did.
    it.each([
      ['a file: URL', 'file:///repo/conf/local.mjs', 'd:conf'],
      ['a name of the repository', 'member/plugin', 'd:packages/member'],
      ["a name of its own package's imports", '#plugin', 'd:src'],
    ])('brings what would change an import that found nothing, for a repository file too: %s', (_name, specifier, node) => {
      const missed = { importer: '/repo/src/x.ts', specifier, target: null, via: 'import' as const };
      const { a, b } = closuresWith({ resolutions: [missed] });
      expect(b).toContain(node);
      expect(a).not.toContain(node);
    });

    it('brings what chose it, for a file that a package only found', () => {
      const found = { importer: THIRD, specifier: 'member/page', target: '/repo/pages/page.html', via: 'import' as const };
      const { a, b } = closuresWith({ resolutions: [found] });
      expect(b).toContain('d:pages');
      expect(a).not.toContain('d:pages');
    });

    it('brings what would fill an entry that names no file', () => {
      const withMain = { ...files, 'packages/member/package.json': '{"name":"member","version":"1.0.0","main":"./lib/main.js"}\n' };
      const base = runEvidence();
      const windows = base.windows.map((w) => ({ ...w, files: [read(MEMBER, 20)] }));
      const { file } = buildRecords({ ...base, windows }, makeBuildContext({ files: withMain }));
      expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).toContain('d:packages/member/lib');
    });

    it('brings nothing for a package that is not installed', () => {
      const missed = { importer: THIRD, specifier: 'bufferutil', target: null, via: 'require' as const };
      const { b } = closuresWith({ resolutions: [missed] });
      expect(b).not.toContain('d:');
    });

    it('brings nothing for a read the runner made, or of a file that Node does not load', () => {
      const { b } = closuresWith({ files: [read('/repo/fixtures/page.html', 20)] }, { files: [read(MEMBER, 1, BY_RUNNER)] });
      expect(b).toContain('f:fixtures/page.html');
      expect(b).not.toContain('d:fixtures');
      expect(b).not.toContain('d:packages/member');
    });
  });

  it("holds what Vite would have taken first by a project's own extensions", () => {
    const keysWith = (extensions?: readonly string[]) => {
      const project = projectEvidence(extensions === undefined ? {} : { extensions });
      const { file } = buildRecords(runEvidence({ projects: [project] }), makeBuildContext());
      return recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    };
    expect(keysWith(['.web.ts', '.ts'])).toContain('f:src/b.web.ts');
    expect(keysWith()).not.toContain('f:src/b.web.ts');
  });

  it('a transformed module that a repository file imports brings nothing more', () => {
    const { file } = buildRecords(runEvidence(), makeBuildContext());
    expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).not.toContain('d:src');
  });

  it('reports each test, what is unrecorded, and what lies outside', () => {
    const base = runEvidence({
      files: [read('/elsewhere/etc.conf', 2, { real: '/elsewhere/etc.conf' })],
    });
    const { report } = buildRecords(base, makeBuildContext());
    expect(report.tests.map((t) => t.test)).toEqual(['test/a.test.ts', 'test/b.test.ts']);
    const a = report.tests[0]!;
    expect(a.project).toBe('');
    expect(a.dynamicOnly).toBeGreaterThanOrEqual(2);
    expect(a.flags).toEqual([]);
    expect(report.external).toEqual(['/elsewhere/etc.conf']);
  });

  it('gives each window of a project that is not isolated to every test file', () => {
    const base = runEvidence({ projects: [projectEvidence({ isolated: false })] });
    const { file } = buildRecords(base, makeBuildContext());
    const keysB = recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key);
    expect(keysB).toContain('f:src/x.ts');
  });

  it('gives the same bytes for shuffled evidence', () => {
    const ctx = makeBuildContext();
    const base = runEvidence();
    const extra: Window[] = base.windows.map((w) => ({
      ...w,
      files: [...w.files, read('/repo/src/b.ts', 11), { ...read('/repo/src/a.ts', 12), op: 'stat' as const }],
      resolutions: [...w.resolutions, { importer: '/repo/src/a.ts', specifier: './b', target: '/repo/src/b.ts', via: 'vite' as const }],
      testFiles: [...w.testFiles, '/repo/test/shared.setup.ts'],
      children: [
        { command: 'git', allowed: false },
        { command: 'esbuild', allowed: true },
      ],
      envRead: ['TZ', 'LANG', 'NODE_ENV'],
    }));
    const evidence = {
      ...base,
      windows: extra,
      files: [read('/repo/vitest.config.ts', 1), read('/repo/fixtures/data.json', 2), read('/repo/src/x.ts', 3, BY_RUNNER)],
      children: [
        { command: 'esbuild', allowed: true },
        { command: 'tsc', allowed: false },
      ],
      transformed: [...base.transformed, { file: '/repo/src/dyn.ts', deps: ['/repo/fixtures/data.json', '/repo/src/x.ts', '/repo/src/b.ts'] }],
      bookkeeping: ['/repo/node_modules/.vite', '/repo/.vitest-cache'],
    };
    const baseline = encodeRecords(buildRecords(evidence, ctx).file);
    // Every list of the evidence is shuffled with a seeded generator, so a failure replays from its seed.
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 0x7ffffffe }), (seed) => {
        let state = seed;
        const next = (): number => {
          state = (state * 1103515245 + 12345) & 0x7fffffff;
          return state / 0x80000000;
        };
        const shuffle = <T>(items: readonly T[]): T[] => {
          const out = [...items];
          for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(next() * (i + 1));
            [out[i], out[j]] = [out[j]!, out[i]!];
          }
          return out;
        };
        const run = {
          ...evidence,
          windows: shuffle(evidence.windows).map(
            (w): Window => ({
              ...w,
              files: shuffle(w.files),
              scripts: shuffle(w.scripts),
              resolutions: shuffle(w.resolutions),
              children: shuffle(w.children),
              envRead: shuffle(w.envRead),
              testFiles: shuffle(w.testFiles),
            }),
          ),
          files: shuffle(evidence.files),
          resolutions: shuffle(evidence.resolutions),
          transformed: shuffle(evidence.transformed).map((module) => ({ ...module, deps: shuffle(module.deps) })),
          children: shuffle(evidence.children),
          outcomes: shuffle(evidence.outcomes),
          bookkeeping: shuffle(evidence.bookkeeping),
        };
        expect(encodeRecords(buildRecords(run, ctx).file)).toBe(baseline);
      }),
      { numRuns: 60 },
    );
  });

  it('gives the same bytes for Windows evidence', () => {
    const posix = runEvidence({ files: [read('/repo/vitest.config.ts', 1)] });
    const expected = encodeRecords(buildRecords(posix, makeBuildContext()).file);
    const windows = toWindows(posix);
    expect(windows.root).toBe('C:\\repo');
    const built = buildRecords(windows, makeBuildContext());
    expect(encodeRecords(built.file)).toBe(expected);
    expect(built.file.records.every((r) => r.flags.length === 0)).toBe(true);
  });

  it('refuses a window with no project', () => {
    const base = runEvidence();
    const windows: Window[] = [windowFor('test/a.test.ts', { project: 'ghost' })];
    expect(() => buildRecords({ ...base, windows }, makeBuildContext())).toThrow(EvidenceError);
  });
});
