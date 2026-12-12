import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../../src/canonical-json.ts';
import { envHash } from '../../src/environment.ts';
import {
  closureDigest,
  compareRecords,
  encodeRecords,
  environmentDigest,
  parseRecords,
  RecordsError,
} from '../../src/record/file.ts';
import { RECORDS_FORMAT, type RecordsFile, type ReportedConfig } from '../../src/record/types.ts';
import { sampleRecord } from './sample.ts';

const SAMPLE_CONFIG: ReportedConfig = {
  configFile: 'vitest.config.ts',
  configImports: ['tsconfig.json'],
  setupFiles: ['test/setup.ts'],
  globalSetup: [],
  environment: 'node',
  runner: null,
  alias: [{ find: '@', replacement: 'src' }, { find: { regexp: '^~/(.*)$', flags: '' }, replacement: 'lib/$1' }],
  conditions: ['default'],
  deps: { optimizer: { ssr: { enabled: false } } },
  pool: 'forks',
  isolate: true,
  include: ['**/*.test.ts'],
  exclude: ['**/node_modules/**'],
  testNamePattern: null,
  plugins: ['vite:resolve'],
  outside: 0,
};

describe('record file', () => {
  it('frames the digest as ADR-0005 says', () => {
    const expected = createHash('sha256').update('["trommel-closure-1",[["f:a","1"],["f:b",null]]]').digest('hex');
    expect(closureDigest([['f:a', '1'], ['f:b', null]])).toBe(expected);
  });

  it('writes canonical JSON with a final newline', () => {
    const text = encodeRecords({ format: RECORDS_FORMAT, configs: {}, records: [sampleRecord()], unrecorded: [] });
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toBe(`${canonicalJson(JSON.parse(text))}\n`);
  });

  it('gives the same bytes whatever order records and unrecorded entries come in', () => {
    const r1 = sampleRecord({ test: 'test/a.test.ts', project: 'unit' });
    const r2 = sampleRecord({ test: 'test/b.test.ts', project: '' });
    const u1 = { test: 'test/c.test.ts', project: 'unit', reason: 'failed' as const };
    const u2 = { test: 'test/d.test.ts', project: '', reason: 'skipped' as const };

    const a = encodeRecords({ format: RECORDS_FORMAT, configs: { cfg1: SAMPLE_CONFIG }, records: [r1, r2], unrecorded: [u1, u2] });
    const b = encodeRecords({ format: RECORDS_FORMAT, configs: { cfg1: SAMPLE_CONFIG }, records: [r2, r1], unrecorded: [u2, u1] });
    expect(a).toBe(b);
  });

  it('compares records by test, project, environment digest, digest, then time', () => {
    const base = sampleRecord({ environment: { runtime: envHash('a') } });
    const diffEnv = sampleRecord({ environment: { runtime: envHash('b') } });
    const diffDigest = sampleRecord({ environment: base.environment, closure: [['f:src/b.ts', 'c'.repeat(40)]] });
    const later = sampleRecord({ environment: base.environment, time: '2026-12-12T01:00:00Z' });

    const envCmp = environmentDigest(base.environment) < environmentDigest(diffEnv.environment) ? -1 : 1;
    expect(compareRecords(base, diffEnv)).toBe(envCmp);

    const digCmp = base.digest < diffDigest.digest ? -1 : 1;
    expect(compareRecords(base, diffDigest)).toBe(digCmp);

    expect(compareRecords(base, later)).toBeLessThan(0);
    expect(compareRecords(base, base)).toBe(0);
  });

  it('reads back what it writes', () => {
    const r1 = sampleRecord({
      test: 'test/a.test.ts',
      discharged: [['u:src/a.ts', 'line 1: non-literal']],
      flags: [['subprocess', 'git']],
      envRead: ['TZ'],
    });
    const r2 = sampleRecord({ test: 'test/b.test.ts' });
    const u1 = { test: 'test/c.test.ts', project: '', reason: 'failed' as const };
    const u2 = { test: 'test/d.test.ts', project: 'web', reason: 'browser' as const };
    const file: RecordsFile = {
      format: RECORDS_FORMAT,
      configs: { cfg1: SAMPLE_CONFIG },
      records: [r2, r1],
      unrecorded: [u2, u1],
    };

    const parsed = parseRecords(encodeRecords(file));
    expect(parsed).toEqual({
      format: RECORDS_FORMAT,
      configs: { cfg1: SAMPLE_CONFIG },
      records: [r1, r2],
      unrecorded: [u1, u2],
    });
  });

  const makeInvalid = (): Record<string, unknown> => JSON.parse(encodeRecords({
    format: RECORDS_FORMAT,
    configs: {},
    records: [sampleRecord()],
    unrecorded: [{ test: 'test/fail.test.ts', project: '', reason: 'failed' }],
  })) as Record<string, unknown>;

  const INVALID_CASES: readonly { readonly name: string; readonly field: RegExp; readonly text: () => string }[] = [
    {
      name: 'format trommel-records-2',
      field: /format/i,
      text: () => JSON.stringify({ ...makeInvalid(), format: 'trommel-records-2' }),
    },
    {
      name: 'a closure that is not sorted',
      field: /closure/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        const closure = [['f:z', '1'], ['f:a', '2']] as const;
        rec['closure'] = closure;
        rec['digest'] = closureDigest(closure);
        return JSON.stringify(doc);
      },
    },
    {
      name: 'a closure with a node twice',
      field: /closure/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        const closure = [['f:a', '1'], ['f:a', '2']] as const;
        rec['closure'] = closure;
        rec['digest'] = closureDigest(closure);
        return JSON.stringify(doc);
      },
    },
    {
      name: 'a digest that does not match its closure',
      field: /digest/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        rec['digest'] = '0'.repeat(64);
        return JSON.stringify(doc);
      },
    },
    {
      name: 'an unknown flag kind',
      field: /flag/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        rec['flags'] = [['made-up', 'x']];
        return JSON.stringify(doc);
      },
    },
    {
      name: 'flags that are not sorted',
      field: /flag/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        rec['flags'] = [['untracked-read', 'b'], ['subprocess', 'a']];
        return JSON.stringify(doc);
      },
    },
    {
      name: 'an unknown unrecorded reason',
      field: /reason|unrecorded/i,
      text: () => JSON.stringify({ ...makeInvalid(), unrecorded: [{ test: 'test/x.test.ts', project: '', reason: 'timeout' }] }),
    },
    {
      name: 'an environment value that is a number',
      field: /environment/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        rec['environment'] = { runtime: 22 };
        return JSON.stringify(doc);
      },
    },
    {
      name: 'text that is not JSON',
      field: /json/i,
      text: () => '{not valid json',
    },
    {
      name: '"__proto__" in configs',
      field: /configs/i,
      text: () => {
        const doc = makeInvalid();
        const configs: Record<string, unknown> = {};
        Object.defineProperty(configs, '__proto__', { value: SAMPLE_CONFIG, enumerable: true });
        doc['configs'] = configs;
        return JSON.stringify(doc);
      },
    },
    {
      name: '"__proto__" in environment',
      field: /environment/i,
      text: () => {
        const doc = makeInvalid();
        const rec = (doc['records'] as Record<string, unknown>[])[0]!;
        const env: Record<string, unknown> = {};
        Object.defineProperty(env, '__proto__', { value: envHash('x'), enumerable: true });
        rec['environment'] = env;
        return JSON.stringify(doc);
      },
    },
    {
      name: '"__proto__" in deps',
      field: /deps/i,
      text: () => {
        const doc = makeInvalid();
        const deps: Record<string, unknown> = {};
        Object.defineProperty(deps, '__proto__', { value: { polluted: true }, enumerable: true });
        doc['configs'] = { cfg: { ...SAMPLE_CONFIG, deps } };
        return JSON.stringify(doc);
      },
    },
  ];

  it.each(INVALID_CASES)('rejects $name with RecordsError naming the field', ({ field, text }) => {
    let caught: unknown;
    try {
      parseRecords(text());
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(RecordsError);
    expect((caught as Error).message).toMatch(field);
  });
});
