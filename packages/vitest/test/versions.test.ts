import { describe, expect, it } from 'vitest';

import { supportFor, type PoolSettings } from '../src/versions.ts';

const base: PoolSettings = {
  pool: 'forks',
  isolate: true,
  rootPoolIsolate: true,
  single: false,
  matchGlobs: false,
};

describe('supportFor', () => {
  it('refuses Vitest below 3.0', () => {
    expect(() => supportFor('2.1.9')).toThrow();
  });

  it('handles Vitest 3.0.6 isolation and enables clearing', () => {
    const s = supportFor('3.0.6');
    expect(s.clearing).toBe(true);
    expect(s.isolates(base)).toBe(true);
    expect(s.isolates({ ...base, pool: 'threads' })).toBe(true);
    expect(s.isolates({ ...base, isolate: false })).toBe(true);
    expect(s.isolates({ ...base, rootPoolIsolate: false })).toBe(false);
    expect(s.isolates({ ...base, single: true })).toBe(false);
    expect(s.isolates({ ...base, matchGlobs: true })).toBe(false);
    expect(s.isolates({ ...base, pool: 'vmThreads' })).toBe(false);
  });

  it('handles Vitest 4.1.11, 5.1.0, and 6.0.0 isolation and disables clearing', () => {
    for (const ver of ['4.1.11', '5.1.0', '6.0.0']) {
      const s = supportFor(ver);
      expect(s.clearing).toBe(false);
      expect(s.isolates(base)).toBe(true);
      expect(s.isolates({ ...base, pool: 'threads' })).toBe(true);
      expect(s.isolates({ ...base, rootPoolIsolate: false })).toBe(true);
      expect(s.isolates({ ...base, isolate: false })).toBe(false);
      expect(s.isolates({ ...base, pool: 'vmForks' })).toBe(false);
    }
  });
});
