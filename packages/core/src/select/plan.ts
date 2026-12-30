// Static selection (architecture §3.3 steps 1–4, §3.5) from a base map S to a head snapshot H. With
// no records, nothing here proves a skip safe (ADR-0005, kickoff gap 1): the would-skip set is
// unproven static reachability, reported in shadow mode only.
//
// Δ(S,H): files and listings come from the Merkle descent against the snapshot stored in the map;
// g: and p: nodes, and the r: and c: hubs, are recomputed at H and compared. Every u: node is
// always a seed. What the graph cannot see escalates, and a map or input that cannot be trusted
// runs everything (L3).
//
// Unmapped inputs (L1, ADR-0005, DECISIONS 29): a changed file that is not a node, and a changed
// node that no test of the map reaches. Something outside the graph may still read it: a child
// process, the runner's main process, a CI step. Every node of its owning package (the deepest
// workspace member that holds it, else the root) then counts as changed, so the escalation follows
// dependencies into other packages and each test it forces gets a why-path. For a glob, which has
// no path, the inputs are the files that entered or left it, and the packages of the scripts that
// lead to it escalate too (DECISIONS 67). `inputs.ignore` exempts every kind by path, and the plan
// lists what it exempted.
//
// The environment is no part of this (ADR-0003, DECISIONS 28). A plan is a function of the map,
// the head tree and the config; whether a record fits the machine that runs a test is checked in
// that job, once records exist (ADR-0005).
import { merkleDiff, type FileChange, type TreeIndex } from '../git/diff.ts';
import type { ObjectFormat } from '../git/git.ts';
import { forwardReach, reverseReach, whyPath, type Graph } from '../graph/graph.ts';
import { mapGraph, mapIndex } from '../graph/map.ts';
import { globHash, hubHash, isHub, isModule, readLockfile, type LockfileState, type MapLockfile, type TrommelMap } from '../graph/static.ts';
import { isLockfileNode, isNameNode, lockfileNodeKey } from '../lockfile/lockfile.ts';
import { nameOfId } from '../lockfile/model.ts';
import { LOCKFILE_PATHS } from '../lockfile/npm.ts';
import { matchGlobs } from '../resolve/glob.ts';
import { Resolver, type Vfs } from '../resolve/resolver.ts';

/** Changes to this file are an L3: it defines the tests and the rules themselves. */
export const CONFIG_PATH = 'trommel.config.json';

export interface HeadState {
  readonly objectFormat: ObjectFormat;
  readonly index: TreeIndex;
  readonly vfs: Vfs;
  readonly tests: readonly string[];
  /** The blob id of trommel.config.json at H, or null. */
  readonly config: string | null;
}

export interface PlanRules {
  /** Unmapped inputs that never escalate (`inputs.ignore`), matched against their paths. */
  readonly ignore?: readonly string[];
  /** Tests that always run (`selection.alwaysRun`). */
  readonly alwaysRun?: readonly string[];
}

export interface Escalation {
  readonly level: 'L1' | 'L3';
  readonly cause: string;
  /** For L1: the owning package directory ('' is the repository root). */
  readonly scope?: string;
  /** For the root: only its own tests run, not every test that reaches it (DECISIONS 67). */
  readonly testsOnly?: true;
}

export interface Selection {
  /** Every test at H, sorted. */
  readonly tests: readonly string[];
  /** Nodes whose hash differs between S and H, sorted. */
  readonly changed: readonly string[];
  /** `u:` nodes, seeds on every plan. */
  readonly uncertain: readonly string[];
  readonly escalations: readonly Escalation[];
  /** Tests that reach a seed, each with a shortest path from the test to it. */
  readonly affected: readonly { readonly test: string; readonly path: readonly string[] }[];
  /**
   * Tests that run for another reason: new, `alwaysRun`, or an escalation. An L1 test has a path
   * from the test to a node of the escalated package.
   */
  readonly forced: readonly { readonly test: string; readonly reason: string; readonly path?: readonly string[] }[];
  /** The rest: unproven static reachability, never a safe skip in M1. */
  readonly wouldSkip: readonly string[];
  /** Paths of unmapped inputs that `inputs.ignore` exempted from L1, sorted. */
  readonly ignored: readonly string[];
}

/**
 * `prebuilt` is the graph of `map` when the caller already has it, as the SMAP decoder does; without
 * it the graph is built from the map.
 */
export function selectStatic(map: TrommelMap, head: HeadState, rules: PlanRules, prebuilt?: Graph): Selection {
  const tests = [...new Set(head.tests)].sort(compareStrings);
  const headLockfile = readLockfile(head.vfs);
  const fatal = untrusted(map, head, headLockfile);
  if (fatal !== null) {
    return runAll(tests, fatal);
  }
  const delta = merkleDiff(mapIndex(map), head.index);
  const lockfileChange = unparseableLockfileChange(map.lockfile, headLockfile, delta.files);
  if (lockfileChange !== null) {
    return runAll(tests, lockfileChange);
  }

  const changed = new Set<string>();
  for (const change of delta.files) {
    if (Object.hasOwn(map.nodes, `f:${change.path}`)) {
      changed.add(`f:${change.path}`);
    }
  }
  for (const dir of delta.listings) {
    if (Object.hasOwn(map.nodes, `d:${dir}`)) {
      changed.add(`d:${dir}`);
    }
  }
  const resolver = new Resolver(head.vfs);
  for (const key of recomputedChanges(map, head, headLockfile, resolver)) {
    changed.add(key);
  }
  const hubs = changedHubs(map, head, resolver, delta.listings.length > 0);
  for (const key of hubs.changed) {
    changed.add(key);
  }
  // Every u: node, not only those with causes: a damaged map must not hide one.
  const uncertain = Object.keys(map.nodes).filter((key) => key.startsWith('u:')).sort(compareStrings);

  const escalations: Escalation[] = [];
  const ignored = new Set<string>();
  const ignore = rules.ignore ?? [];
  const exempt = (path: string): boolean => {
    if (matchGlobs([path], ignore).length === 0) {
      return false;
    }
    ignored.add(path);
    return true;
  };
  const named = new Set<string>(); // paths that an escalation names already
  const globbed = Object.values(map.globs);
  for (const change of delta.files) {
    const { path, kind } = change;
    const handled = Object.hasOwn(map.nodes, `f:${path}`) || path === CONFIG_PATH || LOCKFILE_PATHS.includes(path);
    // A new module nothing loaded at S can only matter through probes and listings already in Δ. A
    // new file that a glob of the map matches shows in Δ as that glob's changed hash, and one that
    // a changed hub now finds, as that hub's.
    const seen = kind === 'added' && (isModule(path) || hubs.found.has(path) || globbed.some((patterns) => matchGlobs([path], patterns).length > 0));
    if (handled || seen || exempt(path)) {
      continue;
    }
    named.add(path);
    escalations.push({ level: 'L1', scope: resolver.packageOf(path), cause: `${path} was ${kind} and is not in the graph` });
  }

  const graph = prebuilt ?? mapGraph(map);
  const lockfilePath = 'path' in map.lockfile ? map.lockfile.path : null;
  const pathOf = (key: string): string | null => nodePath(key, lockfilePath);
  // A changed node that no test of the map reaches is an unmapped input. The map's tests, not H's:
  // a deleted test reaches its own node. A u: node is never in `changed`; it is a seed regardless.
  //
  // Reach is judged here as if the lockfile node did not exist (DECISIONS 45). It makes any test that
  // reaches a package reach every package, which selects those tests on any lockfile change; it is no
  // evidence that what a runner or a tool loads outside the graph is reached, which is what this rule
  // guards (DECISIONS 29, HANDOFF §10 item 18). So it is not followed, it is itself never an unmapped
  // input, and neither is a name node that only it points at: such a node is in the map only for it,
  // and every change it shows is also a changed entry or lookup, or an addition, which no map holds.
  const lockfileNode = 'path' in map.lockfile ? graph.id(lockfileNodeKey(map.lockfile.kind)) : undefined;
  const tested = forwardReach(
    graph,
    map.tests.map((test) => graph.id(`f:${test}`)!),
    new Set(lockfileNode === undefined ? [] : [lockfileNode]),
  );
  const onlyForLockfileNode = (id: number): boolean => {
    for (let k = graph.revOffsets[id]!; k < graph.revOffsets[id + 1]!; k++) {
      if (graph.revSources[k] !== lockfileNode) {
        return false;
      }
    }
    return true;
  };
  for (const key of [...changed].sort(compareStrings)) {
    const id = graph.id(key)!;
    if (tested[id] === 1 || isLockfileNode(key) || (isNameNode(key) && onlyForLockfileNode(id))) {
      continue;
    }
    const path = pathOf(key);
    // The install reads the root lockfile, and what that changes is in the p: nodes (DECISIONS 37), as for a lockfile
    // that is no node. It is a file node when a script names a directory above it (DECISIONS 26).
    if (key.startsWith('f:') && LOCKFILE_PATHS.includes(path!)) {
      continue;
    }
    if (path !== null) {
      if (!exempt(path)) {
        named.add(path);
        escalations.push({ level: 'L1', scope: resolver.packageOf(path), cause: `${key.startsWith('f:') ? path : key} changed and no test reaches it` });
      }
      continue;
    }
    // A glob has no path of its own. Its hash covers which files match and nothing else, so what
    // changed is the files that entered or left it, and each belongs to its own package (DECISIONS 67).
    const patterns = map.globs[key];
    const moved = patterns === undefined ? [] : delta.files.filter((change) => change.kind !== 'modified' && matchGlobs([change.path], patterns).length > 0);
    if (moved.length === 0) {
      escalations.push({ level: 'L1', scope: '', cause: `${key} changed and no test reaches it` });
      continue;
    }
    const inputs = moved.filter((change) => !exempt(change.path));
    const causeOf = (change: FileChange): string => `${change.path} was ${change.kind}, and a glob that no test reaches matches it`;
    for (const change of inputs) {
      if (!named.has(change.path)) {
        named.add(change.path);
        escalations.push({ level: 'L1', scope: resolver.packageOf(change.path), cause: causeOf(change) });
      }
    }
    // A test may start a script that leads to the glob, most likely one of its own package. Every
    // test reaches the root's package.json, so for a script of the root only the root's own tests run.
    for (const node of inputs.length === 0 ? [] : reverseReach(graph, [id]).order) {
      const from = graph.name(node);
      const scope = from.startsWith('f:') ? resolver.packageOf(from.slice(2)) : null;
      if (scope !== null && !escalations.some((escalation) => escalation.scope === scope)) {
        escalations.push({ level: 'L1', scope, ...(scope === '' ? { testsOnly: true } : {}), cause: `${causeOf(inputs[0]!)} (from ${from.slice(2)})` });
      }
    }
  }

  const seeds = [...changed, ...uncertain].map((key) => graph.id(key)!);
  const reach = reverseReach(graph, seeds);
  const known = new Set(map.tests);
  const scopes = [...new Set(escalations.filter(({ testsOnly }) => testsOnly !== true).map(({ scope }) => scope!))];
  const rootTests = new Set(escalations.some(({ testsOnly }) => testsOnly === true) ? map.tests.filter((test) => resolver.packageOf(test) === '') : []);
  const packageNodes = Object.keys(map.nodes).filter((key) => {
    const path = pathOf(key);
    return path !== null && (rootTests.has(path) || scopes.some((scope) => within(path, scope)));
  });
  const escalated = reverseReach(graph, packageNodes.map((key) => graph.id(key)!));
  const affected: { test: string; path: string[] }[] = [];
  const forced: { test: string; reason: string; path?: string[] }[] = [];
  const alwaysRun = rules.alwaysRun ?? [];
  for (const test of tests) {
    const id = known.has(test) ? graph.id(`f:${test}`) : undefined;
    const path = id === undefined ? null : whyPath(reach, id);
    if (path !== null) {
      affected.push({ test, path: path.reverse().map((node) => graph.name(node)) });
      continue;
    }
    if (id === undefined) {
      forced.push({ test, reason: 'new test file' });
    } else if (matchGlobs([test], alwaysRun).length > 0) {
      forced.push({ test, reason: 'alwaysRun' });
    } else {
      const l1 = whyPath(escalated, id)?.reverse().map((node) => graph.name(node));
      if (l1 !== undefined) {
        const end = pathOf(l1.at(-1)!)!;
        const escalation = escalations.find(({ scope, testsOnly }) => (testsOnly === true ? rootTests.has(end) : within(end, scope!)))!;
        forced.push({ test, reason: `L1: ${escalation.cause}`, path: l1 });
      }
    }
  }
  const running = new Set([...affected.map((a) => a.test), ...forced.map((f) => f.test)]);
  return {
    tests,
    changed: [...changed].sort(compareStrings),
    uncertain,
    escalations,
    affected,
    forced,
    wouldSkip: tests.filter((test) => !running.has(test)),
    ignored: [...ignored].sort(compareStrings),
  };
}

/**
 * The repository path a node stands for: a file, directory, package location or the path or
 * directory of a hub; null for a glob. The lockfile node (DECISIONS 45) stands for the lockfile.
 */
function nodePath(key: string, lockfilePath: string | null): string | null {
  if (key.startsWith('f:') || key.startsWith('d:') || key.startsWith('u:') || isHub(key)) {
    return key.slice(2);
  }
  if (key === 'p:pnpm:#env') {
    return 'pnpm-lock.yaml';
  }
  if (isLockfileNode(key)) {
    return lockfilePath;
  }
  // An entry and a name node are one package to `inputs.ignore`, as its lookup location at the root is.
  if (key.startsWith('p:pnpm:') || key.startsWith('p:yarn:')) {
    return `node_modules/${nameOfId(key.slice('p:pnpm:'.length))}`;
  }
  return key.startsWith('p:npm:') ? key.slice('p:npm:'.length) : null;
}

/**
 * The hubs whose hash differs at H, and every file and config those hubs find at H.
 *
 * A hub's hash covers which of its candidates exist and the listings it read; what an existing
 * file or config holds is the business of the hub's edges. So with no listing changed anywhere,
 * nothing a hub's hash covers can have changed (a file that appears, vanishes or changes kind
 * changes its directory's listing; DECISIONS 12), and the hubs need not be recomputed. Any
 * difference that config contents cause shows through the changed config's own node.
 */
function changedHubs(map: TrommelMap, head: HeadState, resolver: Resolver, listingsChanged: boolean): { changed: string[]; found: Set<string> } {
  const changed: string[] = [];
  const found = new Set<string>();
  if (!listingsChanged) {
    return { changed, found };
  }
  for (const [key, hash] of Object.entries(map.nodes)) {
    if (!isHub(key)) {
      continue;
    }
    const hub = resolver.hub(key);
    if (hubHash(head.index, hub) !== hash) {
      changed.push(key);
      for (const path of [...hub.targets, ...hub.configs]) {
        found.add(path);
      }
    }
  }
  return { changed, found };
}

/** Whether `path` is the package directory `scope` or below it; '' holds everything. */
function within(path: string, scope: string): boolean {
  return scope === '' || path === scope || path.startsWith(`${scope}/`);
}

/** A plan that runs every test for one L3 cause. */
export function runAll(tests: readonly string[], cause: string): Selection {
  const sorted = [...new Set(tests)].sort(compareStrings);
  return {
    tests: sorted,
    changed: [],
    uncertain: [],
    escalations: [{ level: 'L3', cause }],
    affected: [],
    forced: sorted.map((test) => ({ test, reason: `L3: ${cause}` })),
    wouldSkip: [],
    ignored: [],
  };
}

/** Why the map cannot be compared with H at all, or null. */
function untrusted(map: TrommelMap, head: HeadState, lockfile: LockfileState): string | null {
  if (map.objectFormat !== head.objectFormat) {
    return `the map is for ${map.objectFormat} objects, the repository uses ${head.objectFormat}`;
  }
  if (map.undecodable > 0 || head.index.undecodable > 0) {
    return 'a path in the repository is not valid UTF-8';
  }
  if (map.config !== head.config) {
    return `${CONFIG_PATH} changed`;
  }
  if (lockfile.kind !== 'unparseable' && describe(map.lockfile) !== describe(lockfile)) {
    return `the lockfile changed from ${describe(map.lockfile)} to ${describe(lockfile)}`;
  }
  return null;
}

/** An unparseable lockfile is an L3 once it changes (§3.5): which packages changed is unknowable. */
function unparseableLockfileChange(before: MapLockfile, after: LockfileState, files: readonly FileChange[]): string | null {
  if (after.kind !== 'unparseable') {
    return null;
  }
  const changed = files.some((change) => after.paths.includes(change.path));
  if (before.kind === 'unparseable' && describe(before) === describe(after) && !changed) {
    return null;
  }
  return `${after.paths.join(', ')} changed and cannot be parsed (${after.reason})`;
}

function describe(lockfile: MapLockfile | LockfileState): string {
  if (lockfile.kind === 'unparseable') {
    return lockfile.paths.join(', ');
  }
  if (lockfile.kind === 'none') {
    return 'none';
  }
  return lockfile.kind === 'parsed' ? `${lockfile.lockfile.kind} ${lockfile.lockfile.path}` : `${lockfile.kind} ${lockfile.path}`;
}

/** g: and p: nodes whose hash at H differs from the map's; every p: key is recomputed, whatever the lockfile (§8.3). */
function recomputedChanges(map: TrommelMap, head: HeadState, lockfile: LockfileState, resolver: Resolver): string[] {
  const changed: string[] = [];
  let files: readonly string[] | null = null;
  for (const [key, hash] of Object.entries(map.nodes)) {
    let now: string | null | undefined;
    if (key === 'g:workspaces') {
      now = globHash(resolver.workspaces().names);
    } else if (key.startsWith('g:')) {
      const patterns = map.globs[key];
      files ??= head.vfs.files();
      now = patterns === undefined ? undefined : globHash(matchGlobs(files, patterns));
    } else if (key.startsWith('p:')) {
      now = lockfile.kind === 'parsed' ? (lockfile.lockfile.hash(key) ?? null) : null;
    } else {
      continue;
    }
    if (now !== hash) {
      changed.push(key);
    }
  }
  // A new install location can shadow another copy of the same package for some importers, so it
  // changes every copy of that name in the map.
  const added = new Set<string>();
  if (lockfile.kind === 'parsed' && lockfile.lockfile.kind === 'npm') {
    // Only installed locations count: the ⊥ node of a missing name is no install location, nor is the lockfile node.
    for (const [key, hash] of lockfile.lockfile.nodes) {
      if (hash !== null && key.startsWith('p:npm:') && !isLockfileNode(key) && !Object.hasOwn(map.nodes, key)) {
        added.add(packageName(key));
      }
    }
  }
  if (added.size > 0) {
    for (const key of Object.keys(map.nodes)) {
      if (key.startsWith('p:npm:') && !isLockfileNode(key) && added.has(packageName(key))) {
        changed.push(key);
      }
    }
  }
  return changed;
}

/** The name Node's lookup uses: the path after the last `node_modules/`. */
function packageName(location: string): string {
  return location.slice(location.lastIndexOf('node_modules/') + 'node_modules/'.length);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
