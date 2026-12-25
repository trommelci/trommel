// Test helper: a fake repository at /repo, the context buildRecords needs for it, and a valid RunEvidence.
import { environment, hashEnvironment } from '../../src/environment.ts';
import { analyzeStatic, readLockfile } from '../../src/graph/static.ts';
import { nestedProjects } from '../../src/lockfile/nested.ts';
import type { BuildContext } from '../../src/record/build.ts';
import type { FileEvent, ObservedResolution, ProjectEvidence, RunEvidence, Window } from '../../src/record/evidence.ts';
import type { JsonValue, ReportedConfig } from '../../src/record/types.ts';
import { fakeRepo } from '../graph/fake-repo.ts';

export const REPO_FILES: Readonly<Record<string, string>> = {
  'src/a.ts': "import { b } from './b'; export const a = b;\n",
  'src/b.ts': 'export const b = 1;\n',
  'src/dyn.ts': 'export const load = (n: string) => import(n);\n',
  'src/x.ts': 'export const x = 1;\n',
  'fixtures/data.json': '{"k":1}\n',
  'test/a.test.ts': "import { a } from '../src/a';\nimport { load } from '../src/dyn';\nvoid a;\nvoid load;\n",
  'test/b.test.ts': "import { b } from '../src/b';\nvoid b;\n",
  'vitest.config.ts': 'export default {};\n',
};

export const TESTS = ['test/a.test.ts', 'test/b.test.ts'];

export interface ContextOverrides {
  readonly files?: Readonly<Record<string, string>>;
  readonly worktreeOid?: (path: string) => string | null;
  readonly ignored?: (path: string) => boolean;
  readonly bookkeeping?: readonly string[];
}

export function makeBuildContext(overrides: ContextOverrides = {}): BuildContext {
  const repo = fakeRepo(overrides.files ?? REPO_FILES);
  const analysis = analyzeStatic({
    objectFormat: 'sha1',
    index: repo.index,
    vfs: repo.vfs,
    sources: repo.sources,
    tests: TESTS,
  });
  return {
    root: '/repo',
    index: repo.index,
    lockfile: readLockfile(repo.vfs),
    nested: nestedProjects(repo.vfs.files(), []),
    bookkeeping: overrides.bookkeeping ?? [],
    worktreeOid: overrides.worktreeOid ?? ((path) => repo.index.entry(path)?.oid ?? null),
    ignored: overrides.ignored ?? (() => false),
    analysis,
    vfs: repo.vfs,
    aliases: [],
    snapshot: { commit: 'c'.repeat(40), tree: 't'.repeat(40) },
    config: null,
  };
}

export function reportedConfig(overrides: Partial<ReportedConfig> = {}): ReportedConfig {
  return {
    configFile: '/repo/vitest.config.ts',
    configImports: [],
    setupFiles: [],
    globalSetup: [],
    environment: 'node',
    runner: null,
    alias: [],
    conditions: [],
    deps: {},
    pool: 'forks',
    isolate: true,
    include: ['test/**/*.test.ts'],
    exclude: [],
    testNamePattern: null,
    plugins: [],
    outside: 0,
    ...overrides,
  };
}

export function projectEvidence(overrides: Partial<ProjectEvidence> = {}): ProjectEvidence {
  return {
    name: '',
    mode: 'node',
    isolated: true,
    reported: reportedConfig(),
    options: { pool: 'forks', root: { path: '' } },
    ...overrides,
  };
}

const PROC = {
  versions: { node: '22.18.0' },
  platform: 'linux',
  arch: 'x64',
  env: { TZ: 'UTC', ImageOS: 'ubuntu24' },
} as unknown as Pick<NodeJS.Process, 'versions' | 'platform' | 'arch' | 'env'>;

export const HASHED_ENV: Readonly<Record<string, string | null>> = hashEnvironment(environment([], PROC));

export function read(path: string, t: number, overrides: Partial<FileEvent> = {}): FileEvent {
  return { op: 'read', path, real: path, found: 'file', t, ...overrides };
}

export function stat(path: string, t: number, found: 'file' | 'dir' | null = 'file'): FileEvent {
  return { op: 'stat', path, real: path, found, t };
}

export function windowFor(test: string, overrides: Partial<Window> = {}): Window {
  const n = TESTS.indexOf(test) + 1;
  return {
    project: '',
    testFiles: [`/repo/${test}`],
    scripts: [`/repo/${test}`],
    files: [],
    resolutions: [],
    children: [],
    natives: [],
    envRead: [],
    environment: HASHED_ENV,
    pid: 100 + n,
    threadId: 0,
    worker: `w${n}`,
    ...overrides,
  };
}

function pair(importer: string, specifier: string, target: string): ObservedResolution {
  return { importer: `/repo/${importer}`, specifier, target: `/repo/${target}`, via: 'vite' };
}

/** What Vite logs for the fixture's static imports; the dynamic pair is in the first window. */
export const STATIC_PAIRS: readonly ObservedResolution[] = [
  pair('test/a.test.ts', '../src/a', 'src/a.ts'),
  pair('test/a.test.ts', '../src/dyn', 'src/dyn.ts'),
  pair('src/a.ts', './b', 'src/b.ts'),
  pair('test/b.test.ts', '../src/b', 'src/b.ts'),
];

export function runEvidence(overrides: Partial<RunEvidence> = {}): RunEvidence {
  const windowA = windowFor('test/a.test.ts', {
    scripts: ['/repo/test/a.test.ts', '/repo/src/a.ts', '/repo/src/b.ts', '/repo/src/dyn.ts'],
    files: [read('/repo/fixtures/data.json', 10)],
    resolutions: [pair('src/dyn.ts', './x', 'src/x.ts')],
  });
  const windowB = windowFor('test/b.test.ts', { scripts: ['/repo/test/b.test.ts', '/repo/src/b.ts'] });
  const transformed = ['src/a.ts', 'src/b.ts', 'src/dyn.ts', 'src/x.ts', 'test/a.test.ts', 'test/b.test.ts'].map((file) => ({
    file: `/repo/${file}`,
    deps: file === 'src/a.ts' ? ['/repo/src/b.ts'] : [],
  }));
  return {
    root: '/repo',
    startedAt: '2026-12-13T09:00:00Z',
    runner: 'vitest 3.0.6',
    preload: true,
    clearing: true,
    rootOptions: { root: { path: '' }, globals: false } satisfies JsonValue,
    projects: [projectEvidence()],
    files: [],
    resolutions: STATIC_PAIRS,
    transformed,
    children: [],
    natives: [],
    recorderEntries: [],
    windows: [windowA, windowB],
    outcomes: TESTS.map((test) => ({ project: '', test: `/repo/${test}`, state: 'pass' as const })),
    bookkeeping: [],
    ...overrides,
  };
}

/** The same evidence with every path of the repository in Windows form, in three spellings. */
export function toWindows<T>(value: T): T {
  const spell = (rest: string): string => {
    switch (rest.length % 3) {
      case 0:
        return `C:\\repo${rest.replaceAll('/', '\\')}`;
      case 1:
        return `file:///C:/repo${rest}`;
      default:
        return `c:\\repo${rest.replaceAll('/', '\\')}`;
    }
  };
  const walk = (v: unknown, key: string | null): unknown => {
    if (typeof v === 'string') {
      if (key === 'root') {
        return v === '/repo' ? 'C:\\repo' : v;
      }
      return v === '/repo' || v.startsWith('/repo/') ? spell(v.slice('/repo'.length)) : v;
    }
    if (Array.isArray(v)) {
      return v.map((item) => walk(item, null));
    }
    if (typeof v === 'object' && v !== null) {
      return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, walk(item, k)]));
    }
    return v;
  };
  return walk(value, null) as T;
}
