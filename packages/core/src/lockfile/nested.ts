// Nested project lockfiles (HANDOFF §8 item 8, DECISIONS 47). Only the root lockfile is read. A
// directory other than the root that holds a lockfile and is no workspace member is a project of its
// own: an install there fills its own node_modules, which Node finds before the root's, so the root
// lockfile does not say what a bare import below it loads. A member's own lockfile is not one: the
// root install ignores it and installs the member from the root lockfile.
import { LOCKFILE_PATHS } from './npm.ts';

/** A directory that holds a lockfile and is neither the root nor a workspace member. */
export interface NestedProject {
  readonly dir: string;
  /** Its lockfiles, sorted: any name the root's detection knows, parsed or not. */
  readonly lockfiles: readonly string[];
}

/** The nested projects of a tree, by directory. `members` are the workspace member directories. */
export function nestedProjects(files: readonly string[], members: Iterable<string>): NestedProject[] {
  const memberDirs = new Set(members);
  const byDir = new Map<string, string[]>();
  for (const path of files) {
    const slash = path.lastIndexOf('/');
    if (slash < 0 || !LOCKFILE_PATHS.includes(path.slice(slash + 1))) {
      continue;
    }
    const dir = path.slice(0, slash);
    if (memberDirs.has(dir)) {
      continue;
    }
    const lockfiles = byDir.get(dir) ?? [];
    lockfiles.push(path);
    byDir.set(dir, lockfiles);
  }
  return [...byDir]
    .map(([dir, lockfiles]) => ({ dir, lockfiles: lockfiles.sort(compareStrings) }))
    .sort((a, b) => compareStrings(a.dir, b.dir));
}

/** The deepest nested project whose directory holds `path`, or null. */
export function projectOf(path: string, projects: readonly NestedProject[]): NestedProject | null {
  let found: NestedProject | null = null;
  for (const project of projects) {
    if (path.startsWith(`${project.dir}/`) && (found === null || project.dir.length > found.dir.length)) {
      found = project;
    }
  }
  return found;
}

/**
 * Whether a specifier can load from node_modules: a bare name, or a `#` import, whose targets may be
 * packages. Not a relative or absolute path or a URL; the caller leaves out Node's builtins.
 */
export function loadsFromNodeModules(specifier: string): boolean {
  return !(specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('/') || /^[a-z][\w+.-]*:/i.test(specifier));
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
