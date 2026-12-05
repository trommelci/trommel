// A sample of a map's edges that is chosen by hash, never at random: the same map gives the same
// sample, and an edge that was not chosen can leave the map without changing it.

import { createHash } from 'node:crypto';
import type { TrommelMap } from '@trommel/core';

export type SampledEdge = readonly [from: string, to: string, provenance: number];

export const SAMPLE_SIZE = 100;

const kindOf = (key: string): string => key.slice(0, Math.max(key.indexOf(':'), 0));
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Strata are `<kind of from>><kind of to>`. Each is ranked by the SHA-256 of `from\0to`, and the
 * lowest-ranked remaining edge of each stratum is taken in turn, in sorted stratum order. */
export function sampleEdges(map: TrommelMap, size: number = SAMPLE_SIZE): SampledEdge[] {
  const strata = new Map<string, { rank: string; edge: SampledEdge }[]>();
  for (const [from, out] of Object.entries(map.edges)) {
    for (const [to, provenance] of Object.entries(out)) {
      const stratum = `${kindOf(from)}>${kindOf(to)}`;
      const rank = createHash('sha256').update(`${from}\0${to}`).digest('hex');
      let list = strata.get(stratum);
      if (list === undefined) {
        list = [];
        strata.set(stratum, list);
      }
      list.push({ rank, edge: [from, to, provenance] });
    }
  }
  const queues = [...strata.keys()].sort(compare).map((stratum) => strata.get(stratum)!.sort((x, y) => compare(x.rank, y.rank)));
  const chosen: SampledEdge[] = [];
  for (let depth = 0; chosen.length < size; depth++) {
    let any = false;
    for (const queue of queues) {
      const entry = queue[depth];
      if (entry !== undefined && chosen.length < size) {
        chosen.push(entry.edge);
        any = true;
      }
    }
    if (!any) {
      break;
    }
  }
  return chosen.sort((x, y) => compare(x[0], y[0]) || compare(x[1], y[1]));
}
