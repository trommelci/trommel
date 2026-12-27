// Rolldown reads the TypeScript configuration of a file it transforms in native code, and names only the last
// file of its search. So every file the search can read is logged as a read here (DECISIONS 66 item 17).
import type fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import type { FileEvent } from '@trommel/core';
import { parseJsonc } from '@trommel/core/jsonc';

import { unmarkedReadEvent } from './hooks.ts';

export interface TsconfigLookup {
  /** The directory a search starts in, or, when `named`, the configuration file itself. */
  readonly path: string;
  readonly named: boolean;
  /** The last time it was asked for. */
  readonly t: number;
}

export interface TsconfigReads {
  readonly events: readonly FileEvent[];
  /** False when a file names another that cannot be found or read, so a read may be missing. */
  readonly complete: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** `dir` and every directory above it, `dir` first. */
function upward(dir: string): string[] {
  const out = [dir];
  for (let at = dir, up = dirname(at); up !== at; at = up, up = dirname(at)) {
    out.push(up);
  }
  return out;
}

/**
 * The reads behind a run's lookups. A search takes the nearest `tsconfig.json` that includes the file, itself
 * or through its `references`, and else goes on above it. Which one that is depends on patterns the recorder
 * does not match, so every one up to the root counts, with all it extends and refers to. Above the root the
 * search goes on only while it has found none.
 */
export function tsconfigReads(lookups: readonly TsconfigLookup[], root: string, rawFs: typeof fs): TsconfigReads {
  const events = new Map<string, FileEvent>();
  const visited = new Map<string, number>();
  let complete = true;

  /** Log a read of `path`; true when it is a file. */
  const read = (path: string, t: number): boolean => {
    const earlier = events.get(path);
    const event = earlier !== undefined && earlier.t >= t ? earlier : unmarkedReadEvent(path, t, rawFs);
    if (event === null) {
      complete = false;
      return false;
    }
    events.set(path, event);
    return event.found === 'file';
  };

  const visitFirst = (candidates: readonly string[], t: number): boolean => {
    const found = candidates.find((path) => read(path, t));
    if (found !== undefined) {
      visit(found, t);
    }
    return found !== undefined;
  };

  /** A base in a package: its own file, else its `package.json`, whose `exports` name the file. */
  const visitPackageBase = (from: string, base: string, t: number): boolean => {
    const name = base.split('/', base.startsWith('@') ? 2 : 1).join('/');
    for (const dir of upward(from)) {
      const target = join(dir, 'node_modules', base);
      if (visitFirst([target, `${target}.json`, join(target, 'tsconfig.json')], t)) {
        return true;
      }
      const manifest = join(dir, 'node_modules', name, 'package.json');
      if (read(manifest, t)) {
        // An installed package is one node, so its version covers the file. A linked one is repository files.
        return events.get(manifest)?.real?.replaceAll('\\', '/').includes('/node_modules/') === true;
      }
    }
    return false;
  };

  const visit = (path: string, t: number): void => {
    if ((visited.get(path) ?? -Infinity) >= t) {
      return;
    }
    visited.set(path, t);
    let json: unknown;
    try {
      json = parseJsonc(rawFs.readFileSync(path, 'utf8'));
    } catch {
      complete = false;
      return;
    }
    if (!isRecord(json)) {
      return;
    }
    // What a symlinked file names may start from either place.
    const from = [...new Set([dirname(path), dirname(events.get(path)?.real ?? path)])];
    for (const base of [json['extends']].flat()) {
      if (base === undefined) {
        continue;
      }
      if (typeof base !== 'string') {
        complete = false;
      } else if (/^(?:\.|[/\\]|[a-zA-Z]:)/.test(base)) {
        // A base that is missing is logged as missing, so its arrival is seen.
        for (const dir of from) {
          const target = resolve(dir, base);
          visitFirst([target, `${target}.json`, join(target, 'tsconfig.json')], t);
        }
      } else if (from.map((dir) => visitPackageBase(dir, base, t)).includes(false)) {
        complete = false;
      }
    }
    for (const reference of Array.isArray(json['references']) ? (json['references'] as unknown[]) : []) {
      if (isRecord(reference) && typeof reference['path'] === 'string') {
        for (const dir of from) {
          const target = resolve(dir, reference['path']);
          visitFirst([target, join(target, 'tsconfig.json'), `${target}.json`], t);
        }
      } else {
        complete = false;
      }
    }
  };

  const top = resolve(root);
  for (const { path, named, t } of lookups) {
    if (named) {
      visitFirst([resolve(path)], t);
      continue;
    }
    const dirs = upward(resolve(path));
    const last = dirs.indexOf(top);
    let found = false;
    for (const [at, dir] of dirs.entries()) {
      if (found && at > last) {
        break;
      }
      found = visitFirst([join(dir, 'tsconfig.json')], t) || found;
    }
  }
  return { events: [...events.values()], complete };
}
