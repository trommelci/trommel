// The accepted list (spec §7.3): findings a person has read and classed. A missed runtime import, a
// wrong target or a missing config edge cannot be accepted, so the classes are few and each fits
// only the check it makes sense for. `open` marks an unsafe finding that awaits a designed fix.

import { isBuiltin } from 'node:module';
import type { CheckName, Disagreement } from './check.ts';

export type AcceptClass = 'not-runtime' | 'builtin' | 'oracle-error' | 'open';

export interface Accepted {
  check: CheckName;
  file: string;
  specifier: string | null;
  mode?: string;
  class: AcceptClass;
  reason: string;
}

const CHECKS: readonly string[] = ['imports', 'resolution', 'configs', 'packages', 'tests'];
const CLASSES: readonly string[] = ['not-runtime', 'builtin', 'oracle-error', 'open'];
const FIELDS: readonly string[] = ['check', 'file', 'specifier', 'mode', 'class', 'reason'];

export function parseAccepted(text: string): Accepted[] {
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) {
    throw new Error('the accepted list must be a JSON array');
  }
  return data.map((raw: unknown, i): Accepted => {
    const where = `accepted[${i}]`;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error(`${where} must be an object`);
    }
    const item = raw as Record<string, unknown>;
    for (const key of Object.keys(item)) {
      if (!FIELDS.includes(key)) {
        throw new Error(`${where} has an unknown field ${key}`);
      }
    }
    const { check, file, specifier, mode, reason } = item;
    if (typeof check !== 'string' || !CHECKS.includes(check)) {
      throw new Error(`${where} has an unknown check`);
    }
    if (typeof item['class'] !== 'string' || !CLASSES.includes(item['class'])) {
      throw new Error(`${where} has an unknown class`);
    }
    const cls = item['class'] as AcceptClass;
    if (typeof file !== 'string' || file === '') {
      throw new Error(`${where} needs a file`);
    }
    if (specifier !== undefined && specifier !== null && typeof specifier !== 'string') {
      throw new Error(`${where} has a specifier that is not a string or null`);
    }
    if (mode !== undefined && typeof mode !== 'string') {
      throw new Error(`${where} has a mode that is not a string`);
    }
    if (typeof reason !== 'string' || reason.trim() === '') {
      throw new Error(`${where} needs a non-empty reason`);
    }
    if (cls === 'builtin' && check !== 'imports') {
      throw new Error(`${where}: builtin fits only the imports check`);
    }
    if (cls === 'not-runtime' && check !== 'resolution') {
      throw new Error(`${where}: not-runtime fits only the resolution check`);
    }
    return { check: check as CheckName, file, specifier: specifier ?? null, ...(mode === undefined ? {} : { mode }), class: cls, reason };
  });
}

const matches = (entry: Accepted, found: Disagreement): boolean =>
  entry.check === found.check &&
  entry.file === found.file &&
  entry.specifier === found.specifier &&
  (entry.mode === undefined && found.mode === undefined ? true : entry.mode === found.mode);

/** A builtin entry for a specifier that is no builtin accepts nothing. */
const usable = (entry: Accepted): boolean => entry.class !== 'builtin' || (entry.specifier !== null && isBuiltin(entry.specifier));

export function applyAccepted(
  found: readonly Disagreement[],
  accepted: readonly Accepted[],
): { unaccepted: Disagreement[]; accepted: number; open: Accepted[]; stale: Accepted[] } {
  const used = new Set<Accepted>();
  const unaccepted: Disagreement[] = [];
  let count = 0;
  for (const item of found) {
    const hits = accepted.filter((entry) => usable(entry) && matches(entry, item));
    for (const hit of hits) {
      used.add(hit);
    }
    const closing = hits.find((hit) => hit.class !== 'open');
    if (closing !== undefined) {
      count += 1;
    } else if (hits.length === 0) {
      unaccepted.push(item);
    }
  }
  return {
    unaccepted,
    accepted: count,
    open: accepted.filter((entry) => entry.class === 'open' && used.has(entry)),
    stale: accepted.filter((entry) => !used.has(entry)),
  };
}
