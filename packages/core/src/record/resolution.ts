// Judge observed resolutions against PairResolver and clear clearable uncertainty causes (DECISIONS 63, 64 item 7).
import { isBuiltin } from 'node:module';
import { posix } from 'node:path';

import { STATIC } from '../graph/graph.ts';
import { CLEARABLE, fileHash, type CauseKind, type PairResolution, type PairResolver } from '../graph/static.ts';
import { isLoadable } from './deciders.ts';
import type { ObservedResolution } from './evidence.ts';
import { compareStrings } from './file.ts';
import { isImportHelper, mapLocation, standInFor, type MappingContext } from './map-path.ts';
import { isAbsolutePathForRoot } from './path.ts';

export interface Judged {
  /** By importer's repository path: the agreeing pairs' static resolutions. */
  readonly agree: ReadonlyMap<string, readonly PairResolution[]>;
  /** By importer's repository path: the pairs that differ. */
  readonly differ: ReadonlyMap<string, readonly ObservedResolution[]>;
  /** Repository paths that observed resolutions loaded. */
  readonly targets: ReadonlySet<string>;
  /** Pairs whose importer can name a repository file by another path; any of them blocks every clearing (DECISIONS 64 item 7). */
  readonly unattributed: readonly ObservedResolution[];
}

const NODE_MODULES_SEG = 'node_modules/';

function packageNameFromNode(node: string): string | null {
  if (node.startsWith('p:npm:')) {
    const idx = node.lastIndexOf(NODE_MODULES_SEG);
    return idx < 0 ? null : node.slice(idx + NODE_MODULES_SEG.length);
  }
  if (node.startsWith('p:pnpm:') && node.endsWith('@*')) {
    return node.slice('p:pnpm:'.length, -2);
  }
  if (node.startsWith('p:yarn:') && node.endsWith('@*')) {
    return node.slice('p:yarn:'.length, -2);
  }
  return null;
}

function observedTargetKey(
  target: string | null,
  ctx: MappingContext,
): { readonly key: string | null; readonly file?: string } {
  if (target === null) {
    return { key: null };
  }
  if (target.startsWith('node:') || isBuiltin(target)) {
    return { key: 'builtin' };
  }
  const mapped = mapLocation(target, 'run', ctx);
  if (mapped.kind === 'nodes' && mapped.nodes.length === 1) {
    const node = mapped.nodes[0]!;
    if (node.startsWith('f:')) {
      return { key: node, file: node.slice(2) };
    }
    const pkg = packageNameFromNode(node);
    if (pkg !== null) {
      return { key: `pkg:${pkg}` };
    }
  }
  return { key: 'other' };
}

function isOutside(location: string, ctx: MappingContext): boolean {
  const mapped = mapLocation(location, 'run', ctx);
  return mapped.kind === 'none' && mapped.why === 'outside';
}

function pairAgrees(staticRes: PairResolution, targetKey: string | null): boolean {
  // DECISIONS 64 item 7: a pair agrees only when its static resolution raises no uncertainty cause.
  if (staticRes.causes.length > 0) {
    return false;
  }
  if (targetKey === null) {
    return staticRes.targets.length === 0 && staticRes.packages.length === 0 && !staticRes.builtin;
  }
  if (targetKey === 'builtin') {
    return staticRes.builtin;
  }
  if (targetKey.startsWith('f:')) {
    return staticRes.targets.includes(targetKey.slice(2));
  }
  if (targetKey.startsWith('pkg:')) {
    return staticRes.packages.includes(targetKey.slice(4));
  }
  return false;
}

/**
 * A specifier that is an absolute path in the repository, as the relative one that names the same place: a plugin
 * gives such a path for a file it read, and Vite resolves it to itself (DECISIONS 66 item 20), and an alias to a
 * folder makes one of `@/deep/c`, without an extension (DECISIONS 68). Any other specifier is unchanged.
 */
function relativeSpecifier(importer: string, specifier: string, ctx: MappingContext): string {
  if (!isAbsolutePathForRoot(ctx.root, specifier)) {
    return specifier;
  }
  const mapped = mapLocation(specifier, 'run', ctx);
  const node = mapped.kind === 'nodes' && mapped.nodes.length === 1 ? mapped.nodes[0]! : '';
  if (!node.startsWith('f:')) {
    return specifier;
  }
  const relative = posix.relative(posix.dirname(importer), node.slice(2));
  return /^\.\.?(?:\/|$)/.test(relative) ? relative : `./${relative}`;
}

/**
 * The absent files that Vite would have taken before the pair's own, by the project's own extensions. The static
 * resolver tries the default ones, and Vite 8 looks inside Rolldown, where no event shows it. A candidate that exists
 * comes later in the list, or Vite would have taken it.
 */
function withExtensions(
  pair: PairResolution,
  importer: string,
  target: string,
  extensions: readonly string[],
  ctx: MappingContext,
): PairResolution {
  const bases = extensions
    .filter((extension) => target.endsWith(extension))
    .map((extension) => target.slice(0, -extension.length))
    // `./dir` tries `dir.js` before `dir/index.js`.
    .flatMap((base) => (base.endsWith('/index') ? [base, posix.dirname(base)] : [base]));
  const absent = bases
    .flatMap((base) => extensions.map((extension) => `${base}${extension}`))
    .filter((path) => fileHash(ctx.index, path) === null)
    .map((path) => `f:${path}`);
  const from = `f:${importer}`;
  return {
    ...pair,
    nodes: { ...Object.fromEntries(absent.map((node) => [node, null])), ...pair.nodes },
    edges: { ...pair.edges, [from]: { ...Object.fromEntries(absent.map((node) => [node, STATIC])), ...pair.edges[from] } },
  };
}

/**
 * Whether a pair's importer blocks clearing (DECISIONS 64 item 7): a form that can name a repository file
 * by another path, which item 5 rules out. That is a `/@fs/` id, whatever it maps to, and an importer that
 * maps to no node and is no absolute path, `file:` URL or virtual id. Any other importer that maps to no
 * repository file (outside the root, in a package, in bookkeeping, virtual) is skipped.
 */
function blocksClearing(root: string, importer: string, unmapped: boolean): boolean {
  if (importer.startsWith('/@fs/')) {
    return true;
  }
  if (!unmapped || importer.startsWith('\0') || importer.startsWith('/@id/')) {
    return false;
  }
  return !isAbsolutePathForRoot(root, importer);
}

function compareObserved(a: ObservedResolution, b: ObservedResolution): number {
  return (
    compareStrings(a.specifier, b.specifier) ||
    compareStrings(a.via, b.via) ||
    compareStrings(a.target ?? '', b.target ?? '') ||
    compareStrings(a.importer, b.importer)
  );
}

/**
 * Compare observed resolutions against the static map's `PairResolver`. Importers outside the
 * repository or inside `node_modules` are skipped; agreeing pairs contribute static probes while
 * differing or uncertain pairs are kept under `differ`. `extensions` are the projects' own, if they have any.
 */
export function judgeResolutions(
  resolutions: readonly ObservedResolution[],
  pairs: PairResolver,
  ctx: MappingContext,
  extensions: readonly string[] = [],
): Judged {
  const agreeBuckets = new Map<string, Map<string, { readonly sortKey: string; readonly res: PairResolution }>>();
  const differBuckets = new Map<string, Map<string, ObservedResolution>>();
  const targets = new Set<string>();
  const unattributed: ObservedResolution[] = [];

  for (const observed of resolutions) {
    const mappedImporter = mapLocation(observed.importer, 'run', ctx);
    if (blocksClearing(ctx.root, observed.importer, mappedImporter.kind === 'unmapped')) {
      unattributed.push(observed);
      continue;
    }
    if (mappedImporter.kind !== 'nodes') {
      continue;
    }
    // An importer given through a workspace link maps to its one repository file and a name node:
    // it is judged as that file (DECISIONS 64 item 7).
    const files = mappedImporter.nodes.filter((node) => node.startsWith('f:'));
    if (files.length > 1) {
      // No such mapping exists; an importer that names several repository files cannot be tied to one.
      unattributed.push(observed);
      continue;
    }
    if (files.length === 0) {
      continue;
    }
    const importer = files[0]!.slice(2);
    if (isImportHelper(observed.specifier)) {
      continue; // Vite put the import there, not the file.
    }
    const target = observedTargetKey(observed.target, ctx);
    if (observed.via !== 'vite' && isOutside(observed.specifier, ctx) && isOutside(observed.target ?? '', ctx)) {
      continue; // Nothing in the repository chose a file that Node was given by a path outside it.
    }
    if (observed.via === 'import' && (target.key === null || (target.file !== undefined && isLoadable(target.file)))) {
      continue; // What chose it, or would, is in the record without a judgement, whoever asked (DECISIONS 68).
    }
    const kind = observed.via === 'require' ? 'require' : 'static';
    const standIn = standInFor(observed.target ?? '');
    const ownAnswer = standIn !== null && standIn === observed.specifier;
    const specifier = relativeSpecifier(importer, observed.specifier, ctx);
    const resolved = ownAnswer ? pairs.resolveMissing(importer, standIn) : pairs.resolve(importer, specifier, kind);
    const staticRes =
      extensions.length === 0 || ownAnswer || observed.via !== 'vite' || target.file === undefined
        ? resolved
        : withExtensions(resolved, importer, target.file, extensions, ctx);
    if (!ownAnswer && target.file !== undefined) {
      targets.add(target.file);
    }

    if (pairAgrees(staticRes, ownAnswer ? null : target.key)) {
      const bucket =
        agreeBuckets.get(importer) ?? new Map<string, { readonly sortKey: string; readonly res: PairResolution }>();
      const sortKey = `${observed.specifier}\0${kind}${ownAnswer ? '\0stand-in' : ''}`;
      bucket.set(sortKey, { sortKey, res: staticRes });
      agreeBuckets.set(importer, bucket);
    } else {
      const bucket = differBuckets.get(importer) ?? new Map<string, ObservedResolution>();
      const dedupKey = `${observed.specifier}\0${observed.via}\0${observed.target ?? ''}\0${observed.importer}`;
      bucket.set(dedupKey, observed);
      differBuckets.set(importer, bucket);
    }
  }

  const agree = new Map<string, readonly PairResolution[]>();
  for (const importer of [...agreeBuckets.keys()].sort(compareStrings)) {
    const entries = [...agreeBuckets.get(importer)!.values()]
      .sort((a, b) => compareStrings(a.sortKey, b.sortKey))
      .map((entry) => entry.res);
    agree.set(importer, entries);
  }

  const differ = new Map<string, readonly ObservedResolution[]>();
  for (const importer of [...differBuckets.keys()].sort(compareStrings)) {
    const entries = [...differBuckets.get(importer)!.values()].sort(compareObserved);
    differ.set(importer, entries);
  }

  return { agree, differ, targets, unattributed };
}

export interface ClearingInput {
  readonly uncertain: Readonly<Record<string, readonly string[]>>;
  readonly causeKinds: Readonly<Record<string, readonly CauseKind[]>>;
  readonly ran: ReadonlySet<string>;
  readonly transformed: ReadonlySet<string>;
  readonly judged: Judged;
  readonly enabled: boolean;
}

/** Sorted `[node, cause]` pairs for clearable causes of the `u:` nodes in `keys` (DECISIONS 63, 64 item 7). */
export function clearedCauses(keys: Iterable<string>, input: ClearingInput): (readonly [string, string])[] {
  if (!input.enabled || input.judged.unattributed.length > 0) {
    return [];
  }
  const seenPairs = new Set<string>();
  const out: (readonly [string, string])[] = [];

  for (const key of new Set(keys)) {
    if (!key.startsWith('u:')) {
      continue;
    }
    const file = key.slice(2);
    if (!input.ran.has(file) || !input.transformed.has(file) || input.judged.differ.has(file)) {
      continue;
    }
    const causes = input.uncertain[key];
    const kinds = input.causeKinds[key];
    if (causes === undefined || kinds === undefined) {
      continue;
    }
    // A text shared with a cause that is not clearable stays: clearing is by text (DECISIONS 63).
    const kept = new Set<string>();
    for (let i = 0; i < causes.length; i++) {
      const kind = kinds[i];
      if (kind === undefined || !CLEARABLE.has(kind)) {
        kept.add(causes[i]!);
      }
    }
    for (let i = 0; i < causes.length; i++) {
      const kind = kinds[i];
      const cause = causes[i];
      if (kind === undefined || cause === undefined || !CLEARABLE.has(kind) || kept.has(cause)) {
        continue;
      }
      const pairKey = `${key}\0${cause}`;
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        out.push([key, cause]);
      }
    }
  }

  return out.sort((a, b) => compareStrings(a[0], b[0]) || compareStrings(a[1], b[1]));
}

/** Whether every uncertainty cause on `key` is present in `cleared` (DECISIONS 63). */
export function isCleared(
  key: string,
  cleared: readonly (readonly [string, string])[],
  uncertain: ClearingInput['uncertain'],
): boolean {
  const causes = uncertain[key];
  if (causes === undefined || causes.length === 0) {
    return false;
  }
  const clearedForKey = new Set<string>();
  for (const [node, cause] of cleared) {
    if (node === key) {
      clearedForKey.add(cause);
    }
  }
  return causes.every((cause) => clearedForKey.has(cause));
}

/** Sorted repository paths that executed (`ran`) without an explanation in `explained` (design §4.4). */
export function unexplainedLoads(ran: ReadonlySet<string>, explained: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const path of ran) {
    if (!explained.has(path)) {
      out.push(path);
    }
  }
  return out.sort(compareStrings);
}
