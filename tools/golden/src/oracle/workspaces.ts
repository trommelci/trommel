// The workspace members, found by the check's own code (spec §7.2, independence): the root
// package.json's `workspaces` and pnpm-workspace.yaml's `packages` list, each read here, and
// matched with the check's own glob matcher. It shares nothing with Trommel's resolver.

import { posix } from 'node:path';
import type { Vfs } from '@trommel/core';
import { GlobError, globMatcher } from './glob.ts';

/** Two members share a name, so which one a bare import loads is not knowable (npm and yarn refuse it). */
export class WorkspaceError extends Error {
  override readonly name = 'WorkspaceError';
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// The directories package managers skip below a member pattern, at any depth, dot directories
// included: node_modules always, and bower_components for pnpm (find-packages, pnpm 9.15).
const IGNORED: readonly string[] = ['node_modules'];
const PNPM_IGNORED: readonly string[] = [...IGNORED, 'bower_components'];

const objectOf = (text: string | null): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(text ?? '');
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

/** Whether a package.json declares `name` with the `workspace:` protocol, which links the workspace of that name. */
const declaresWorkspace = (text: string | null, name: string): boolean => {
  const json = objectOf(text);
  return (
    json !== null &&
    DEPENDENCY_FIELDS.some((field) => {
      const declared = json[field];
      const range = typeof declared === 'object' && declared !== null && !Array.isArray(declared) ? (declared as Record<string, unknown>)[name] : undefined;
      return typeof range === 'string' && range.startsWith('workspace:');
    })
  );
};

/** `workspaces`, as an array or as `{ packages: [...] }`. */
const packageJsonPatterns = (text: string | null): string[] => {
  const field = objectOf(text)?.['workspaces'];
  return Array.isArray(field) ? strings(field) : strings(typeof field === 'object' && field !== null ? (field as Record<string, unknown>)['packages'] : null);
};

/** One list item: `'glob'`, `"glob"` or `glob`, with any comment after it dropped. */
const scalar = (text: string): string | null => {
  const single = /^'((?:[^']|'')*)'/.exec(text);
  if (single !== null) return single[1]!.replaceAll("''", "'");
  const double = /^"((?:[^"\\]|\\.)*)"/.exec(text);
  if (double !== null) return double[1]!.replace(/\\(.)/g, '$1');
  const plain = text.replace(/\s+#.*$/, '').trim();
  return plain === '' ? null : plain;
};

/** A flow list, `[a, 'b', "c"]`, read from its `[` at text[0] to its `]`, over any number of lines
 * and without comments: its items and how much of `text` it took. Null if it never closes. */
const flowList = (text: string): { readonly items: string[]; readonly length: number } | null => {
  const items: string[] = [];
  let item = '';
  let quote: string | null = null;
  for (let i = 1; i < text.length; i++) {
    const c = text[i]!;
    if (quote !== null) {
      item += c;
      if (quote === '"' && c === '\\') {
        item += text[i + 1] ?? '';
        i++;
      } else if (c === quote) {
        // A `''` inside single quotes closes and reopens them, which reads the same.
        quote = null;
      }
    } else if (c === "'" || c === '"') {
      quote = c;
      item += c;
    } else if (c === '#' && /\s/.test(text[i - 1]!)) {
      const end = text.indexOf('\n', i);
      if (end < 0) return null;
      i = end;
    } else if (c === ',' || c === ']') {
      const value = scalar(item.trim());
      if (value !== null) items.push(value);
      item = '';
      if (c === ']') return { items, length: i + 1 };
    } else {
      item += c;
    }
  }
  return null;
};

/** The items of pnpm-workspace.yaml's top-level `packages:` list: a block list up to the next
 * top-level key, or a flow list, on the key's line or below it. */
const pnpmPatterns = (text: string | null): string[] => {
  const lines = (text ?? '').split(/\r?\n/);
  const patterns: string[] = [];
  let inPackages = false;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    if (/^\s*(#|$)/.test(line)) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    let flowStart: string | null = null;
    if (item !== null) {
      const pattern = inPackages ? scalar(item[1]!) : null;
      if (pattern !== null) patterns.push(pattern);
    } else if (/^\s/.test(line)) {
      if (inPackages && line.trimStart().startsWith('[')) flowStart = line.trimStart();
    } else {
      const value = /^packages\s*:\s*(.*)$/.exec(line)?.[1] ?? null;
      inPackages = value !== null && /^(#.*)?$/.test(value);
      if (value?.startsWith('[') === true) flowStart = value;
    }
    if (flowStart !== null) {
      inPackages = false;
      const rest = [flowStart, ...lines.slice(n + 1)].join('\n');
      const flow = flowList(rest);
      if (flow === null) return patterns;
      patterns.push(...flow.items);
      n += rest.slice(0, flow.length).split('\n').length - 1;
    }
  }
  return patterns;
};

// `./packages/*` and `packages/*/` name what `packages/*` does, and `.` is the root.
const normalize = (pattern: string): string => posix.normalize(pattern).replace(/(.)\/+$/, '$1');

/** The directories (`.` for the root) that one package manager's list admits. */
const admitted = (dirs: readonly string[], patterns: readonly string[], ignored: readonly string[]): string[] => {
  const include: ((path: string) => boolean)[] = [];
  const exclude: ((path: string) => boolean)[] = [];
  for (const pattern of patterns) {
    // fast-glob and tinyglobby read a leading `!(` as an extglob, not as a negation.
    if (pattern.startsWith('!(')) throw new GlobError(pattern, 'an extglob');
    const negated = pattern.startsWith('!');
    const body = negated ? pattern.slice(1) : pattern;
    if (body !== '') (negated ? exclude : include).push(globMatcher(normalize(body)));
  }
  return dirs.filter(
    (dir) => !dir.split('/').some((part) => ignored.includes(part)) && include.some((matches) => matches(dir)) && !exclude.some((matches) => matches(dir)),
  );
};

/** From package name to member directory, sorted by name. A member is a directory with a
 * package.json that has a name, admitted by the package.json list or by the pnpm list: matched by
 * one of its patterns, and by none of its `!` patterns or default ignores. pnpm also takes the
 * root, and so does a workspace that depends on the root's name with the `workspace:` protocol.
 * Two members with one name throw a WorkspaceError that names each directory. */
export function workspaceMembers(tree: Vfs): Map<string, string> {
  const candidates = tree
    .files()
    .filter((file) => posix.basename(file) === 'package.json' && tree.kind(file) === 'file')
    .map((file) => posix.dirname(file));
  const dirs = [
    ...new Set([
      ...admitted(candidates, packageJsonPatterns(tree.read('package.json')), IGNORED),
      ...admitted(candidates, pnpmPatterns(tree.read('pnpm-workspace.yaml')), PNPM_IGNORED),
      // pnpm always takes the workspace root as a project.
      ...(tree.kind('pnpm-workspace.yaml') === 'file' ? ['.'] : []),
    ]),
  ].map((dir) => (dir === '.' ? '' : dir));
  // Yarn Berry's root is a workspace too, and an install links it for a workspace that names it with
  // `workspace:` (pnpm's root is a member already). Without that, nothing links the root's name: a copy
  // installed under it is what loads, as prettier's "prettier": "3.10.1" is, so the root stays out.
  // Only the root's and the members' package.json files count. The root, once a member, is linked for
  // the whole repository, as every member is. That is deliberate: it is a superset of what any install
  // links. So the oracle cannot see a workspace or root name that an installed copy shadows in some
  // package scope (the foundation review's M6, probe 6). Such a name shows only in `shadowedWorkspaces`.
  // The map has the copy's edge all the same: since DECISIONS 46 every bare import of a workspace or
  // root name also gets the edge of the lockfile's lookup.
  const rootName = objectOf(tree.read('package.json'))?.['name'];
  if (
    typeof rootName === 'string' &&
    rootName !== '' &&
    !dirs.includes('') &&
    ['', ...dirs].some((dir) => declaresWorkspace(tree.read(dir === '' ? 'package.json' : `${dir}/package.json`), rootName))
  ) {
    dirs.push('');
  }
  dirs.sort(compare);
  const byName = new Map<string, string[]>();
  for (const dir of dirs) {
    const name = objectOf(tree.read(dir === '' ? 'package.json' : `${dir}/package.json`))?.['name'];
    if (typeof name === 'string' && name !== '') byName.set(name, [...(byName.get(name) ?? []), dir]);
  }
  const shared = [...byName].filter(([, found]) => found.length > 1).sort(([a], [b]) => compare(a, b));
  if (shared.length > 0) {
    throw new WorkspaceError(`workspace members share a name: ${shared.map(([name, found]) => `${JSON.stringify(name)} in ${found.join(', ')}`).join('; ')}`);
  }
  return new Map([...byName].map(([name, found]): [string, string] => [name, found[0]!]).sort(([a], [b]) => compare(a, b)));
}
