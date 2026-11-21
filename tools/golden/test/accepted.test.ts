import { describe, expect, it } from 'vitest';
import { applyAccepted, parseAccepted } from '../src/accepted.ts';
import type { Accepted } from '../src/accepted.ts';
import type { Disagreement } from '../src/check.ts';

type Loose<T> = { [K in keyof T]?: T[K] | undefined };
const entry = (more: Loose<Accepted> = {}): Accepted => {
  const made = { check: 'resolution', file: 'a.ts', specifier: './x', mode: 'node16', class: 'not-runtime', reason: 'a type position', ...more };
  if (made.mode === undefined) delete (made as { mode?: string }).mode;
  return made as Accepted;
};
const found = (more: Loose<Disagreement> = {}): Disagreement => {
  const made = { check: 'resolution', file: 'a.ts', line: 3, specifier: './x', mode: 'node16', expected: 'x.ts', detail: 'not reached', ...more };
  if (made.mode === undefined) delete (made as { mode?: string }).mode;
  return made as Disagreement;
};
const parse = (value: unknown): Accepted[] => parseAccepted(JSON.stringify(value));

describe('parseAccepted', () => {
  it('reads a well-formed list', () => {
    const list = parse([{ check: 'resolution', file: 'a.ts', specifier: './x', mode: 'node16', class: 'not-runtime', reason: 'type position' }, { check: 'imports', file: 'b.ts', specifier: 'fs', class: 'builtin', reason: 'node builtin' }]);
    expect(list).toHaveLength(2);
    expect(list[0]?.mode).toBe('node16');
  });

  it('refuses an unknown class, an empty reason and an unknown field', () => {
    expect(() => parse([{ ...entry(), class: 'flaky' }])).toThrow(/class/);
    expect(() => parse([{ ...entry(), reason: '  ' }])).toThrow(/reason/);
    expect(() => parse([{ ...entry(), extra: 1 }])).toThrow(/extra/);
    expect(() => parse({})).toThrow(/array/);
  });

  it('refuses builtin outside imports and not-runtime outside resolution', () => {
    expect(() => parse([{ ...entry({ check: 'resolution' }), class: 'builtin' }])).toThrow(/builtin/);
    expect(() => parse([{ ...entry({ check: 'imports' }), class: 'not-runtime' }])).toThrow(/not-runtime/);
  });

  it('lets oracle-error and open fit any check', () => {
    for (const check of ['imports', 'resolution', 'configs', 'packages', 'tests']) {
      expect(parse([{ ...entry(), check, class: 'oracle-error' }])).toHaveLength(1);
      expect(parse([{ ...entry(), check, class: 'open' }])).toHaveLength(1);
    }
  });
});

describe('applyAccepted', () => {
  it('matches by check, file, specifier and mode', () => {
    const result = applyAccepted([found()], [entry()]);
    expect(result).toEqual({ unaccepted: [], accepted: 1, open: [], stale: [] });
    const miss = [found({ check: 'configs' }), found({ file: 'b.ts' }), found({ specifier: './y' })];
    expect(applyAccepted(miss, [entry()]).unaccepted).toHaveLength(3);
  });

  it('compares mode when either side has one', () => {
    expect(applyAccepted([found({ mode: 'node16' })], [entry({ mode: 'node16' })]).accepted).toBe(1);
    expect(applyAccepted([found({ mode: 'node16' })], [entry({ mode: 'bundler' })]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ mode: 'node16' })], [entry({ mode: undefined })]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ mode: undefined })], [entry({ mode: 'node16' })]).unaccepted).toHaveLength(1);
    const { mode: _mode, ...bare } = found();
    expect(applyAccepted([bare], [entry({ mode: undefined })]).accepted).toBe(1);
  });

  it('reports an entry that matches nothing as stale', () => {
    const stale = entry({ file: 'gone.ts' });
    const result = applyAccepted([found()], [entry(), stale]);
    expect(result.stale).toEqual([stale]);
  });

  it('lists a matching open entry and counts it as neither accepted nor a failure', () => {
    const open = entry({ class: 'open' });
    const result = applyAccepted([found()], [open]);
    expect(result).toEqual({ unaccepted: [], accepted: 0, open: [open], stale: [] });
  });

  it('accepts one entry for every disagreement it matches', () => {
    expect(applyAccepted([found(), found({ line: 8 })], [entry()]).accepted).toBe(2);
  });

  it('accepts nothing with a builtin entry whose specifier is not a builtin, and reports it stale', () => {
    const wrong = entry({ check: 'imports', class: 'builtin', specifier: 'lodash', mode: undefined });
    const d = found({ check: 'imports', specifier: 'lodash', mode: undefined });
    const result = applyAccepted([d], [wrong]);
    expect(result).toEqual({ unaccepted: [d], accepted: 0, open: [], stale: [wrong] });
    const right = entry({ check: 'imports', class: 'builtin', specifier: 'node:fs', mode: undefined });
    expect(applyAccepted([found({ check: 'imports', specifier: 'node:fs', mode: undefined })], [right]).accepted).toBe(1);
  });
});
