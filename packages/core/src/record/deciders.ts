// What chose a file that a package loaded, or did not find, by a name or a path (DECISIONS 67). No event names
// it: Node reads each package.json, and tries each candidate, inside the runtime.
import { posix } from 'node:path';

import { isOutsideRepository, type Vfs } from '../resolve/resolver.ts';
import { compareStrings } from './file.ts';

/** The extensions Node loads, and none: `main: "./cli"` may name a file called `cli`. */
const LOADED = new Set(['.js', '.cjs', '.mjs', '.ts', '.cts', '.mts', '.json', '.node', '.wasm', '']);
const ENTRY_FIELDS = ['main', 'module', 'browser', 'jsnext:main', 'jsnext'];

/** Whether Node can load the file: as a module, JSON, an addon or WebAssembly. */
export function isLoadable(path: string): boolean {
  return LOADED.has(posix.extname(path));
}

/**
 * The nodes that can decide that a name leads to `path`: for each folder from the file's own up to the root, its
 * listing, where Node tries one candidate after another, and its package.json. The nearest package.json is not
 * enough, since one in a `dist/cjs` folder says nothing about the entry.
 */
export function loadDeciders(path: string): readonly string[] {
  const nodes = ['d:', 'f:package.json'];
  for (let slash = path.lastIndexOf('/'); slash > 0; slash = path.lastIndexOf('/', slash - 1)) {
    const folder = path.slice(0, slash);
    nodes.push(`d:${folder}`, `f:${folder}/package.json`);
  }
  return nodes.sort(compareStrings);
}

function parsePackage(text: string | null): object | null {
  try {
    const pkg: unknown = JSON.parse(text ?? '');
    return typeof pkg === 'object' ? pkg : null;
  } catch {
    return null;
  }
}

/**
 * The folders of the repository's packages, by the name in each one's package.json, and by the one it is linked
 * under where the lockfile says another: `"other": "file:packages/member"`.
 */
export function packagesByName(
  vfs: Vfs,
  links: ReadonlyMap<string, readonly string[]> = new Map(),
): ReadonlyMap<string, readonly string[]> {
  const packages = new Map<string, string[]>();
  for (const path of vfs.files()) {
    const pkg = posix.basename(path) === 'package.json' ? parsePackage(vfs.read(path)) : null;
    const name: unknown = pkg === null ? undefined : Reflect.get(pkg, 'name');
    if (typeof name === 'string') {
      packages.set(name, [...(packages.get(name) ?? []), posix.dirname(path)]);
    }
  }
  for (const [name, paths] of links) {
    // A link to the repository's root is written as an empty path.
    const folders = paths.filter((path) => !isOutsideRepository(path)).map((path) => path || '.');
    packages.set(name, [...new Set([...(packages.get(name) ?? []), ...folders])]);
  }
  return packages;
}

/**
 * What would change a load that found nothing: `try { require('member/plugin') } catch {}`. For a path of the
 * repository, what would be at it or beside it. For a name, every folder and package.json of each package of the
 * repository that has it, since its `exports` may name any file; a package that is not there is the lockfile's.
 */
export function missDeciders(
  specifier: string,
  path: string | null,
  vfs: Vfs,
  packages: ReadonlyMap<string, readonly string[]> = packagesByName(vfs),
): readonly string[] {
  if (path !== null) {
    return loadDeciders(`${path}/package.json`);
  }
  const folders = packages.get(specifier.split('/', specifier.startsWith('@') ? 2 : 1).join('/')) ?? [];
  return [...new Set(folders.flatMap((folder) => packageDeciders(folder, vfs)))].sort(compareStrings);
}

/** Every folder and package.json of a package, whose `exports` and `imports` may name any file of it. */
function packageDeciders(folder: string, vfs: Vfs): readonly string[] {
  const prefix = folder === '.' ? '' : `${folder}/`;
  const nodes = new Set(loadDeciders(`${prefix}package.json`));
  for (const file of vfs.files()) {
    if (!file.startsWith(prefix)) {
      continue;
    }
    if (posix.basename(file) === 'package.json') {
      nodes.add(`f:${file}`);
    }
    for (let slash = file.lastIndexOf('/'); slash > prefix.length; slash = file.lastIndexOf('/', slash - 1)) {
      nodes.add(`d:${file.slice(0, slash)}`);
    }
  }
  return [...nodes];
}

/** What would change a `#name` that a file asked for and nothing answers: the `imports` of its own package. */
export function ownPackageDeciders(path: string, vfs: Vfs): readonly string[] {
  let folder = posix.dirname(path);
  while (folder !== '.' && vfs.kind(posix.join(folder, 'package.json')) !== 'file') {
    folder = posix.dirname(folder);
  }
  return packageDeciders(folder, vfs);
}

/**
 * What would fill the `main` of a package.json, where that names no file as it is written. Node then tries it with
 * an extension and as a folder, and falls back to `index.js` beside the package.json.
 */
export function missingEntry(path: string, vfs: Vfs): readonly string[] {
  const pkg = parsePackage(vfs.read(path));
  const main: unknown = pkg === null ? undefined : Reflect.get(pkg, 'main');
  if (typeof main !== 'string') {
    return [];
  }
  const entry = posix.join(posix.dirname(path), main.replaceAll('\\', '/'));
  return isOutsideRepository(entry) || vfs.kind(entry) === 'file' ? [] : loadDeciders(posix.join(entry, 'package.json'));
}

function leaves(folder: string, entry: unknown): boolean {
  return typeof entry === 'string' && isOutsideRepository(posix.relative(folder, posix.join(folder, entry.replaceAll('\\', '/'))));
}

function entryLeaves(folder: string, text: string | null): boolean {
  const pkg = parsePackage(text);
  return ENTRY_FIELDS.some((field) => {
    const entry: unknown = pkg === null ? undefined : Reflect.get(pkg, field);
    return typeof entry === 'object' && entry !== null
      ? Object.values(entry).some((target) => leaves(folder, target))
      : leaves(folder, entry);
  });
}

/** Whether a symlink can lead to code of the repository. */
function leadsToCode(vfs: Vfs, link: string): boolean {
  const target = vfs.read(link);
  if (target === null || target.startsWith('/')) {
    return false;
  }
  const path = posix.join(posix.dirname(link), target);
  if (isOutsideRepository(path)) {
    return false;
  }
  // A target that is neither a file nor a folder may lie behind another link.
  return vfs.kind(path) === 'file' ? posix.extname(path) !== '' && isLoadable(path) : true;
}

/**
 * What can lead a name to a file whose own folders do not decide it: each package.json with an entry outside its
 * folder, and each symlink to code, with its deciders. Every package.json counts, whatever the lockfile links:
 * `member/server` may be a folder that only points at `../src`, and pnpm links members that its lockfile names
 * nowhere.
 */
export function outsideEntries(vfs: Vfs): readonly string[] {
  const nodes = new Set<string>();
  for (const path of vfs.files()) {
    if (vfs.kind(path) === 'symlink') {
      if (leadsToCode(vfs, path)) {
        for (const node of [`f:${path}`, ...loadDeciders(path)]) {
          nodes.add(node);
        }
      }
    } else if (posix.basename(path) === 'package.json' && entryLeaves(posix.dirname(path), vfs.read(path))) {
      nodes.add(`f:${path}`);
    }
  }
  return [...nodes].sort(compareStrings);
}
