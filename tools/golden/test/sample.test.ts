import type { TrommelMap } from '@trommel/core';
import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sampleEdges } from '../src/sample.ts';

type Edges = Record<string, Record<string, number>>;
const mapOf = (edges: Edges): TrommelMap => ({ edges }) as unknown as TrommelMap;

const EDGES: Edges = {
  'f:src/a.ts': { 'f:src/b.ts': 1, 'r:lib': 1, 'p:npm:node_modules/x': 1, 'u:src/a.ts': 1 },
  'f:src/b.ts': { 'f:src/c.ts': 1, 'f:src/d.ts': 3, 'r:lib': 2 },
  'f:src/c.ts': { 'f:src/d.ts': 1, 'g:glob:x': 4 },
  'f:src/d.ts': { 'f:src/e.ts': 1 },
};

describe('sampleEdges', () => {
  it('gives the same sample for the same map', () => {
    expect(sampleEdges(mapOf(EDGES), 4)).toEqual(sampleEdges(mapOf(EDGES), 4));
  });

  it('does not depend on the order edges were written in', () => {
    const reversed: Edges = {};
    for (const from of Object.keys(EDGES).reverse()) {
      reversed[from] = Object.fromEntries(Object.entries(EDGES[from]!).reverse());
    }
    expect(sampleEdges(mapOf(reversed), 5)).toEqual(sampleEdges(mapOf(EDGES), 5));
  });

  it('is capped by size and sorted by from, then to', () => {
    const sample = sampleEdges(mapOf(EDGES), 5);
    expect(sample).toHaveLength(5);
    expect(sample).toEqual([...sample].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0)));
  });

  it('takes everything when the map has fewer edges than size', () => {
    expect(sampleEdges(mapOf(EDGES), 100)).toHaveLength(10);
  });

  it('covers every stratum when size is at least the number of strata', () => {
    const strata = ['f>f', 'f>r', 'f>p', 'f>u', 'f>g'];
    for (const size of [5, 6, 9]) {
      const sample = sampleEdges(mapOf(EDGES), size);
      expect(new Set(sample.map(([from, to]) => `${from[0]}>${to[0]}`))).toEqual(new Set(strata));
    }
  });

  it('takes the edge whose SHA-256 of from, NUL and to ranks lowest in each stratum', () => {
    const rank = (from: string, to: string): string => createHash('sha256').update(`${from}\0${to}`).digest('hex');
    const ff = Object.entries(EDGES)
      .flatMap(([from, out]) => Object.keys(out).map((to): [string, string] => [from, to]))
      .filter(([from, to]) => from.startsWith('f:') && to.startsWith('f:'))
      .sort((x, y) => (rank(...x) < rank(...y) ? -1 : 1));
    const sample = sampleEdges(mapOf(EDGES), 5);
    expect(sample.filter(([, to]) => to.startsWith('f:')).map(([from, to]) => [from, to])).toEqual([ff[0]!]);
  });

  it('keeps the provenance of the edge', () => {
    expect(sampleEdges(mapOf(EDGES), 100)).toContainEqual(['f:src/b.ts', 'f:src/d.ts', 3]);
  });

  it('keeps the sample when an unsampled edge of a larger stratum is removed', () => {
    const arbEdges = fc.dictionary(
      fc.constantFrom('f:a', 'f:b', 'f:c', 'f:d', 'f:e', 'f:f'),
      fc.dictionary(fc.constantFrom('f:a', 'f:b', 'f:c', 'f:d', 'f:e', 'f:f', 'r:x', 'r:y', 'r:z', 'p:q', 'p:r', 'u:s'), fc.constantFrom(1, 2, 4, 3)),
    );
    fc.assert(
      fc.property(arbEdges, fc.integer({ min: 1, max: 12 }), fc.nat(), (edges, size, pick) => {
        const sample = sampleEdges(mapOf(edges), size);
        const kept = new Set(sample.map(([from, to]) => `${from}\0${to}`));
        const sampledIn = new Map<string, number>();
        const totalIn = new Map<string, number>();
        const unsampled: [string, string][] = [];
        for (const [from, out] of Object.entries(edges)) {
          for (const to of Object.keys(out)) {
            const stratum = `${from[0]}>${to[0]}`;
            totalIn.set(stratum, (totalIn.get(stratum) ?? 0) + 1);
            if (kept.has(`${from}\0${to}`)) {
              sampledIn.set(stratum, (sampledIn.get(stratum) ?? 0) + 1);
            } else {
              unsampled.push([from, to]);
            }
          }
        }
        const candidates = unsampled.filter(([from, to]) => {
          const stratum = `${from[0]}>${to[0]}`;
          return totalIn.get(stratum)! > (sampledIn.get(stratum) ?? 0);
        });
        if (candidates.length === 0) {
          return;
        }
        const [from, to] = candidates[pick % candidates.length]!;
        const smaller: Edges = {};
        for (const [f, out] of Object.entries(edges)) {
          smaller[f] = Object.fromEntries(Object.entries(out).filter(([t]) => !(f === from && t === to)));
        }
        expect(sampleEdges(mapOf(smaller), size)).toEqual(sample);
      }),
    );
  });
});
