import { createHash } from 'node:crypto';
import { canonicalJson, canonicalJsonPretty } from '@trommel/core';
import type { TrommelMap } from '@trommel/core';
import { describe, expect, it } from 'vitest';
import type { Built } from '../src/build.ts';
import type { Pin } from '../src/pins.ts';
import { causeClass, diffSummaries, renderSummary, summarize } from '../src/summary.ts';
import type { CheckTotals, Summary } from '../src/summary.ts';
import type { Patterns } from '../src/patterns.ts';
import type { Golden } from '../src/tree.ts';

const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

const MAP = {
  version: 1,
  engine: 'trommel-static-4',
  objectFormat: 'sha1',
  rootTree: 'a'.repeat(40),
  undecodable: 0,
  config: 'c'.repeat(40),
  lockfile: { kind: 'none' },
  snapshot: [
    ['040000', 't1', 'src'],
    ['100644', 'b1', 'src/a.test.ts'],
    ['100644', 'b2', 'src/b.test.ts'],
    ['100644', 'b3', 'src/c.ts'],
    ['100644', 'b4', 'src/d.d.ts'],
    ['100644', 'b5', 'src/x.tsx'],
    ['100644', 'b6', 'README.md'],
  ],
  nodes: { 'f:src/a.test.ts': 'h', 'f:src/b.test.ts': 'h', 'f:src/c.ts': 'h', 'f:src/x.tsx': 'h', 'u:src/x.tsx': 'h', 'r:lib': 'h', 'p:npm:node_modules/y': null },
  edges: {
    'f:src/a.test.ts': { 'f:src/c.ts': 1, 'f:src/b.test.ts': 3 },
    'f:src/b.test.ts': { 'f:src/x.tsx': 1 },
    'f:src/c.ts': { 'r:lib': 1, 'p:npm:node_modules/y': 5 },
    'f:src/x.tsx': { 'u:src/x.tsx': 1 },
  },
  globs: {},
  tests: ['src/b.test.ts', 'src/a.test.ts'],
  uncertain: { 'u:src/x.tsx': ['line 3: lexer jsx-syntax', 'line 9: hono is unresolved (not found)'] },
} as unknown as TrommelMap;

const PIN: Pin = { name: 'acme/widget', url: 'https://github.com/acme/widget.git', commit: 'c'.repeat(40), tree: 't'.repeat(40), objectFormat: 'sha1' };
const GOLDEN: Golden = { commit: 'g'.repeat(40), tree: 'u'.repeat(40), configBlob: 'c'.repeat(40) };
const PATTERNS: Patterns = { unlexedImports: 1, fileLinks: 2, createRequireSites: 3, globBars: 4, shadowedWorkspaces: 5 };
const TOTALS: CheckTotals = { files: 6, unparsed: 0, sites: 10, resolutions: 9, disagreements: 2, accepted: 1, open: 1 };

function build(map: TrommelMap): Built {
  const json = canonicalJson(map);
  return { map, json, smap: new Uint8Array([1, 2, 3, 4]) };
}
type Writable<T> = { -readonly [K in keyof T]: T[K] extends object ? Writable<T[K]> : T[K] };
const draft = (s: Summary): Writable<Summary> => structuredClone(s) as Writable<Summary>;
const summarized = (map: TrommelMap = MAP): Summary => summarize({ pin: PIN, golden: GOLDEN, built: build(map), patterns: PATTERNS, totals: TOTALS });

describe('summarize', () => {
  const s = summarized();

  it('carries the identity fields', () => {
    expect([s.repo, s.commit, s.tree, s.goldenTree, s.engine, s.config]).toEqual(['acme/widget', PIN.commit, PIN.tree, GOLDEN.tree, 'trommel-static-4', GOLDEN.configBlob]);
    expect(s.map).toEqual({ jsonSha256: sha256(canonicalJson(MAP)), smapLength: 4, smapSha256: sha256(new Uint8Array([1, 2, 3, 4])) });
    expect(s.patterns).toEqual(PATTERNS);
    expect(s.check).toEqual(TOTALS);
  });

  it('counts files that are not trees, and those that are lexed', () => {
    expect(s.counts.files).toBe(6);
    expect(s.counts.lexed).toBe(4); // a.test.ts, b.test.ts, c.ts, x.tsx; not d.d.ts or README.md
    expect(s.counts.tests).toBe(2);
  });

  it('counts nodes by the prefix before the first colon', () => {
    expect(s.counts.nodes).toEqual({ f: 4, u: 1, r: 1, p: 1 });
  });

  it('counts edges by provenance bit', () => {
    // 1 static: a>c, b>x, c>lib, x>u; 3 = static+dynamic: a>b; 5 = static+declared: c>y
    expect(s.counts.edges).toEqual({ static: 6, dynamic: 1, declared: 1 });
  });

  it('counts uncertain files and the tests that reach one', () => {
    expect(s.counts.uncertainFiles).toBe(1);
    expect(s.counts.testsReachingUncertain).toBe(2); // b.test.ts imports x.tsx; a.test.ts reaches it through b.test.ts
    expect(s.uncertain).toEqual(MAP.uncertain);
  });

  it('does not count a test that cannot reach a u: node', () => {
    const map = { ...MAP, edges: { ...MAP.edges, 'f:src/a.test.ts': { 'f:src/c.ts': 1 } } } as unknown as TrommelMap;
    expect(summarized(map).counts.testsReachingUncertain).toBe(1);
  });

  it('hashes the sorted tests joined by a newline', () => {
    expect(s.testsSha256).toBe(sha256('src/a.test.ts\nsrc/b.test.ts'));
  });

  it('counts the cause classes of every reason', () => {
    expect(s.causes).toEqual({ 'lexer jsx-syntax': 1, '<name> is unresolved (not found)': 1 });
  });

  it('samples edges', () => {
    expect(s.sample.length).toBe(6);
  });

  it('renders canonical pretty JSON', () => {
    expect(renderSummary(s)).toBe(canonicalJsonPretty(s));
  });
});

describe('causeClass', () => {
  it.each([
    ['line 12: hono is unresolved (not found)', '<name> is unresolved (not found)'],
    ['line 3: lexer jsx-syntax', 'lexer jsx-syntax'],
    ['line 1: mitata is not in pnpm-lock.yaml', '<name> is not in pnpm-lock.yaml'],
    ['line 4: a require import with a non-literal specifier is unresolved (non-literal)', 'a require import with a non-literal specifier is unresolved (non-literal)'],
    ['line 2: a require-resolve import with a non-literal specifier is unresolved (non-literal)', 'a require-resolve import with a non-literal specifier is unresolved (non-literal)'],
    // A specifier is any string: empty, the word `a`, or with spaces. The class comes from the end
    // of the reason, which the engine writes the same way for every specifier.
    ['line 7:  is unresolved (invalid package name)', '<name> is unresolved (invalid package name)'],
    ['line 1: a is not in yarn.lock', '<name> is not in yarn.lock'],
    ['line 1: a a is not in pnpm-lock.yaml', '<name> is not in pnpm-lock.yaml'],
    ['line 9: not a module name is not in yarn.lock', '<name> is not in yarn.lock'],
    ['line 5: a b is unresolved (not found)', '<name> is unresolved (not found)'],
    ['line 3: ./x.ts is unresolved (x) is unresolved (not found)', '<name> is unresolved (not found)'],
    ['line 6: ~/config depends on a config that cannot be read', '<name> depends on a config that cannot be read'],
    ['line 8: react: there is no lockfile', '<name>: there is no lockfile'],
    // The JSX automatic runtime's imports (DECISIONS 44) keep their own class.
    ['line 2: JSX automatic runtime: react is not in pnpm-lock.yaml', 'JSX automatic runtime: <name> is not in pnpm-lock.yaml'],
    ['line 1: JSX automatic runtime: ./jsx/jsx-runtime is unresolved (not found)', 'JSX automatic runtime: <name> is unresolved (not found)'],
    ['line 1: JSX automatic runtime: the import source depends on a tsconfig that cannot be read', 'JSX automatic runtime: the import source depends on a tsconfig that cannot be read'],
    // A bare import below a nested project's lockfile (DECISIONS 47): one class per project.
    ['line 2: lodash: dev-docs has its own lockfile', '<name>: dev-docs has its own lockfile'],
    ['line 1: a: b: scripts/release has its own lockfile', '<name>: scripts/release has its own lockfile'],
  ])('%s', (reason, expected) => {
    expect(causeClass(reason)).toBe(expected);
  });
});

describe('diffSummaries', () => {
  const base = summarized();

  it('gives nothing for equal summaries', () => {
    expect(diffSummaries(base, structuredClone(base))).toEqual([]);
  });

  it('names a changed node count and an added uncertain file', () => {
    const committed = draft(base);
    committed.counts.nodes['f'] = 607;
    committed.uncertain = {};
    const current = draft(base);
    current.counts.nodes['f'] = 610;
    current.uncertain = { 'u:src/x.ts': ['line 3: lexer jsx-syntax'] };
    expect(diffSummaries(committed, current)).toEqual(['counts.nodes.f: 607 → 610', '+ uncertain src/x.ts: line 3: lexer jsx-syntax']);
  });

  it('prints a missing number as 0 and a missing string as (none)', () => {
    const committed = draft(base);
    delete committed.counts.nodes['p'];
    const current = draft(base);
    expect(diffSummaries(committed, current)).toEqual(['counts.nodes.p: 0 → 1']);
    const other = draft(base) as unknown as Record<string, unknown>;
    delete other['engine'];
    expect(diffSummaries(other as unknown as Summary, base)).toEqual(['engine: (none) → trommel-static-4']);
  });

  it('prints removed uncertain reasons and sample edges', () => {
    const committed = draft(base);
    const current = draft(base);
    current.uncertain = { 'u:src/x.tsx': ['line 3: lexer jsx-syntax'] };
    current.sample = current.sample.slice(1);
    const removed = base.sample[0]!;
    expect(diffSummaries(committed, current)).toEqual([
      '- uncertain src/x.tsx: line 9: hono is unresolved (not found)',
      `- sample ${removed[0]} ${removed[1]} ${removed[2]}`,
    ]);
  });

  it('sorts scalar lines by path', () => {
    const current = draft(base);
    current.repo = 'other/repo';
    current.check = { ...current.check, open: 0 };
    current.counts.tests = 3;
    expect(diffSummaries(base, current)).toEqual(['check.open: 1 → 0', 'counts.tests: 2 → 3', 'repo: acme/widget → other/repo']);
  });
});
