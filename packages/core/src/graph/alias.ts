// Runner aliases that trommel.config.json declares (DECISIONS 49): Vite's `resolve.alias` and Jest's
// `moduleNameMapper`, which Trommel cannot read from a runner's config before M2. Every alias that
// matches a record gives one more record, which the builder resolves on top of the record's own
// resolution: a static target the alias overrides stays an edge, so a wrong one costs precision only.
import type { ImportRecord } from '../lex/ts.ts';
import { dirname } from '../resolve/resolver.ts';

export interface RunnerAlias {
  /**
   * Without `regex`, the whole specifier or a prefix of it that a `/` follows, as Vite's string
   * `find`; with `regex`, a regular expression, as Vite's RegExp `find` and Jest's mapper keys.
   */
  readonly find: string;
  /** `./path` from the repository root, or a bare specifier; `$1` and the like refer to `regex` groups. */
  readonly replacement: string;
  readonly regex?: boolean;
}

/** One more record to resolve, or why the record is uncertain. */
export type Aliased = ImportRecord | { readonly cause: string };

/** A glob pattern that Vite places without an alias: relative, root-relative, `**` or a `#` import. */
const PLACED_GLOB = /^(?:\.\.?\/|\/|\*\*|#)/;

/** The records that the aliases make of `record`, an import in the repository file `from`. */
export function aliasRecords(record: ImportRecord, from: string, aliases: readonly RunnerAlias[]): Aliased[] {
  if (record.kind === 'url') {
    return []; // `new URL(…, import.meta.url)` names a file; no runner aliases it
  }
  if (record.kind === 'glob') {
    return aliasGlob(record, from, aliases);
  }
  const specifier = record.specifier;
  if (specifier === null) {
    return [];
  }
  const out: Aliased[] = [];
  for (const alias of aliases) {
    const rewritten = rewrite(alias, specifier);
    if (rewritten === null) {
      continue;
    }
    const target = toSpecifier(rewritten, dirname(from));
    out.push(target === null ? { cause: `${specifier}, through the alias ${alias.find}, names no path in the repository` } : { ...record, specifier: target });
  }
  return out;
}

/**
 * A glob pattern that is neither relative nor root-relative needs an alias (Vite rejects it
 * otherwise), so without a matching one the importer is uncertain. A matching alias rewrites the
 * pattern; an exclusion that more than one alias matches is dropped, which only adds matches.
 */
function aliasGlob(record: ImportRecord, from: string, aliases: readonly RunnerAlias[]): Aliased[] {
  const patterns = record.patterns;
  if (patterns === undefined || patterns === null) {
    return [];
  }
  const out: string[] = [];
  let aliased = false;
  for (const pattern of patterns) {
    const negated = pattern.startsWith('!');
    const body = negated ? pattern.slice(1) : pattern;
    if (PLACED_GLOB.test(body)) {
      out.push(pattern);
      continue;
    }
    aliased = true;
    const rewrites = aliases.map((alias) => rewrite(alias, body)).filter((r): r is string => r !== null);
    if (rewrites.length === 0) {
      if (negated) {
        continue;
      }
      return [{ cause: `the glob pattern ${body} needs an alias that trommel.config.json does not declare` }];
    }
    if (record.base !== undefined) {
      return [{ cause: `the glob pattern ${body} is aliased and has a base, which Trommel does not combine` }];
    }
    if (negated && rewrites.length > 1) {
      continue;
    }
    for (const rewritten of rewrites) {
      const target = rewritten.startsWith('./') ? toSpecifier(rewritten, dirname(from)) : null;
      if (target === null) {
        return [{ cause: `the glob pattern ${body}, through an alias, names no path in the repository` }];
      }
      out.push(negated ? `!${target}` : target);
    }
  }
  return aliased ? [{ ...record, patterns: out }] : [];
}

/** What the alias makes of a specifier, or null when it does not match. */
function rewrite(alias: RunnerAlias, specifier: string): string | null {
  if (alias.regex === true) {
    const pattern = new RegExp(alias.find);
    return pattern.test(specifier) ? specifier.replace(pattern, alias.replacement) : null;
  }
  const { find } = alias;
  if (specifier !== find && !specifier.startsWith(find.endsWith('/') ? find : `${find}/`)) {
    return null;
  }
  return alias.replacement + specifier.slice(find.length);
}

/**
 * A rewritten specifier as the importer would write it: `./path` from the repository root becomes a
 * path relative to `dir`; a bare specifier stays. Null for a path that leaves the repository or an
 * absolute one, which only a regex group can make.
 */
function toSpecifier(rewritten: string, dir: string): string | null {
  if (rewritten.startsWith('/') || rewritten.startsWith('../')) {
    return null;
  }
  if (!rewritten.startsWith('./')) {
    return rewritten;
  }
  const parts: string[] = [];
  for (const part of rewritten.slice(2).split('/')) {
    if (part === '..') {
      if (parts.length === 0) {
        return null;
      }
      parts.pop();
    } else if (part !== '.') {
      parts.push(part);
    }
  }
  const from = dir === '' ? [] : dir.split('/');
  let common = 0;
  while (common < from.length && common < parts.length - 1 && from[common] === parts[common]) {
    common++;
  }
  const up = from.length - common;
  const rest = parts.slice(common).join('/');
  return up === 0 ? `./${rest}` : `${'../'.repeat(up)}${rest}`;
}
