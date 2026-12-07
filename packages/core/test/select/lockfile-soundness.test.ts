// The lockfile soundness property (spec 2026-11-15-pnpm-yarn-lockfiles §9.2, DECISIONS 37 and 45). A
// random install in each layout is written out at S and, after one or two edits, at H; the plan from
// S's map must select every test whose loaded packages differ, as an oracle that walks the placed
// install finds them (./install-tree.ts). That oracle never reads a lockfile and never calls
// `locate`, so a wrong lookup in the model shows as a miss. Packages also require names they do not
// declare (phantom dependencies), which no lockfile records.
//
// No miss is allowed. Before the lockfile node (DECISIONS 45) the property exempted the two residual
// cases of spec §6.4 (rulings R9 and R11), where hoisting, for a reason two or more steps away, moved
// the copy that Node finds by position for a name the test's own workspace package does not declare,
// or for an unmet Berry peer in node-modules. Every test that reaches a package now reaches every
// entry and name node through the lockfile node, so it runs on any change to the resolved lockfile,
// and those moves, phantom requires and classic yarn's unrecorded peers are all seen.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildStaticMap, type StaticInput, type TrommelMap } from '../../src/graph/static.ts';
import { selectStatic, type HeadState, type Selection } from '../../src/select/plan.ts';
import { fakeRepo, type FakeRepo } from '../graph/fake-repo.ts';
import { installOf, installPairArb, loads, TESTS, writeRepo, type Layout, type Version } from './install-tree.ts';

// The planner helpers of plan.test.ts.
const isTest = (path: string) => /\.test\.[jt]s$/.test(path);

function mapOf(repo: FakeRepo, options: Partial<StaticInput> = {}): TrommelMap {
  return buildStaticMap({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: repo.vfs.files().filter(isTest), ...options });
}

function headOf(repo: FakeRepo, options: Partial<HeadState> = {}): HeadState {
  return { objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, tests: repo.vfs.files().filter(isTest), config: null, ...options };
}

const selected = (selection: Selection) => [...selection.affected.map((a) => a.test), ...selection.forced.map((f) => f.test)].sort();

const RUNS = 700;
const LAYOUTS: readonly Layout[] = ['pnpm', 'berry-node-modules', 'berry-pnp', 'classic'];
const KINDS: Readonly<Record<Layout, string>> = { pnpm: 'pnpm', 'berry-node-modules': 'yarn-berry', 'berry-pnp': 'yarn-berry', classic: 'yarn-classic' };

describe.each(LAYOUTS)('lockfile soundness, %s (property)', (layout) => {
  it('selects every test whose loaded packages changed', { timeout: 120_000 }, () => {
    fc.assert(
      fc.property(installPairArb(layout), ({ s, h }) => {
        const sRepo = fakeRepo(writeRepo(s, layout));
        const hRepo = fakeRepo(writeRepo(h, layout));
        const map = mapOf(sRepo);
        const selection = selectStatic(map, headOf(hRepo), {});
        // Both lockfiles were read, or the plan would run everything and prove nothing: S's kind is
        // in its map, and an H lockfile that changed and cannot be read is an L3.
        expect(map.lockfile.kind).toBe(KINDS[layout]);
        expect(selection.escalations.filter((escalation) => escalation.level === 'L3')).toEqual([]);
        const chosen = new Set(selected(selection));
        const misses: { test: string; s: readonly string[]; h: readonly string[] }[] = [];
        for (const test of TESTS) {
          const before = loads(s, layout, test);
          const after = loads(h, layout, test);
          if (!chosen.has(test) && before.join('\n') !== after.join('\n')) {
            misses.push({ test, s: before, h: after });
          }
        }
        expect(misses).toEqual([]);
      }),
      { numRuns: RUNS },
    );
  });
});

// A phantom require loads what the layout puts where the package looks, so the oracle must find it.
// a@1 requires b without declaring it; the root declares a@1 and b@2, and q declares b@1.
describe('a phantom dependency, in the generated install', () => {
  const version = (id: string, dependencies: Record<string, string> = {}, phantom: string | null = null): [string, Version] => {
    const [name, number] = id.split('@') as [string, string];
    return [id, { name, version: number, content: `sha512-${name}-${number}`, dependencies: new Map(Object.entries(dependencies)), peer: null, phantom }];
  };
  const universe = new Map([...['a', 'b', 'c', 'd', 'e'].flatMap((name) => ['1.0.0', '2.0.0'].map((number) => version(`${name}@${number}`))), version('a@1.0.0', {}, 'b')]);
  const tests = new Map(TESTS.map((test) => [test, ['a']]));
  const spec = {
    universe,
    tests,
    importers: new Map([
      ['', new Map([['a', '1.0.0'], ['b', '2.0.0']])],
      ['pkgs/p', new Map<string, string>()],
      ['pkgs/q', new Map([['b', '1.0.0']])],
    ]),
  };

  it.each([
    // The hoisted layouts and Plug'n'Play's fallback give the root's copy, b@2.
    ['classic', 'pkg b@2.0.0 sha512-b-2.0.0'],
    ['berry-node-modules', 'pkg b@2.0.0 sha512-b-2.0.0'],
    ['berry-pnp', 'pkg b@2.0.0 sha512-b-2.0.0'],
    // pnpm's .pnpm/node_modules holds the lowest version used, b@1, which no importer of a declares.
    ['pnpm', 'pkg b@1.0.0 sha512-b-1.0.0'],
  ] as const)('loads the copy the layout puts in reach (%s)', (layout, loaded) => {
    expect(loads(installOf(layout, spec)!, layout, 'x.test.ts')).toEqual(['pkg a@1.0.0 sha512-a-1.0.0', loaded]);
  });
});

// Yarn Berry provides a peer that names the package's parent with the parent itself (berry
// Project.ts), so the generated install must keep that peer visible, and the exemption must not take
// it for unmet. Seed 1's shape: the root declares e@1, q declares e@2, e@2 depends on a@1, and a@1's
// peer is e. At H, q also declares a@2, which takes the root slot a, so a@1 nests under e@2.
describe('a peer that names its parent, in the generated install', () => {
  const version = (id: string, dependencies: Record<string, string> = {}, peer: string | null = null): [string, Version] => {
    const [name, number] = id.split('@') as [string, string];
    return [id, { name, version: number, content: `sha512-${name}-${number}`, dependencies: new Map(Object.entries(dependencies)), peer, phantom: null }];
  };
  const universe = new Map([
    ...['a', 'b', 'c', 'd', 'e'].flatMap((name) => ['1.0.0', '2.0.0'].map((number) => version(`${name}@${number}`))),
    version('a@1.0.0', {}, 'e'),
    version('e@2.0.0', { a: '1.0.0' }),
  ]);
  const tests = new Map(TESTS.map((test) => [test, ['e']]));
  const importers = (q: [string, string][]) => new Map([['', new Map([['e', '1.0.0']])], ['pkgs/p', new Map<string, string>()], ['pkgs/q', new Map(q)]]);
  const s = { universe, tests, importers: importers([['e', '2.0.0']]) };
  const h = { universe, tests, importers: importers([['a', '2.0.0'], ['e', '2.0.0']]) };

  it.each(['berry-node-modules', 'berry-pnp'] as const)('is the parent at S and at H, wherever hoisting puts the package (%s)', (layout) => {
    const expected = ['pkg a@1.0.0 sha512-a-1.0.0', 'pkg e@2.0.0 sha512-e-2.0.0'];
    expect(loads(installOf(layout, s)!, layout, 'pkgs/q/x.test.ts')).toEqual(expected);
    expect(loads(installOf(layout, h)!, layout, 'pkgs/q/x.test.ts')).toEqual(expected);
  });
});
