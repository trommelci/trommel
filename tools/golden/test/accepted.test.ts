import { describe, expect, it } from 'vitest';
import { applyAccepted, parseAccepted } from '../src/accepted.ts';
import type { Accepted } from '../src/accepted.ts';
import type { Disagreement } from '../src/check.ts';

type Loose<T> = { [K in keyof T]?: T[K] | undefined };
const entry = (more: Loose<Accepted> = {}): Accepted => {
  const made = { check: 'resolution', file: 'a.ts', specifier: './x', mode: 'node16', expected: 'x.ts', class: 'not-runtime', reason: 'a type position', ...more };
  const kept = Object.fromEntries(Object.entries(made).filter(([, value]) => value !== undefined));
  return kept as unknown as Accepted;
};
const found = (more: Loose<Disagreement> = {}): Disagreement => {
  const made = { check: 'resolution', file: 'a.ts', line: 3, specifier: './x', mode: 'node16', expected: 'x.ts', detail: 'not reached', ...more };
  const kept = Object.fromEntries(Object.entries(made).filter(([, value]) => value !== undefined));
  return kept as unknown as Disagreement;
};
const parse = (value: unknown): Accepted[] => parseAccepted(JSON.stringify(value));

describe('parseAccepted', () => {
  it('reads a well-formed list', () => {
    const list = parse([{ check: 'resolution', file: 'a.ts', specifier: './x', mode: 'node16', expected: 'x.ts', class: 'not-runtime', reason: 'type position' }, { check: 'imports', file: 'b.ts', specifier: 'fs', class: 'builtin', reason: 'node builtin' }]);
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

  it('refuses wrong field types and omitted required fields', () => {
    const { specifier: _s, ...noSpecifier } = entry();
    expect(() => parse([noSpecifier])).toThrow(/specifier/);
    const { file: _f, ...noFile } = entry();
    expect(() => parse([noFile])).toThrow(/file/);
    const { reason: _r, ...noReason } = entry();
    expect(() => parse([noReason])).toThrow(/reason/);
    expect(() => parse([{ ...entry(), specifier: 3 }])).toThrow(/specifier/);
    expect(() => parse([{ ...entry(), mode: 3 }])).toThrow(/mode/);
    expect(() => parse([{ ...entry(), expected: 3 }])).toThrow(/expected/);
    expect(() => parse([{ ...entry(), check: 'nope' }])).toThrow(/check/);
    expect(() => parse([1])).toThrow(/object/);
    expect(() => parse([{ ...entry(), line: 'x' }])).toThrow(/line/);
  });

  it('wants a line from an imports entry without a specifier, and from no other', () => {
    const base = { check: 'imports', file: 'a.ts', specifier: null, class: 'oracle-error', reason: 'r' };
    expect(() => parse([base])).toThrow(/line/);
    expect(parse([{ ...base, line: 4 }])[0]?.line).toBe(4);
    expect(() => parse([{ ...base, specifier: 'x', line: 4 }])).toThrow(/line/);
  });

  it('lets oracle-error and open fit any check', () => {
    for (const check of ['imports', 'resolution', 'configs', 'packages', 'tests']) {
      expect(parse([{ ...entry(), check, specifier: check === 'imports' ? 'x' : null, class: 'oracle-error' }])).toHaveLength(1);
      expect(parse([{ ...entry(), check, specifier: check === 'imports' ? 'x' : null, class: 'open' }])).toHaveLength(1);
    }
  });
});

describe('applyAccepted', () => {
  it('matches by check, file, specifier, mode and expected', () => {
    const e = entry();
    const result = applyAccepted([found()], [e]);
    expect(result).toEqual({ unaccepted: [], accepted: 1, open: 0, stale: [], absorbed: [1] });
    const miss = [found({ check: 'configs' }), found({ file: 'b.ts' }), found({ specifier: './y' }), found({ expected: 'other.ts' })];
    expect(applyAccepted(miss, [e]).unaccepted).toHaveLength(4);
  });

  it('compares mode and expected when either side has one', () => {
    expect(applyAccepted([found({ mode: 'node16' })], [entry({ mode: 'bundler' })]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ mode: 'node16' })], [entry({ mode: undefined })]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ mode: undefined })], [entry()]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ expected: undefined })], [entry()]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ expected: 'x.ts' })], [entry({ expected: undefined })]).unaccepted).toHaveLength(1);
    expect(applyAccepted([found({ mode: undefined, expected: undefined })], [entry({ mode: undefined, expected: undefined })]).accepted).toBe(1);
  });

  it('keys an imports finding without a specifier by its line', () => {
    const d = found({ check: 'imports', specifier: null, mode: undefined, expected: undefined, line: 4 });
    const e = entry({ check: 'imports', specifier: null, mode: undefined, expected: undefined, class: 'oracle-error', line: 4 });
    expect(applyAccepted([d], [e]).accepted).toBe(1);
    const moved = applyAccepted([{ ...d, line: 9 }], [e]);
    expect(moved.unaccepted).toHaveLength(1);
    expect(moved.stale).toEqual([e]);
  });

  it('keeps a glob finding apart from another by its patterns', () => {
    const d = found({ check: 'imports', specifier: null, mode: undefined, expected: './a/*.ts', line: 4 });
    const e = entry({ check: 'imports', specifier: null, mode: undefined, expected: './b/*.ts', class: 'oracle-error', line: 4 });
    expect(applyAccepted([d], [e]).unaccepted).toHaveLength(1);
  });

  it('reports an entry that matches nothing as stale', () => {
    const stale = entry({ file: 'gone.ts' });
    const result = applyAccepted([found()], [entry(), stale]);
    expect(result.stale).toEqual([stale]);
    expect(result.absorbed).toEqual([1, 0]);
  });

  it('counts findings, not entries, and says how many each entry absorbed', () => {
    const open = entry({ class: 'open', file: 'o.ts' });
    const e = entry();
    const result = applyAccepted([found(), found({ line: 8 }), found({ file: 'o.ts' }), found({ file: 'o.ts', line: 2 }), found({ file: 'o.ts', line: 7 })], [e, open]);
    expect(result).toEqual({ unaccepted: [], accepted: 2, open: 3, stale: [], absorbed: [2, 3] });
  });

  it('counts a finding both an open and a closed entry match as accepted', () => {
    const result = applyAccepted([found()], [entry({ class: 'open' }), entry()]);
    expect(result).toMatchObject({ accepted: 1, open: 0, unaccepted: [], absorbed: [1, 1] });
  });

  it('accepts nothing with a builtin entry whose specifier is not a builtin, and reports it stale', () => {
    const wrong = entry({ check: 'imports', class: 'builtin', specifier: 'lodash', mode: undefined, expected: undefined });
    const d = found({ check: 'imports', specifier: 'lodash', mode: undefined, expected: undefined });
    const result = applyAccepted([d], [wrong]);
    expect(result).toEqual({ unaccepted: [d], accepted: 0, open: 0, stale: [wrong], absorbed: [0] });
    const right = entry({ check: 'imports', class: 'builtin', specifier: 'node:fs', mode: undefined, expected: undefined });
    expect(applyAccepted([found({ check: 'imports', specifier: 'node:fs', mode: undefined, expected: undefined })], [right]).accepted).toBe(1);
  });
});
