// Compute a record's closure over the union graph of S and count node provenance (ADR-0005, DECISIONS 64 item 8).
import type { TreeIndex } from '../git/diff.ts';
import { DECLARED, STATIC } from '../graph/graph.ts';
import { fileHash, listingHash, type LockfileState, type TrommelMap } from '../graph/static.ts';
import { compareStrings } from './file.ts';
import type { ClosurePair, Sources } from './types.ts';

export interface DynamicGraph {
  /** Hashes the record computed itself: the probes of agreeing pairs. */
  readonly nodes: ReadonlyMap<string, string | null>;
  readonly edges: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface ClosureContext {
  readonly map: TrommelMap;
  readonly index: TreeIndex;
  readonly lockfile: LockfileState;
}

function bfs(
  seed: string,
  mapEdges: TrommelMap['edges'],
  lockfile: LockfileState,
  dynamicEdges: DynamicGraph['edges'] | null,
  mask: number | null,
): Set<string> {
  const visited = new Set<string>([seed]);
  const queue: string[] = [seed];

  let head = 0;
  while (head < queue.length) {
    const u = queue[head++]!;
    const out = Object.hasOwn(mapEdges, u) ? mapEdges[u] : undefined;
    if (out !== undefined) {
      for (const [v, prov] of Object.entries(out)) {
        if ((mask === null || (prov & mask) !== 0) && !visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
    if (lockfile.kind === 'parsed') {
      for (const v of lockfile.lockfile.dependencies(u)) {
        if (!visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
    if (dynamicEdges !== null) {
      const dynOut = dynamicEdges.get(u);
      if (dynOut !== undefined) {
        for (const v of dynOut) {
          if (!visited.has(v)) {
            visited.add(v);
            queue.push(v);
          }
        }
      }
    }
  }

  return visited;
}

function nodeHash(key: string, dynamic: DynamicGraph, ctx: ClosureContext): string | null {
  const inMap = Object.hasOwn(ctx.map.nodes, key);
  if (dynamic.nodes.has(key)) {
    const own = dynamic.nodes.get(key) ?? null;
    if (inMap && (ctx.map.nodes[key] ?? null) !== own) {
      throw new Error(`closure: the record's hash for node ${JSON.stringify(key)} contradicts the map's`);
    }
    return own;
  }
  if (inMap) {
    return ctx.map.nodes[key] ?? null;
  }
  if (key.startsWith('f:')) {
    return fileHash(ctx.index, key.slice(2));
  }
  if (key.startsWith('d:')) {
    return listingHash(ctx.index, key.slice(2));
  }
  if (key.startsWith('p:')) {
    if (ctx.lockfile.kind !== 'parsed') {
      throw new Error(`closure: cannot hash package node ${JSON.stringify(key)} without a parsed lockfile`);
    }
    return ctx.lockfile.lockfile.hash(key) ?? null;
  }
  throw new Error(`closure: cannot hash node ${JSON.stringify(key)}`);
}

/** Forward reach from `f:<test>` across static, declared, lockfile, and dynamic edges (DECISIONS 64 item 8). */
export function closureOf(
  test: string,
  dynamic: DynamicGraph,
  ctx: ClosureContext,
): { closure: ClosurePair[]; sources: Sources } {
  const seed = `f:${test}`;
  const staticReach = bfs(seed, ctx.map.edges, ctx.lockfile, null, STATIC);
  const declaredReach = bfs(seed, ctx.map.edges, ctx.lockfile, null, STATIC | DECLARED);
  const totalReach = bfs(seed, ctx.map.edges, ctx.lockfile, dynamic.edges, null);

  const closure: ClosurePair[] = [...totalReach]
    .sort(compareStrings)
    .map((key) => [key, nodeHash(key, dynamic, ctx)] as const);

  return {
    closure,
    sources: {
      static: staticReach.size,
      declared: declaredReach.size - staticReach.size,
      dynamic: totalReach.size - declaredReach.size,
    },
  };
}
