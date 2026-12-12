// Map observed paths, Vite ids, and script URLs to static graph nodes (DECISIONS 64 item 6).
import type { TreeIndex } from '../git/diff.ts';
import type { LockfileState } from '../graph/static.ts';
import { projectOf, type NestedProject } from '../lockfile/nested.ts';
import { isAbsolutePathForRoot, toRepoPath } from './path.ts';

export interface MappingContext {
  readonly root: string;
  readonly index: TreeIndex;
  readonly lockfile: LockfileState;
  readonly nested: readonly NestedProject[];
  readonly bookkeeping: readonly string[];
}

export type Mapped =
  | { readonly kind: 'nodes'; readonly nodes: readonly string[] }
  | { readonly kind: 'none'; readonly why: 'node' | 'outside' | 'bookkeeping' }
  | { readonly kind: 'unmapped'; readonly detail: string };

const FS_PREFIX = '/@fs/';
const ID_PREFIX = '/@id/';
const NODE_MODULES_SEG = '/node_modules/';
const ROOT_NODE_MODULES = 'node_modules/';
const DRIVE_OR_FILE = /^[a-zA-Z]:[/\\]|^file:/i;

function stripQuery(location: string): string {
  const q = location.indexOf('?');
  return q < 0 ? location : location.slice(0, q);
}

function stripVitePrefix(location: string): string {
  if (location.startsWith(FS_PREFIX)) {
    const rest = location.slice(FS_PREFIX.length);
    return DRIVE_OR_FILE.test(rest) ? rest : `/${rest}`;
  }
  if (location.startsWith(ID_PREFIX)) {
    return location.slice(ID_PREFIX.length);
  }
  return location;
}

function hasNodeModulesSegment(repoPath: string): boolean {
  return repoPath.startsWith(ROOT_NODE_MODULES) || repoPath.includes(NODE_MODULES_SEG);
}

function hasSnapshotEntry(index: TreeIndex, repoPath: string): boolean {
  return index.entry(repoPath) !== undefined || index.children(repoPath).size > 0;
}

function isBookkeeping(repoPath: string, ctx: MappingContext): boolean {
  for (const prefix of ctx.bookkeeping) {
    const rel = toRepoPath(ctx.root, prefix);
    if (rel === null || rel === '' || hasSnapshotEntry(ctx.index, rel)) {
      continue;
    }
    if (repoPath === rel || repoPath.startsWith(`${rel}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolve a repository-relative path under `node_modules` to its owning `p:` node, or `null`
 * if below a nested project, dot-prefixed, or not present in `lockfile` (DECISIONS 64 item 6).
 */
export function packageNode(
  repoPath: string,
  lockfile: LockfileState,
  nested: readonly NestedProject[],
): string | null {
  if (lockfile.kind !== 'parsed' || projectOf(repoPath, nested) !== null) {
    return null;
  }
  const slashIdx = repoPath.lastIndexOf(NODE_MODULES_SEG);
  let afterModules: number;
  if (slashIdx >= 0) {
    afterModules = slashIdx + NODE_MODULES_SEG.length;
  } else if (repoPath.startsWith(ROOT_NODE_MODULES)) {
    afterModules = ROOT_NODE_MODULES.length;
  } else {
    return null;
  }
  const parts = repoPath.slice(afterModules).split('/');
  const first = parts[0];
  if (first === undefined || first === '' || first.startsWith('.')) {
    return null;
  }
  let name: string;
  if (first.startsWith('@')) {
    const second = parts[1];
    if (second === undefined || second === '' || second.startsWith('.')) {
      return null;
    }
    name = `${first}/${second}`;
  } else {
    name = first;
  }
  const lock = lockfile.lockfile;
  const key =
    lock.kind === 'npm'
      ? `p:npm:${repoPath.slice(0, afterModules + name.length)}`
      : `${lock.kind === 'pnpm' ? 'p:pnpm:' : 'p:yarn:'}${name}@*`;
  // Check against null as well as undefined: ModelLockfile.hash returns null for unknown names.
  return typeof lock.hash(key) === 'string' ? key : null;
}

/** Map an observed script URL, Vite id, or filesystem path to static nodes or an unmapped/ignored verdict. */
export function mapLocation(location: string, use: 'run' | 'read', ctx: MappingContext): Mapped {
  if (location.startsWith('node:') || location.startsWith('internal/')) {
    return { kind: 'none', why: 'node' };
  }
  if (
    location.startsWith('data:') ||
    location.startsWith('\0') ||
    location.startsWith('virtual:') ||
    location.startsWith('/@id/__x00__')
  ) {
    return { kind: 'unmapped', detail: stripQuery(location) };
  }
  const noQuery = stripQuery(location);
  const candidate = stripVitePrefix(noQuery);
  const repoPath = toRepoPath(ctx.root, candidate);
  if (repoPath === null) {
    return isAbsolutePathForRoot(ctx.root, candidate)
      ? { kind: 'none', why: 'outside' }
      : { kind: 'unmapped', detail: noQuery };
  }
  if (isBookkeeping(repoPath, ctx)) {
    return use === 'read' ? { kind: 'none', why: 'bookkeeping' } : { kind: 'unmapped', detail: repoPath };
  }
  if (hasNodeModulesSegment(repoPath)) {
    const pkg = packageNode(repoPath, ctx.lockfile, ctx.nested);
    return pkg === null ? { kind: 'unmapped', detail: repoPath } : { kind: 'nodes', nodes: [pkg] };
  }
  return { kind: 'nodes', nodes: [`f:${repoPath}`] };
}
