// The workspace members, found by the check's own code (spec §7.2, independence): the root
// package.json's `workspaces` and pnpm-workspace.yaml's `packages` list, each read here, and
// matched with Node's glob matcher. It shares nothing with Trommel's resolver.

import { posix } from 'node:path';
import type { Vfs } from '@trommel/core';

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const objectOf = (text: string | null): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(text ?? '');
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** `workspaces`, as an array or as `{ packages: [...] }`. */
const packageJsonPatterns = (text: string | null): string[] => {
  const field = objectOf(text)?.['workspaces'];
  return Array.isArray(field) ? strings(field) : strings(typeof field === 'object' && field !== null ? (field as Record<string, unknown>)['packages'] : null);
};

/** One block-list item: `'glob'`, `"glob"` or `glob`, with any comment after it dropped. */
const scalar = (text: string): string | null => {
  const single = /^'((?:[^']|'')*)'/.exec(text);
  if (single !== null) return single[1]!.replaceAll("''", "'");
  const double = /^"((?:[^"\\]|\\.)*)"/.exec(text);
  if (double !== null) return double[1]!.replace(/\\(.)/g, '$1');
  const plain = text.replace(/\s+#.*$/, '').trim();
  return plain === '' ? null : plain;
};

/** The items of pnpm-workspace.yaml's top-level `packages:` block list, up to the next top-level key. */
const pnpmPatterns = (text: string | null): string[] => {
  const patterns: string[] = [];
  let inPackages = false;
  for (const line of (text ?? '').split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item !== null) {
      const pattern = inPackages ? scalar(item[1]!) : null;
      if (pattern !== null) patterns.push(pattern);
    } else if (!/^\s/.test(line)) {
      inPackages = /^packages\s*:\s*(#.*)?$/.test(line);
    }
  }
  return patterns;
};

// `./packages/*` and `packages/*/` name what `packages/*` does, and `.` is the root.
const normalize = (pattern: string): string => posix.normalize(pattern).replace(/(.)\/+$/, '$1');

/** From package name to member directory, sorted by name. A member is a directory with a
 * package.json that has a name, matched by a pattern and by no `!` pattern. Of two members with one
 * name, the first directory in sorted order is kept. */
export function workspaceMembers(tree: Vfs): Map<string, string> {
  const include: string[] = [];
  const exclude: string[] = [];
  for (const pattern of [...packageJsonPatterns(tree.read('package.json')), ...pnpmPatterns(tree.read('pnpm-workspace.yaml'))]) {
    const negated = pattern.startsWith('!');
    const body = negated ? pattern.slice(1) : pattern;
    if (body !== '') (negated ? exclude : include).push(normalize(body));
  }
  const matches = (dir: string): boolean =>
    include.some((pattern) => posix.matchesGlob(dir, pattern)) && !exclude.some((pattern) => posix.matchesGlob(dir, pattern));
  const dirs = tree
    .files()
    .filter((file) => posix.basename(file) === 'package.json' && tree.kind(file) === 'file')
    .map((file) => posix.dirname(file))
    .filter(matches)
    .map((dir) => (dir === '.' ? '' : dir))
    .sort(compare);
  const members = new Map<string, string>();
  for (const dir of dirs) {
    const name = objectOf(tree.read(dir === '' ? 'package.json' : `${dir}/package.json`))?.['name'];
    if (typeof name === 'string' && name !== '' && !members.has(name)) members.set(name, dir);
  }
  return new Map([...members].sort(([a], [b]) => compare(a, b)));
}
