// The oracle's TypeScript host: TypeScript's module resolution and tsconfig parsing over a snapshot
// of a repository, never the disk. The snapshot sits at a fixed virtual root, so every OS resolves
// the same way. Each workspace member also appears at node_modules/<name>, linked to its directory
// as an install would link it; nothing else is installed (spec §7.2 item 2).

import { posix } from 'node:path';
import ts from 'typescript';
import type { EntryKind, Vfs } from '@trommel/core';

export const ROOT = '/golden';

const MODULES = 'node_modules';

/** The repository path of an absolute virtual path, or null outside ROOT. */
export const insideRoot = (abs: string): string | null => (abs === ROOT ? '' : abs.startsWith(`${ROOT}/`) ? abs.slice(ROOT.length + 1) : null);

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export class TreeHost implements ts.ModuleResolutionHost, ts.ParseConfigHost {
  readonly useCaseSensitiveFileNames = true;
  private readonly tree: Vfs;
  private readonly members: ReadonlyMap<string, string>;
  /** `node_modules` and `node_modules/@scope`: the directories that hold the links. */
  private readonly linkParents: ReadonlySet<string>;

  constructor(tree: Vfs, members: ReadonlyMap<string, string>) {
    this.tree = tree;
    this.members = members;
    const parents = new Set<string>();
    for (const name of members.keys()) {
      parents.add(MODULES);
      if (name.startsWith('@') && name.includes('/')) parents.add(`${MODULES}/${name.slice(0, name.indexOf('/'))}`);
    }
    this.linkParents = parents;
  }

  getCurrentDirectory(): string {
    return ROOT;
  }

  fileExists(path: string): boolean {
    return this.kindOf(path) === 'file';
  }

  directoryExists(path: string): boolean {
    return this.kindOf(path) === 'dir';
  }

  readFile(path: string): string | undefined {
    const repo = this.inTree(path);
    return repo !== null && this.tree.kind(repo) === 'file' ? (this.tree.read(repo) ?? undefined) : undefined;
  }

  getDirectories(path: string): string[] {
    const dir = this.inTree(path);
    if (dir === null) return [];
    const prefix = dir === '' ? '' : `${dir}/`;
    const names = new Set<string>();
    // A link is a directory, so its entry ends in `/` like any parent of a file.
    for (const entry of [...this.tree.files(), ...[...this.members.keys()].map((name) => `${MODULES}/${name}/`)]) {
      const slash = entry.indexOf('/', prefix.length);
      if (entry.startsWith(prefix) && slash > prefix.length) names.add(entry.slice(prefix.length, slash));
    }
    return [...names].sort(compare);
  }

  /** Follows a workspace link into its member; any other path is its own real path. */
  realpath(path: string): string {
    const repo = insideRoot(path);
    if (repo?.startsWith(`${MODULES}/`) !== true) return path;
    const parts = repo.split('/');
    const size = parts[1]!.startsWith('@') ? 3 : 2;
    const dir = this.members.get(parts.slice(1, size).join('/'));
    if (dir === undefined) return path;
    const real = [dir, ...parts.slice(size)].filter((part) => part !== '').join('/');
    return real === '' ? ROOT : `${ROOT}/${real}`;
  }

  /** File lists are not needed: the oracle picks its own files. */
  readDirectory(): string[] {
    return [];
  }

  /** The repository file TypeScript's path stands for, through the links. Null outside ROOT, and
   * for anything still under node_modules, which no install has filled. */
  toRepoPath(abs: string): string | null {
    const repo = this.inTree(abs);
    return repo === null || repo.split('/').includes(MODULES) ? null : repo;
  }

  private inTree(path: string): string | null {
    return insideRoot(this.realpath(path));
  }

  private kindOf(path: string): EntryKind | null {
    const repo = this.inTree(path);
    if (repo === null) return null;
    return this.linkParents.has(repo) ? 'dir' : this.tree.kind(repo);
  }
}

/** The nearest `name` in the directory of `file` or above it, as a repository path. */
export function nearestFile(tree: Vfs, file: string, name: string): string | null {
  for (let dir = posix.dirname(file); ; dir = posix.dirname(dir)) {
    const candidate = dir === '.' ? name : `${dir}/${name}`;
    if (tree.kind(candidate) === 'file') return candidate;
    if (dir === '.') return null;
  }
}

export function nearestTsconfig(tree: Vfs, file: string): string | null {
  return nearestFile(tree, file, 'tsconfig.json');
}

/** TypeScript's own reading of a tsconfig.json: its options, and the config with every file of its
 * `extends` chain that TypeScript read, as repository paths. An `extends` that does not resolve,
 * such as an uninstalled `@tsconfig/node20`, is skipped, and the options that did resolve stay. */
export function parseTsconfig(host: TreeHost, path: string): { options: ts.CompilerOptions; files: string[] } {
  const abs = `${ROOT}/${path}`;
  const source = ts.readJsonConfigFile(abs, (name) => host.readFile(name));
  const { options } = ts.parseJsonSourceFileConfigFileContent(source, host, posix.dirname(abs), undefined, abs);
  const files = [path];
  // TypeScript lists a missing relative `extends` too, as a file it could not read.
  for (const extended of source.extendedSourceFiles ?? []) {
    const file = host.fileExists(extended) ? host.toRepoPath(extended) : null;
    if (file !== null && !files.includes(file)) files.push(file);
  }
  return { options, files };
}
