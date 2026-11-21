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
  /** The landed file, or a glob finding's sorted patterns joined by ` | `; compared when either side has one. */
  expected?: string;
  /** The line of an imports finding with no specifier, which nothing else tells apart. */
  line?: number;
  class: AcceptClass;
  reason: string;
}

// Records keyed by the union, so a new member is a type error until it is listed here.
const CHECKS: Record<CheckName, true> = { imports: true, resolution: true, configs: true, packages: true, tests: true };
const CLASSES: Record<AcceptClass, true> = { 'not-runtime': true, builtin: true, 'oracle-error': true, open: true };
const FIELDS: Record<keyof Accepted, true> = { check: true, file: true, specifier: true, mode: true, expected: true, line: true, class: true, reason: true };
const isKey = (table: object, key: string): boolean => Object.hasOwn(table, key);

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
      if (!isKey(FIELDS, key)) {
        throw new Error(`${where} has an unknown field ${key}`);
      }
    }
    const { check, file, specifier, mode, expected, line, reason } = item;
    if (typeof check !== 'string' || !isKey(CHECKS, check)) {
      throw new Error(`${where} has an unknown check`);
    }
    if (typeof item['class'] !== 'string' || !isKey(CLASSES, item['class'])) {
      throw new Error(`${where} has an unknown class`);
    }
    const cls = item['class'] as AcceptClass;
    if (typeof file !== 'string' || file === '') {
      throw new Error(`${where} needs a file`);
    }
    if (specifier !== null && typeof specifier !== 'string') {
      throw new Error(`${where} needs a specifier, a string or null`);
    }
    if (mode !== undefined && typeof mode !== 'string') {
      throw new Error(`${where} has a mode that is not a string`);
    }
    if (expected !== undefined && typeof expected !== 'string') {
      throw new Error(`${where} has an expected that is not a string`);
    }
    if (line !== undefined && (typeof line !== 'number' || !Number.isInteger(line) || line < 1)) {
      throw new Error(`${where} has a line that is not a positive integer`);
    }
    if ((check === 'imports' && specifier === null) !== (line !== undefined)) {
      throw new Error(`${where}: only an imports entry without a specifier has a line, and it needs one`);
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
    return { check: check as CheckName, file, specifier, ...(mode === undefined ? {} : { mode }), ...(expected === undefined ? {} : { expected }), ...(line === undefined ? {} : { line }), class: cls, reason };
  });
}

const matches = (entry: Accepted, found: Disagreement): boolean =>
  entry.check === found.check &&
  entry.file === found.file &&
  entry.specifier === found.specifier &&
  entry.mode === found.mode &&
  entry.expected === found.expected &&
  (found.check !== 'imports' || found.specifier !== null || entry.line === found.line);

/** A builtin entry for a specifier that is no builtin accepts nothing. */
const usable = (entry: Accepted): boolean => entry.class !== 'builtin' || (entry.specifier !== null && isBuiltin(entry.specifier));

export interface Applied {
  readonly unaccepted: Disagreement[];
  /** Findings matched by an entry that is not `open`. */
  readonly accepted: number;
  /** Findings matched only by `open` entries: awaiting a designed fix, never failures. */
  readonly open: number;
  readonly stale: Accepted[];
  /** How many findings each entry matched, in the order of `accepted`. */
  readonly absorbed: number[];
}

export function applyAccepted(found: readonly Disagreement[], accepted: readonly Accepted[]): Applied {
  const absorbed = accepted.map(() => 0);
  const unaccepted: Disagreement[] = [];
  let closed = 0;
  let open = 0;
  for (const item of found) {
    const hits: number[] = [];
    accepted.forEach((entry, i) => {
      if (usable(entry) && matches(entry, item)) {
        hits.push(i);
        absorbed[i] = absorbed[i]! + 1;
      }
    });
    if (hits.length === 0) {
      unaccepted.push(item);
    } else if (hits.some((i) => accepted[i]!.class !== 'open')) {
      closed += 1;
    } else {
      open += 1;
    }
  }
  return { unaccepted, accepted: closed, open, stale: accepted.filter((_, i) => absorbed[i] === 0), absorbed };
}
