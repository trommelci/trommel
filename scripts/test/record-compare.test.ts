import { describe, expect, it } from 'vitest';

import type { Flag, RecordsFile, TestRecord } from '@trommel/core';

import { compareRecordFiles } from '../lib/record-compare.ts';

function recordOf(test: string, closure: TestRecord['closure'], flags: readonly Flag[] = [], commit = 'c1'): TestRecord {
  return {
    test,
    project: 'unit',
    snapshot: { commit, tree: `tree of ${commit}` },
    config: null,
    engine: 'e',
    recorder: 'r',
    time: '2026-12-28T00:00:00Z',
    environment: {},
    closure,
    digest: '',
    discharged: [],
    flags,
    sources: { static: 0, declared: 0, dynamic: 0 },
    envRead: [],
  };
}

const fileOf = (...records: readonly TestRecord[]): RecordsFile => ({
  format: 'trommel-records-1',
  configs: {},
  records,
  unrecorded: [],
});

const file = fileOf(
  recordOf('a.ts', [['f:a.ts', '1'], ['p:win', '1'], ['f:x.ts', '1']], [['subprocess', 'git']]),
  recordOf('b.ts', [['f:b.ts', '1'], ['p:win', '1']]),
  recordOf('win.ts', []),
);

describe('compareRecordFiles', () => {
  it('finds no difference between a file and itself', () => {
    const same = compareRecordFiles(file, file);
    expect(same.byNode).toEqual([]);
    expect([same.onlyA, same.onlyB]).toEqual([[], []]);
    expect(same.tests['unit\0a.ts']).toEqual({
      onlyA: [],
      onlyB: [],
      changed: [],
      flagsA: [['subprocess', 'git']],
      flagsB: [['subprocess', 'git']],
    });
  });

  it('names the tests and the nodes that differ, the most common node first', () => {
    const other = fileOf(
      recordOf('a.ts', [['f:a.ts', '1'], ['f:x.ts', '2'], ['p:linux', '1']]),
      recordOf('b.ts', [['f:b.ts', '1']]),
      recordOf('linux.ts', []),
    );
    const { onlyA, onlyB, tests, byNode } = compareRecordFiles(file, other);
    expect(onlyA).toEqual(['unit\0win.ts']);
    expect(onlyB).toEqual(['unit\0linux.ts']);
    expect(tests).toEqual({
      'unit\0a.ts': {
        onlyA: ['p:win'],
        onlyB: ['p:linux'],
        changed: ['f:x.ts'],
        flagsA: [['subprocess', 'git']],
        flagsB: [],
      },
      'unit\0b.ts': { onlyA: ['p:win'], onlyB: [], changed: [], flagsA: [], flagsB: [] },
    });
    expect(byNode).toEqual([
      ['p:win', 2],
      ['f:x.ts', 1],
      ['p:linux', 1],
    ]);
  });

  it('refuses records of different commits or trees', () => {
    expect(() => compareRecordFiles(file, fileOf(recordOf('a.ts', [], [], 'c2')))).toThrow(/different commits/);
    expect(() => compareRecordFiles(fileOf(...file.records, recordOf('z.ts', [], [], 'c2')), file)).toThrow(/different commits/);
    const [first] = file.records;
    const otherTree = { ...first!, snapshot: { commit: 'c1', tree: 'another' } };
    expect(() => compareRecordFiles(file, fileOf(otherTree))).toThrow(/different commits/);
  });
});
