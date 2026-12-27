import { describe, expect, it } from 'vitest';

import { DIGEST_EXCLUDED, normalizeConfigValue, runnerConfigDigest } from '../../src/record/config.ts';
import type { JsonValue } from '../../src/record/types.ts';

describe('normalizeConfigValue', () => {
  it('normalizes what JSON cannot hold', () => {
    expect(
      normalizeConfigValue(
        { a: /x/g, f: () => 1, u: undefined, p: '/repo/src/a.ts', q: '/elsewhere', n: [1, 'b'] },
        '/repo',
      ),
    ).toEqual({
      a: { regexp: 'x', flags: 'g' },
      f: { function: true },
      p: { path: 'src/a.ts' },
      q: '/elsewhere',
      n: [1, 'b'],
    });
  });

  it('makes Windows paths repository-relative whatever the separator or drive case', () => {
    expect(normalizeConfigValue({ a: 'C:\\repo\\src\\a.ts', b: 'c:/repo/src/a.ts' }, 'C:\\repo')).toEqual({
      a: { path: 'src/a.ts' },
      b: { path: 'src/a.ts' },
    });
  });

  it("keeps a class instance's name and contents", () => {
    class Foo {
      x = 1;
    }
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic['self'] = cyclic;

    expect(normalizeConfigValue(new Map([['k', 1]]), '/repo')).toEqual({ class: 'Map', entries: [['k', 1]] });
    expect(normalizeConfigValue(new Set(['a']), '/repo')).toEqual({ class: 'Set', values: ['a'] });
    expect(normalizeConfigValue(new Date(0), '/repo')).toEqual({ class: 'Date', time: '1970-01-01T00:00:00.000Z' });
    expect(normalizeConfigValue(new Foo(), '/repo')).toEqual({ class: 'Foo', x: 1 });
    expect(normalizeConfigValue(cyclic, '/repo')).toEqual({ a: 1, self: { cycle: true } });
  });

  it('normalizes a sparse array without crashing the digest', () => {
    const sparse: unknown[] = [];
    sparse[1] = 1;
    const normalized = normalizeConfigValue(sparse, '/repo');
    expect(normalized).toEqual([null, 1]);
    expect(Object.hasOwn(normalized as unknown[], 0)).toBe(true);
    expect(() => runnerConfigDigest(normalized, {})).not.toThrow();
  });
});

describe('runnerConfigDigest', () => {
  it('lists the 20 excluded keys', () => {
    expect(DIGEST_EXCLUDED).toHaveLength(20);
  });

  it.each(DIGEST_EXCLUDED)('ignores %s', (key) => {
    const base = runnerConfigDigest({ pool: 'forks' }, { environment: 'node' });
    expect(runnerConfigDigest({ pool: 'forks', [key]: 'ignored' }, { environment: 'node' })).toBe(base);
    expect(runnerConfigDigest({ pool: 'forks' }, { environment: 'node', [key]: 'ignored' })).toBe(base);
  });

  it('keeps testNamePattern', () => {
    expect(runnerConfigDigest({ testNamePattern: 'smoke' }, {})).not.toBe(runnerConfigDigest({}, {}));
  });

  it('ignores sequence.seed unless shuffle is on', () => {
    const offA = runnerConfigDigest({ sequence: { shuffle: false, seed: 1 } }, {});
    const offB = runnerConfigDigest({ sequence: { shuffle: false, seed: 2 } }, {});
    expect(offA).toBe(offB);

    const onA = runnerConfigDigest({ sequence: { shuffle: true, seed: 1 } }, {});
    const onB = runnerConfigDigest({ sequence: { shuffle: true, seed: 2 } }, {});
    expect(onA).not.toBe(onB);

    const filesA = runnerConfigDigest({ sequence: { shuffle: { files: true }, seed: 1 } }, {});
    const filesB = runnerConfigDigest({ sequence: { shuffle: { files: true }, seed: 2 } }, {});
    expect(filesA).not.toBe(filesB);
  });

  // Vitest 5's resolved options repeat the raw command line in `cliOptions`, and which options the
  // run gave in `providedOptions`.
  it.each(['cliOptions', 'providedOptions'])('applies the same exclusions inside %s', (key) => {
    const digest = (value: Record<string, JsonValue>): string => runnerConfigDigest({ [key]: value }, { [key]: value });
    const base = digest({ config: 'c.js' });
    expect(digest({ config: 'c.js', shard: '1/3', maxWorkers: 2, coverage: { provider: 'p' }, reporter: ['dot'] })).toBe(base);
    expect(digest({ config: 'c.js', sequence: { seed: 5 } })).toBe(base);
    expect(digest({ config: 'c.js', testTimeout: 1234 })).not.toBe(base);
    expect(digest({ config: 'c.js', environment: 'jsdom' })).not.toBe(base);
    expect(digest({ config: 'c.js', sequence: { shuffle: true, seed: 5 } })).not.toBe(
      digest({ config: 'c.js', sequence: { shuffle: true, seed: 6 } }),
    );
  });

  it('does not depend on key order', () => {
    const a = runnerConfigDigest({ b: 2, a: 1 }, { d: 4, c: 3 });
    const b = runnerConfigDigest({ a: 1, b: 2 }, { c: 3, d: 4 });
    expect(a).toBe(b);
  });

  it("tells the root's options from the project's", () => {
    const opt = { environment: 'jsdom' };
    expect(runnerConfigDigest(opt, {})).not.toBe(runnerConfigDigest({}, opt));
  });
});
