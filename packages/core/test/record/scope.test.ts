import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { envHash } from '../../src/environment.ts';
import type { ProjectEvidence, RunEvidence, Window } from '../../src/record/evidence.ts';
import { EvidenceError, scopeEvidence } from '../../src/record/scope.ts';
import type { ReportedConfig } from '../../src/record/types.ts';

const REPORTED: ReportedConfig = {
  configFile: null,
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
  include: ['**/*.test.ts'],
  exclude: [],
  testNamePattern: null,
  plugins: [],
  outside: 0,
};

function makeProject(overrides: Partial<ProjectEvidence> = {}): ProjectEvidence {
  return {
    name: '',
    mode: 'node',
    isolated: true,
    reported: REPORTED,
    options: {},
    ...overrides,
  };
}

function makeWindow(overrides: Partial<Window> = {}): Window {
  const pid = overrides.pid ?? 1;
  const threadId = overrides.threadId ?? 1;
  return {
    project: '',
    testFiles: ['/repo/test/a.test.ts'],
    scripts: [],
    files: [],
    resolutions: [],
    children: [],
    natives: [],
    envRead: [],
    environment: { runtime: envHash('node 22.18.0') },
    pid,
    threadId,
    worker: `${pid}/${threadId}`,
    ...overrides,
  };
}

function makeRun(overrides: Partial<RunEvidence> = {}): RunEvidence {
  return {
    root: '/repo',
    startedAt: '2026-12-12T00:00:00Z',
    runner: 'vitest 3.0.6',
    preload: true,
    clearing: true,
    rootOptions: {},
    projects: [makeProject()],
    files: [],
    resolutions: [],
    transformed: [],
    children: [],
    natives: [],
    recorderEntries: [],
    windows: [],
    outcomes: [],
    bookkeeping: [],
    ...overrides,
  };
}

describe('scopeEvidence', () => {
  it('gives a test in an isolated project its own windows only', () => {
    const wA = makeWindow({ testFiles: ['/repo/test/a.test.ts'], pid: 10, threadId: 1 });
    const wB = makeWindow({ testFiles: ['/repo/test/b.test.ts'], pid: 11, threadId: 1 });
    const scoped = scopeEvidence(
      makeRun({
        windows: [wB, wA],
        outcomes: [
          { project: '', test: '/repo/test/b.test.ts', state: 'pass' },
          { project: '', test: '/repo/test/a.test.ts', state: 'pass' },
        ],
      }),
    );

    expect(scoped.unrecorded).toEqual([]);
    expect(scoped.held).toEqual([
      { project: '', test: 'test/a.test.ts', windows: [wA] },
      { project: '', test: 'test/b.test.ts', windows: [wB] },
    ]);
  });

  it('gives every test of a project that is not isolated the union of that project\'s windows', () => {
    const wA = makeWindow({ project: 'shared', testFiles: ['/repo/test/a.test.ts'], pid: 10, threadId: 1 });
    const wB = makeWindow({ project: 'shared', testFiles: ['/repo/test/b.test.ts'], pid: 10, threadId: 1 });
    const wOther = makeWindow({ project: 'other', testFiles: ['/repo/test/c.test.ts'], pid: 20, threadId: 1 });

    const scoped = scopeEvidence(
      makeRun({
        projects: [
          makeProject({ name: 'shared', isolated: false }),
          makeProject({ name: 'other', isolated: true }),
        ],
        windows: [wA, wB, wOther],
        outcomes: [
          { project: 'shared', test: '/repo/test/a.test.ts', state: 'pass' },
          { project: 'shared', test: '/repo/test/b.test.ts', state: 'pass' },
          { project: 'other', test: '/repo/test/c.test.ts', state: 'pass' },
        ],
      }),
    );

    expect(scoped.held).toEqual([
      { project: 'shared', test: 'test/a.test.ts', windows: [wA, wB] },
      { project: 'shared', test: 'test/b.test.ts', windows: [wA, wB] },
      { project: 'other', test: 'test/c.test.ts', windows: [wOther] },
    ]);
  });

  it('gives a test the windows its project\'s workers sent to other projects', () => {
    const w1 = makeWindow({ project: 'p1', testFiles: ['/repo/test/a.test.ts'], pid: 10, threadId: 1 });
    const w2 = makeWindow({ project: 'p2', testFiles: ['/repo/test/b.test.ts'], pid: 10, threadId: 1 });
    const w3 = makeWindow({ project: 'p2', testFiles: ['/repo/test/c.test.ts'], pid: 30, threadId: 1 });

    const scoped = scopeEvidence(
      makeRun({
        projects: [makeProject({ name: 'p1', isolated: false }), makeProject({ name: 'p2', isolated: false })],
        windows: [w1, w2, w3],
        outcomes: [
          { project: 'p1', test: '/repo/test/a.test.ts', state: 'pass' },
          { project: 'p2', test: '/repo/test/b.test.ts', state: 'pass' },
        ],
      }),
    );

    expect(scoped.held).toEqual([
      { project: 'p1', test: 'test/a.test.ts', windows: [w1, w2] },
      { project: 'p2', test: 'test/b.test.ts', windows: [w1, w2, w3] },
    ]);
  });

  it('gives a window that names two test files to both', () => {
    const wBoth = makeWindow({ testFiles: ['/repo/test/a.test.ts', '/repo/test/b.test.ts'], pid: 5, threadId: 1 });
    const scoped = scopeEvidence(
      makeRun({
        windows: [wBoth],
        outcomes: [
          { project: '', test: '/repo/test/a.test.ts', state: 'pass' },
          { project: '', test: '/repo/test/b.test.ts', state: 'pass' },
        ],
      }),
    );

    expect(scoped.held).toEqual([
      { project: '', test: 'test/a.test.ts', windows: [wBoth] },
      { project: '', test: 'test/b.test.ts', windows: [wBoth] },
    ]);
  });

  it('lists failed, skipped, browser and typecheck test files as unrecorded', () => {
    const wPass = makeWindow({ project: 'unit', testFiles: ['/repo/test/ok.test.ts'], pid: 1, threadId: 1 });
    const scoped = scopeEvidence(
      makeRun({
        projects: [
          makeProject({ name: 'unit', isolated: true }),
          makeProject({ name: 'web', mode: 'browser', isolated: true }),
          makeProject({ name: 'types', mode: 'typecheck', isolated: true }),
        ],
        windows: [wPass],
        outcomes: [
          { project: 'unit', test: '/repo/test/ok.test.ts', state: 'pass' },
          { project: 'unit', test: '/repo/test/fail.test.ts', state: 'fail' },
          { project: 'unit', test: '/repo/test/skip.test.ts', state: 'skip' },
          { project: 'web', test: '/repo/test/ui.test.ts', state: 'pass' },
          { project: 'types', test: '/repo/test/types.test-d.ts', state: 'pass' },
        ],
      }),
    );

    expect(scoped.held).toEqual([{ project: 'unit', test: 'test/ok.test.ts', windows: [wPass] }]);
    expect(scoped.unrecorded).toEqual([
      { project: 'unit', test: 'test/fail.test.ts', reason: 'failed' },
      { project: 'unit', test: 'test/skip.test.ts', reason: 'skipped' },
      { project: 'types', test: 'test/types.test-d.ts', reason: 'typecheck' },
      { project: 'web', test: 'test/ui.test.ts', reason: 'browser' },
    ]);
  });

  it('lists a file its project only type-checked, and one it did both with, as typecheck', () => {
    const window = (file: string) => makeWindow({ project: 'unit', testFiles: [`/repo/test/${file}`], worker: file });
    const both = { project: 'unit', test: '/repo/test/both.test.ts', state: 'pass' } as const;
    for (const outcomes of [
      [both, { ...both, typecheck: true }],
      [{ ...both, typecheck: true }, both],
    ] as const) {
      const scoped = scopeEvidence(
        makeRun({
          projects: [makeProject({ name: 'unit', isolated: true })],
          windows: [window('a.test.ts'), window('both.test.ts')],
          outcomes: [
            { project: 'unit', test: '/repo/test/a.test.ts', state: 'pass' },
            { project: 'unit', test: '/repo/test/types.test-d.ts', state: 'fail', typecheck: true },
            ...outcomes,
          ],
        }),
      );
      expect(scoped.held.map((held) => held.test)).toEqual(['test/a.test.ts']);
      expect(scoped.unrecorded).toEqual([
        { project: 'unit', test: 'test/both.test.ts', reason: 'typecheck' },
        { project: 'unit', test: 'test/types.test-d.ts', reason: 'typecheck' },
      ]);
    }
  });

  it('refuses two windows from one worker in an isolated project', () => {
    const w1 = makeWindow({ project: 'unit', testFiles: ['/repo/test/a.test.ts'], pid: 7, threadId: 1, worker: 'worker-7' });
    const w2 = makeWindow({ project: 'unit', testFiles: ['/repo/test/b.test.ts'], pid: 8, threadId: 1, worker: 'worker-7' });

    let caught: unknown;
    try {
      scopeEvidence(
        makeRun({
          projects: [makeProject({ name: 'unit', isolated: true })],
          windows: [w1, w2],
          outcomes: [
            { project: 'unit', test: '/repo/test/a.test.ts', state: 'pass' },
            { project: 'unit', test: '/repo/test/b.test.ts', state: 'pass' },
          ],
        }),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(EvidenceError);
    expect((caught as Error).message).toContain('unit');
    expect((caught as Error).message).toContain('worker-7');
  });

  it('refuses a worker that sent windows to two projects when either is isolated', () => {
    const sharedWin = makeWindow({ project: 'shared', testFiles: ['/repo/test/a.test.ts'], worker: 'w1' });
    const isoWin = makeWindow({ project: 'unit', testFiles: ['/repo/test/b.test.ts'], worker: 'w1' });
    const projects = [
      makeProject({ name: 'shared', isolated: false }),
      makeProject({ name: 'unit', isolated: true }),
    ];
    const outcomes = [
      { project: 'shared', test: '/repo/test/a.test.ts', state: 'pass' as const },
      { project: 'unit', test: '/repo/test/b.test.ts', state: 'pass' as const },
    ];

    expect(() => scopeEvidence(makeRun({ projects, windows: [sharedWin, isoWin], outcomes }))).toThrow(EvidenceError);
    expect(() => scopeEvidence(makeRun({ projects, windows: [isoWin, sharedWin], outcomes }))).toThrow(EvidenceError);
  });

  it('accepts a reused process id with a new worker id', () => {
    const w1 = makeWindow({ project: 'unit', testFiles: ['/repo/test/a.test.ts'], pid: 4100, threadId: 0, worker: 'w1' });
    const w2 = makeWindow({ project: 'unit', testFiles: ['/repo/test/b.test.ts'], pid: 4100, threadId: 0, worker: 'w2' });
    const scoped = scopeEvidence(
      makeRun({
        projects: [makeProject({ name: 'unit', isolated: true })],
        windows: [w1, w2],
        outcomes: [
          { project: 'unit', test: '/repo/test/a.test.ts', state: 'pass' },
          { project: 'unit', test: '/repo/test/b.test.ts', state: 'pass' },
        ],
      }),
    );
    expect(scoped.held).toEqual([
      { project: 'unit', test: 'test/a.test.ts', windows: [w1] },
      { project: 'unit', test: 'test/b.test.ts', windows: [w2] },
    ]);
  });

  it('refuses a passing test with no window', () => {
    expect(() =>
      scopeEvidence(
        makeRun({
          windows: [],
          outcomes: [{ project: '', test: '/repo/test/a.test.ts', state: 'pass' }],
        }),
      ),
    ).toThrow(EvidenceError);
  });

  it('refuses a passing test that no window names in a project that is not isolated', () => {
    expect(() =>
      scopeEvidence(
        makeRun({
          projects: [makeProject({ name: 'shared', isolated: false })],
          windows: [makeWindow({ project: 'shared', testFiles: ['/repo/test/a.test.ts'], pid: 10, threadId: 1 })],
          outcomes: [
            { project: 'shared', test: '/repo/test/a.test.ts', state: 'pass' },
            { project: 'shared', test: '/repo/test/b.test.ts', state: 'pass' },
          ],
        }),
      ),
    ).toThrow(EvidenceError);
  });

  it('refuses a test outside the repository', () => {
    expect(() =>
      scopeEvidence(
        makeRun({
          windows: [makeWindow({ testFiles: ['/elsewhere/a.test.ts'] })],
          outcomes: [{ project: '', test: '/elsewhere/a.test.ts', state: 'pass' }],
        }),
      ),
    ).toThrow(EvidenceError);
  });

  it('does not depend on the order of windows or outcomes', () => {
    const w1 = makeWindow({ project: 'shared', testFiles: ['/repo/test/a.test.ts', '/repo/test/b.test.ts'], worker: 'w1' });
    const w2 = makeWindow({ project: 'shared', testFiles: ['/repo/test/b.test.ts'], worker: 'w2' });
    const w3 = makeWindow({ project: 'unit', testFiles: ['/repo/test/u.test.ts'], worker: 'w3' });
    const w4 = makeWindow({ project: 'unit', testFiles: ['/repo/test/v.test.ts'], worker: 'w4' });
    const projects = [
      makeProject({ name: 'shared', isolated: false }),
      makeProject({ name: 'unit', isolated: true }),
    ];
    const windows = [w1, w2, w3, w4];
    const outcomes = [
      { project: 'shared', test: '/repo/test/a.test.ts', state: 'pass' as const },
      { project: 'shared', test: '/repo/test/b.test.ts', state: 'pass' as const },
      { project: 'shared', test: '/repo/test/c.test.ts', state: 'fail' as const },
      { project: 'shared', test: '/repo/test/d.test.ts', state: 'skip' as const },
      { project: 'unit', test: '/repo/test/u.test.ts', state: 'pass' as const },
      { project: 'unit', test: '/repo/test/v.test.ts', state: 'pass' as const },
    ];
    const baseline = scopeEvidence(makeRun({ projects, windows, outcomes }));

    fc.assert(
      fc.property(
        fc.shuffledSubarray(windows, { minLength: windows.length, maxLength: windows.length }),
        fc.shuffledSubarray(outcomes, { minLength: outcomes.length, maxLength: outcomes.length }),
        (shuffledWindows, shuffledOutcomes) => {
          expect(scopeEvidence(makeRun({ projects, windows: shuffledWindows, outcomes: shuffledOutcomes }))).toEqual(
            baseline,
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});
