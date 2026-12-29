// Map observed paths, Vite ids, and script URLs to static graph nodes (DECISIONS 64 item 6).
import { isBuiltin } from 'node:module';
import { posix } from 'node:path';

import type { TreeIndex } from '../git/diff.ts';
import type { LockfileState } from '../graph/static.ts';
import { projectOf, type NestedProject } from '../lockfile/nested.ts';
import { isOutsideRepository } from '../resolve/resolver.ts';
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
  | { readonly kind: 'none'; readonly why: 'node' | 'runner' | 'outside' | 'bookkeeping' }
  | { readonly kind: 'unmapped'; readonly detail: string };

const STAND_IN = '__vite-browser-external:';
const IMPORT_HELPER = /^\0vite[/\\]dynamic-import-helper\.js$/;

/** Whether an id is the helper that Vite imports into a file with a computed import: always the same code. */
export function isImportHelper(id: string): boolean {
  return IMPORT_HELPER.test(id);
}

/** The Node module that a resolution's target, or a script, stands in for in a browser-like environment, or null. */
export function standInFor(id: string): string | null {
  const name = id.startsWith(STAND_IN) ? id.slice(STAND_IN.length) : '';
  return isBuiltin(name) ? name : null;
}

const FS_PREFIX = '/@fs/';
const ID_PREFIX = '/@id/';
const NODE_MODULES_SEG = '/node_modules/';
const ROOT_NODE_MODULES = 'node_modules/';
const ABSOLUTE_OR_FILE = /^\/|^[a-zA-Z]:[/\\]|^file:/i;

const DEVICE_PREFIX = /^(?:\\\\[?.]\\|\/\/[?.]\/)/;

/** Cut a script id's query; a leading `\\?\`, `\\.\`, `//?/` or `//./` is a Windows device prefix, not a query. */
function stripQuery(location: string): string {
  const prefix = DEVICE_PREFIX.exec(location)?.[0] ?? '';
  const rest = location.slice(prefix.length);
  const q = rest.indexOf('?');
  return prefix + (q < 0 ? rest : rest.slice(0, q));
}

function stripVitePrefix(location: string): string {
  if (location.startsWith(FS_PREFIX)) {
    const rest = location.slice(FS_PREFIX.length);
    return ABSOLUTE_OR_FILE.test(rest) ? rest : `/${rest}`;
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

const TARBALL = /\.(?:tgz|tar\.gz|tar)$/;

interface ParsedModulePath {
  readonly key: string;
  readonly name: string;
  readonly rest: string;
}

function parseModulePath(
  repoPath: string,
  lockfile: LockfileState,
  nested: readonly NestedProject[],
): ParsedModulePath | null {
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
  const restStart = afterModules + name.length;
  const lock = lockfile.lockfile;
  const key =
    lock.kind === 'npm'
      ? `p:npm:${repoPath.slice(0, restStart)}`
      : `${lock.kind === 'pnpm' ? 'p:pnpm:' : 'p:yarn:'}${name}@*`;
  const rest = repoPath.length > restStart && repoPath[restStart] === '/' ? repoPath.slice(restStart + 1) : '';
  // Check against null as well as undefined: ModelLockfile.hash returns null for unknown names.
  return typeof lock.hash(key) === 'string' ? { key, name, rest } : null;
}

function followWorkspaceLink(rawDir: string, rest: string): string | null {
  if (rawDir === '' || rest === '' || isOutsideRepository(rawDir) || TARBALL.test(rawDir)) {
    return null;
  }
  const normalized = posix.normalize(rawDir.replaceAll('\\', '/'));
  const dir = normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  if (isOutsideRepository(dir)) {
    return null;
  }
  return dir === '.' ? `f:${rest}` : `f:${dir}/${rest}`;
}

function mapNodeModules(repoPath: string, use: 'run' | 'read', ctx: MappingContext): Mapped {
  const parsed = parseModulePath(repoPath, ctx.lockfile, ctx.nested);
  if (parsed === null) {
    return { kind: 'unmapped', detail: repoPath };
  }
  if (use === 'run' && ctx.lockfile.kind === 'parsed') {
    const lock = ctx.lockfile.lockfile;
    const hash = lock.hash(parsed.key);
    if (lock.kind === 'npm') {
      if (typeof hash === 'string' && hash.startsWith('link:')) {
        const target = followWorkspaceLink(hash.slice('link:'.length), parsed.rest);
        return target === null ? { kind: 'unmapped', detail: repoPath } : { kind: 'nodes', nodes: [target] };
      }
    } else {
      const linked = lock.links?.().get(parsed.name);
      if (linked !== undefined) {
        if (linked.length !== 1) {
          return { kind: 'unmapped', detail: repoPath };
        }
        // Here a link to the repository's root is written as an empty path.
        const target = followWorkspaceLink(linked[0]! || '.', parsed.rest);
        // Name-keyed links (pnpm and yarn) also keep the name node so a registry copy of the same name is covered (DECISIONS 64 item 6).
        return target === null ? { kind: 'unmapped', detail: repoPath } : { kind: 'nodes', nodes: [target, parsed.key] };
      }
    }
  }
  return { kind: 'nodes', nodes: [parsed.key] };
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
  return parseModulePath(repoPath, lockfile, nested)?.key ?? null;
}

/** Map an observed script URL, Vite id, or filesystem path to static nodes or an unmapped/ignored verdict. */
export function mapLocation(location: string, use: 'run' | 'read', ctx: MappingContext): Mapped {
  if (location.startsWith('node:') || location.startsWith('internal/')) {
    return { kind: 'none', why: 'node' };
  }
  // Vite's own code, which its version decides. Vitest 5 runs a stand-in under the Node module's name.
  if (use === 'run' && (isImportHelper(location) || standInFor(location) !== null || isBuiltin(location))) {
    return { kind: 'none', why: 'runner' };
  }
  if (
    location.startsWith('data:') ||
    location.startsWith('\0') ||
    location.startsWith('virtual:') ||
    location.startsWith('/@id/__x00__')
  ) {
    return { kind: 'unmapped', detail: stripQuery(location) };
  }
  // Only a script id has a query or Vite's prefix; a file event's path is taken as it is (DECISIONS 64 item 6).
  const noQuery = use === 'run' ? stripQuery(location) : location;
  const candidate = use === 'run' ? stripVitePrefix(noQuery) : location;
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
    return mapNodeModules(repoPath, use, ctx);
  }
  return { kind: 'nodes', nodes: [`f:${repoPath}`] };
}
