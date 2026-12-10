// The one interface every parsed lockfile offers (spec 2026-11-15-pnpm-yarn-lockfiles §8.1), so
// that the builder, the planner and `trommel diff` never ask which format they have. A lockfile is
// a set of `p:` nodes with hashes and edges, plus the lookup a bare import goes through (§6.4).

export type LockfileKind = 'npm' | 'pnpm' | 'yarn-berry' | 'yarn-classic';

/**
 * The key of a lockfile's one node that every entry, and for npm every install location, depends on
 * (golden-graphs spec §8.2, DECISIONS 45): `p:npm:#lockfile`, `p:pnpm:#lockfile` or `p:yarn:#lockfile`.
 * It has an edge to every name node, or for npm to every install location, and its hash covers those
 * edges, so a package that loads a name it does not declare still reaches every copy of that name.
 * No npm location lacks `node_modules/`, and the pnpm and yarn readers refuse an id `#lockfile`.
 */
export function lockfileNodeKey(kind: LockfileKind): string {
  return `${kind === 'npm' ? 'p:npm:' : kind === 'pnpm' ? 'p:pnpm:' : 'p:yarn:'}#lockfile`;
}

/** Whether `key` is any lockfile's lockfile node. */
export function isLockfileNode(key: string): boolean {
  return key === 'p:npm:#lockfile' || key === 'p:pnpm:#lockfile' || key === 'p:yarn:#lockfile';
}

/** Whether `key` is a pnpm or yarn name node, `p:pnpm:<name>@*` or `p:yarn:<name>@*`: no entry id contains `@*`. */
export function isNameNode(key: string): boolean {
  return (key.startsWith('p:pnpm:') || key.startsWith('p:yarn:')) && key.endsWith('@*') && key.length > 'p:pnpm:@*'.length;
}

export interface Lockfile {
  readonly kind: LockfileKind;
  readonly path: string;
  /**
   * The nodes this lockfile always defines: key → hash, null for ⊥. Since DECISIONS 45 that includes
   * the lockfile node and, for pnpm and yarn, every name node it has an edge to.
   */
  readonly nodes: ReadonlyMap<string, string | null>;
  /**
   * The hash of any key of this lockfile, name nodes included on demand; undefined if it is none of
   * its keys. A pnpm or yarn lockfile also answers for a root lookup `p:npm:node_modules/<name>` that
   * is not a node: with the name's name node once the lockfile knows the name (spec §6.4, case 3).
   */
  hash(key: string): string | null | undefined;
  /** The keys a key has edges to, sorted and unique; [] for a key it does not know. */
  dependencies(key: string): readonly string[];
  /** Spec §6.4: a lookup key, a name-node key, or null. `dir` is POSIX, '' for the root. */
  locate(name: string, dir: string): string | null;
  /**
   * By the name each is installed under: the directories and tarballs this lockfile links or copies
   * (`link:`, `portal:` and `file:` dependencies, workspace links included), POSIX and relative to
   * the repository root, `../`-prefixed outside it. The resolver follows them (M6, probe 5).
   */
  links?(): ReadonlyMap<string, readonly string[]>;
}

/**
 * The keys that appeared, changed hash or disappeared between two lockfiles, each list sorted. It
 * compares `nodes` only, a ⊥ node being a hash like any other; the caller checks the kinds agree.
 */
export function diffLockfiles(before: Lockfile, after: Lockfile): { added: string[]; changed: string[]; removed: string[] } {
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [key, hash] of after.nodes) {
    if (!before.nodes.has(key)) {
      added.push(key);
    } else if (before.nodes.get(key) !== hash) {
      changed.push(key);
    }
  }
  for (const key of before.nodes.keys()) {
    if (!after.nodes.has(key)) {
      removed.push(key);
    }
  }
  return { added: added.sort(compareStrings), changed: changed.sort(compareStrings), removed: removed.sort(compareStrings) };
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
