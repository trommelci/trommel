import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { envHash } from '../../src/environment.ts';
import { ENGINE } from '../../src/graph/static.ts';
import { encodeRecords, parseRecords, RecordsError } from '../../src/record/file.ts';
import { mergeRecords } from '../../src/record/merge.ts';
import { RECORDER, RECORDS_FORMAT, type Flag, type RecordsFile, type ReportedConfig, type TestRecord, type Unrecorded } from '../../src/record/types.ts';
import { sampleRecord } from './sample.ts';

const CFG = 'c'.repeat(64);
const CFG_A = 'a'.repeat(64);
const CFG_B = 'b'.repeat(64);

const CONFIG_A: ReportedConfig = {
  configFile: 'vitest.config.ts',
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

const makeFile = (
  records: readonly TestRecord[],
  configs: Readonly<Record<string, ReportedConfig>> = {},
  unrecorded: readonly Unrecorded[] = [],
): RecordsFile => ({
  format: RECORDS_FORMAT,
  configs,
  records,
  unrecorded,
});

describe('mergeRecords', () => {
  const recordArb = fc
    .record({
      test: fc.constantFrom('a.test.ts', 'b.test.ts'),
      project: fc.constantFrom('', 'p'),
      envVal: fc.constantFrom('x', 'y'),
      node: fc.constantFrom('f:a', 'f:b'),
      hash: fc.constantFrom('1', '2', null),
      time: fc.constantFrom('2026-12-12T00:00:00Z', '2026-12-12T01:00:00Z'),
      flags: fc.constantFrom<readonly Flag[]>([], [['subprocess', 'git']]),
    })
    .map(({ test, project, envVal, node, hash, time, flags }) =>
      sampleRecord({
        test,
        project,
        environment: { runtime: envHash(envVal) },
        closure: [[node, hash]],
        time,
        flags,
      }),
    );

  const unrecordedArb = fc.record<Unrecorded>({
    test: fc.constantFrom('c.test.ts', 'd.test.ts'),
    project: fc.constantFrom('', 'p'),
    reason: fc.constantFrom('failed', 'skipped'),
  });

  it('any split of a record set into shards, merged in any order, gives the same bytes', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(recordArb, fc.integer({ min: 0, max: 3 })), { maxLength: 16 }),
        fc.array(fc.tuple(unrecordedArb, fc.integer({ min: 0, max: 3 })), { maxLength: 8 }),
        fc.integer({ min: 1, max: 4 }),
        fc.array(fc.integer({ min: 0, max: 1000 }), { minLength: 4, maxLength: 4 }),
        (assignedRecords, assignedUnrecorded, shardCount, orderWeights) => {
          const buckets: TestRecord[][] = Array.from({ length: shardCount }, () => []);
          const unrecBuckets: Unrecorded[][] = Array.from({ length: shardCount }, () => []);
          for (const [rec, idx] of assignedRecords) {
            buckets[idx % shardCount]!.push(rec);
          }
          for (const [entry, idx] of assignedUnrecorded) {
            unrecBuckets[idx % shardCount]!.push(entry);
          }

          const shards = buckets.map((recs, i) => makeFile(recs, { [CFG]: CONFIG_A }, unrecBuckets[i]));
          const indices = shards.map((_, i) => i).sort((a, b) => orderWeights[a]! - orderWeights[b]! || a - b);
          const shuffled = indices.map((i) => shards[i]!);

          const all = makeFile(
            assignedRecords.map(([r]) => r),
            { [CFG]: CONFIG_A },
            assignedUnrecorded.map(([u]) => u),
          );
          expect(encodeRecords(mergeRecords(shuffled))).toBe(encodeRecords(mergeRecords([all])));
        },
      ),
      { numRuns: 300 },
    );
  });

  it('merges are commutative, associative and idempotent over every record field', () => {
    const fullRecordArb = fc
      .record({
        test: fc.constantFrom('a.test.ts', 'b.test.ts'),
        project: fc.constantFrom('', 'p'),
        envVal: fc.constantFrom('x', 'y'),
        node: fc.constantFrom('f:a', 'f:b'),
        hash: fc.constantFrom('1', '2', null),
        time: fc.constantFrom('2026-12-12T00:00:00Z', '2026-12-12T01:00:00Z'),
        flags: fc.constantFrom<readonly Flag[]>([], [['subprocess', 'git']], [['preload-missing', '']]),
        envRead: fc.constantFrom<readonly string[]>([], ['A']),
        discharged: fc.constantFrom<readonly (readonly [string, string])[]>([], [['u:src/a.ts', 'c1']]),
        snapshot: fc.constantFrom(
          { commit: '0'.repeat(40), tree: '1'.repeat(40) },
          { commit: '2'.repeat(40), tree: '3'.repeat(40) },
        ),
        engine: fc.constantFrom(ENGINE, 'trommel-static-5'),
        config: fc.constantFrom<string | null>(null, 'a'.repeat(64)),
      })
      .map(({ test, project, envVal, node, hash, time, flags, envRead, discharged, snapshot, engine, config }) =>
        sampleRecord({
          test,
          project,
          environment: { runtime: envHash(envVal) },
          closure: [[node, hash]],
          time,
          flags,
          envRead,
          discharged: discharged.length > 0 ? [[node, 'c1']] : [],
          snapshot,
          engine,
          config,
        }),
      );

    const configB: ReportedConfig = { ...CONFIG_A, isolate: false };
    const recordSetArb = fc
      .record({
        records: fc.array(fullRecordArb, { maxLength: 8 }),
        unrecorded: fc.array(unrecordedArb, { maxLength: 4 }),
        hasA: fc.boolean(),
        hasB: fc.boolean(),
      })
      .map(({ records, unrecorded, hasA, hasB }) => {
        const configs: Record<string, ReportedConfig> = {};
        if (hasA) {
          configs[CFG_A] = CONFIG_A;
        }
        if (hasB) {
          configs[CFG_B] = configB;
        }
        return makeFile(records, configs, unrecorded);
      });

    const encodeAndRoundTrip = (file: RecordsFile): string => {
      const bytes = encodeRecords(file);
      expect(encodeRecords(parseRecords(bytes))).toBe(bytes);
      return bytes;
    };

    fc.assert(
      fc.property(recordSetArb, recordSetArb, recordSetArb, (a, b, c) => {
        const ab = mergeRecords([a, b]);
        const bc = mergeRecords([b, c]);
        const abc1 = encodeAndRoundTrip(mergeRecords([ab, c]));
        const abc2 = encodeAndRoundTrip(mergeRecords([a, bc]));
        const cab = encodeAndRoundTrip(mergeRecords([c, a, b]));
        expect(abc1).toBe(abc2);
        expect(abc1).toBe(cab);

        const abBytes = encodeAndRoundTrip(ab);
        const baBytes = encodeAndRoundTrip(mergeRecords([b, a]));
        expect(abBytes).toBe(baBytes);

        const aaBytes = encodeAndRoundTrip(mergeRecords([a, a]));
        const justABytes = encodeAndRoundTrip(mergeRecords([a]));
        expect(aaBytes).toBe(justABytes);
      }),
      { numRuns: 500 },
    );
  });

  it('is idempotent', () => {
    const f = makeFile(
      [
        sampleRecord({ test: 'test/a.test.ts' }),
        sampleRecord({ test: 'test/b.test.ts', flags: [['subprocess', 'git']] }),
      ],
      { [CFG]: CONFIG_A },
      [{ test: 'test/fail.test.ts', project: '', reason: 'failed' }],
    );
    expect(encodeRecords(mergeRecords([f, f]))).toBe(encodeRecords(mergeRecords([f])));
  });

  it('is associative', () => {
    const a = makeFile([sampleRecord({ test: 'test/a.test.ts', time: '2026-12-12T03:00:00Z' })], { [CFG]: CONFIG_A });
    const b = makeFile([sampleRecord({ test: 'test/a.test.ts', time: '2026-12-12T01:00:00Z' })], { [CFG]: CONFIG_A });
    const c = makeFile([sampleRecord({ test: 'test/b.test.ts', flags: [['preload-missing', '']] })], { [CFG]: CONFIG_A });

    expect(encodeRecords(mergeRecords([mergeRecords([a, b]), c]))).toBe(
      encodeRecords(mergeRecords([a, mergeRecords([b, c])])),
    );
  });

  it('keeps one of two equal records, the earliest', () => {
    const late = sampleRecord({ time: '2026-12-12T02:00:00Z' });
    const early = sampleRecord({ time: '2026-12-12T01:00:00Z' });

    const merged = mergeRecords([makeFile([late]), makeFile([early])]);
    expect(merged.records).toHaveLength(1);
    expect(merged.records[0]!.time).toBe('2026-12-12T01:00:00Z');
  });

  it('breaks equal-time duplicate ties deterministically by smaller canonical JSON', () => {
    const a = sampleRecord({ envRead: ['Z_VAR'] });
    const b = sampleRecord({ envRead: ['A_VAR'] });

    const forward = mergeRecords([makeFile([a]), makeFile([b])]);
    const backward = mergeRecords([makeFile([b]), makeFile([a])]);
    expect(forward.records).toHaveLength(1);
    expect(forward.records[0]!.envRead).toEqual(['A_VAR']);
    expect(encodeRecords(forward)).toBe(encodeRecords(backward));
  });

  it('keeps both of two records that differ in flags or environment', () => {
    const base = sampleRecord();
    const withFlag = sampleRecord({ flags: [['subprocess', 'git']] });
    const diffEnv = sampleRecord({ environment: { runtime: envHash('node 24.0.0') } });

    const merged = mergeRecords([makeFile([base]), makeFile([withFlag]), makeFile([diffEnv])]);
    expect(merged.records).toHaveLength(3);
  });

  it('keeps records of different engines apart', () => {
    const current = sampleRecord({ time: '2026-12-12T02:00:00Z' });
    const older = sampleRecord({ engine: 'trommel-engine-0', time: '2026-12-12T01:00:00Z' });
    const otherRecorder = sampleRecord({ recorder: 'trommel-vitest-0' });
    const otherConfig = sampleRecord({ config: 'f'.repeat(64) });

    const merged = mergeRecords([makeFile([current]), makeFile([older]), makeFile([otherRecorder]), makeFile([otherConfig])]);
    expect(merged.records).toHaveLength(4);
    expect(merged.records.filter((record) => record.engine === ENGINE && record.recorder === RECORDER && record.config === current.config)).toHaveLength(1);
  });

  it('unites unrecorded entries without duplicates and accepts equal configs', () => {
    const reorderedConfig: ReportedConfig = {
      outside: CONFIG_A.outside,
      plugins: CONFIG_A.plugins,
      testNamePattern: CONFIG_A.testNamePattern,
      exclude: CONFIG_A.exclude,
      include: CONFIG_A.include,
      isolate: CONFIG_A.isolate,
      pool: CONFIG_A.pool,
      deps: CONFIG_A.deps,
      conditions: CONFIG_A.conditions,
      alias: CONFIG_A.alias,
      runner: CONFIG_A.runner,
      environment: CONFIG_A.environment,
      globalSetup: CONFIG_A.globalSetup,
      setupFiles: CONFIG_A.setupFiles,
      configImports: CONFIG_A.configImports,
      configFile: CONFIG_A.configFile,
    };
    const u: Unrecorded = { test: 'test/fail.test.ts', project: '', reason: 'failed' };
    const merged = mergeRecords([makeFile([], { [CFG]: CONFIG_A }, [u]), makeFile([], { [CFG]: reorderedConfig }, [u])]);
    expect(merged.unrecorded).toEqual([u]);
    expect(merged.configs[CFG]).toEqual(CONFIG_A);
  });

  it('refuses one config key with two contents', () => {
    const other: ReportedConfig = { ...CONFIG_A, isolate: false };
    let caught: unknown;
    try {
      mergeRecords([makeFile([], { myCfgKey: CONFIG_A }), makeFile([], { myCfgKey: other })]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(RecordsError);
    expect((caught as Error).message).toContain('myCfgKey');
  });
});
