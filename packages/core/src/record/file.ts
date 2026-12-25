// Encoding, validation, and canonical digests for `trommel-records-1` files (DECISIONS 64 item 1).
import { createHash } from 'node:crypto';

import { canonicalJson } from '../canonical-json.ts';
import {
  CLOSURE_FRAME,
  RECORDS_FORMAT,
  type ClosurePair,
  type Flag,
  type FlagKind,
  type JsonValue,
  type RecordsFile,
  type ReportedAlias,
  type ReportedConfig,
  type Sources,
  type TestRecord,
  type Unrecorded,
  type UnrecordedReason,
} from './types.ts';

const FLAG_KINDS: ReadonlySet<string> = new Set<FlagKind>([
  'subprocess',
  'unmapped-script',
  'untracked-read',
  'modified-read',
  'resolution-mismatch',
  'unexplained-load',
  'preload-missing',
  'native-read',
]);

const UNRECORDED_REASONS: ReadonlySet<string> = new Set<UnrecordedReason>(['failed', 'skipped', 'browser', 'typecheck']);

/** The records file cannot be trusted; its message names the field that failed validation. */
export class RecordsError extends Error {
  override readonly name = 'RecordsError';
}

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** SHA-256 of canonical JSON of `["trommel-closure-1", closure]` (ADR-0005, DECISIONS 64). */
export function closureDigest(closure: readonly ClosurePair[]): string {
  return sha256(canonicalJson([CLOSURE_FRAME, closure]));
}

/** SHA-256 of canonical JSON of a record's hashed environment map. */
export function environmentDigest(environment: Readonly<Record<string, string | null>>): string {
  return sha256(canonicalJson(environment));
}

/** Canonical record order: test, project, environment digest, digest, then time (DECISIONS 64 item 10). */
export function compareRecords(a: TestRecord, b: TestRecord): number {
  return (
    compareStrings(a.test, b.test) ||
    compareStrings(a.project, b.project) ||
    compareStrings(environmentDigest(a.environment), environmentDigest(b.environment)) ||
    compareStrings(a.digest, b.digest) ||
    compareStrings(a.time, b.time)
  );
}

/** Total canonical order for records, breaking 5-field ties (e.g. differing flags at the same time) by canonical JSON. */
export function compareRecordsCanonical(a: TestRecord, b: TestRecord): number {
  return compareRecords(a, b) || compareStrings(canonicalJson(a), canonicalJson(b));
}

export function compareUnrecorded(a: Unrecorded, b: Unrecorded): number {
  return compareStrings(a.test, b.test) || compareStrings(a.project, b.project) || compareStrings(a.reason, b.reason);
}

/** Encode a records file as canonical JSON with sorted records and unrecorded entries, plus a trailing newline. */
export function encodeRecords(file: RecordsFile): string {
  const sorted: RecordsFile = {
    format: file.format,
    configs: file.configs,
    records: [...file.records].sort(compareRecordsCanonical),
    unrecorded: [...file.unrecorded].sort(compareUnrecorded),
  };
  return `${canonicalJson(sorted)}\n`;
}

function fail(message: string): never {
  throw new RecordsError(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function asObject(value: unknown, field: string): Record<string, unknown> {
  return isPlainObject(value) ? value : fail(`${field} must be an object`);
}

function asArray(value: unknown, field: string): unknown[] {
  return Array.isArray(value) ? value : fail(`${field} must be an array`);
}

function asString(value: unknown, field: string): string {
  return typeof value === 'string' ? value : fail(`${field} must be a string`);
}

function asNullableString(value: unknown, field: string): string | null {
  return value === null || typeof value === 'string' ? value : fail(`${field} must be a string or null`);
}

function asBoolean(value: unknown, field: string): boolean {
  return typeof value === 'boolean' ? value : fail(`${field} must be a boolean`);
}

function asNonNegativeInt(value: unknown, field: string): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : fail(`${field} must be a non-negative integer`);
}

function asStringArray(value: unknown, field: string): string[] {
  const items = asArray(value, field);
  return items.map((item, i) => asString(item, `${field}[${i}]`));
}

const SHA256_HEX = /^[0-9a-f]{64}$/;
const FILE_KEYS: ReadonlySet<string> = new Set(['format', 'configs', 'records', 'unrecorded']);
const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'configFile',
  'configImports',
  'setupFiles',
  'globalSetup',
  'environment',
  'runner',
  'alias',
  'conditions',
  'deps',
  'pool',
  'isolate',
  'include',
  'exclude',
  'testNamePattern',
  'plugins',
  'outside',
]);
const ALIAS_KEYS: ReadonlySet<string> = new Set(['find', 'replacement', 'customResolver']);
const ALIAS_FIND_KEYS: ReadonlySet<string> = new Set(['regexp', 'flags']);
const CUSTOM_RESOLVER_KEYS: ReadonlySet<string> = new Set(['function']);
const RECORD_KEYS: ReadonlySet<string> = new Set([
  'test',
  'project',
  'snapshot',
  'config',
  'engine',
  'recorder',
  'time',
  'environment',
  'closure',
  'digest',
  'discharged',
  'flags',
  'sources',
  'envRead',
]);
const SNAPSHOT_KEYS: ReadonlySet<string> = new Set(['commit', 'tree']);
const SOURCES_KEYS: ReadonlySet<string> = new Set(['static', 'declared', 'dynamic']);
const UNRECORDED_KEYS: ReadonlySet<string> = new Set(['test', 'project', 'reason']);

function assertSafeKey(key: string, field: string): void {
  if (key === '__proto__') {
    fail(`${field} must not contain "__proto__"`);
  }
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>, field: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      fail(`${field} has unknown field ${JSON.stringify(key)}`);
    }
  }
}

function assertSortedUnique<T>(prev: T, curr: T, compare: (a: T, b: T) => number, field: string, index: number): void {
  const cmp = compare(prev, curr);
  if (cmp === 0) {
    fail(`${field}[${index}] is a duplicate entry`);
  }
  if (cmp > 0) {
    fail(`${field} is not sorted at index ${index}`);
  }
}

function asJsonValue(value: unknown, field: string): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fail(`${field} must be finite`);
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => asJsonValue(item, `${field}[${i}]`));
  }
  if (isPlainObject(value)) {
    const out: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(value)) {
      assertSafeKey(k, field);
      out[k] = asJsonValue(v, `${field}.${k}`);
    }
    return out;
  }
  return fail(`${field} must be JSON`);
}

function parseAlias(value: unknown, field: string): ReportedAlias {
  const obj = asObject(value, field);
  assertAllowedKeys(obj, ALIAS_KEYS, field);
  let find: ReportedAlias['find'];
  if (typeof obj['find'] === 'string') {
    find = obj['find'];
  } else {
    const regex = asObject(obj['find'], `${field}.find`);
    assertAllowedKeys(regex, ALIAS_FIND_KEYS, `${field}.find`);
    find = { regexp: asString(regex['regexp'], `${field}.find.regexp`), flags: asString(regex['flags'], `${field}.find.flags`) };
  }
  const replacement = asString(obj['replacement'], `${field}.replacement`);
  if (obj['customResolver'] === undefined) {
    return { find, replacement };
  }
  const resolver = asObject(obj['customResolver'], `${field}.customResolver`);
  assertAllowedKeys(resolver, CUSTOM_RESOLVER_KEYS, `${field}.customResolver`);
  if (resolver['function'] !== true) {
    fail(`${field}.customResolver.function must be true`);
  }
  return { find, replacement, customResolver: { function: true } };
}

function parseConfig(value: unknown, field: string): ReportedConfig {
  const obj = asObject(value, field);
  assertAllowedKeys(obj, CONFIG_KEYS, field);
  if (obj['deps'] === undefined) {
    fail(`${field}.deps is required`);
  }
  return {
    configFile: asNullableString(obj['configFile'], `${field}.configFile`),
    configImports: asStringArray(obj['configImports'], `${field}.configImports`),
    setupFiles: asStringArray(obj['setupFiles'], `${field}.setupFiles`),
    globalSetup: asStringArray(obj['globalSetup'], `${field}.globalSetup`),
    environment: asString(obj['environment'], `${field}.environment`),
    runner: asNullableString(obj['runner'], `${field}.runner`),
    alias: asArray(obj['alias'], `${field}.alias`).map((item, i) => parseAlias(item, `${field}.alias[${i}]`)),
    conditions: asStringArray(obj['conditions'], `${field}.conditions`),
    deps: asJsonValue(obj['deps'], `${field}.deps`),
    pool: asString(obj['pool'], `${field}.pool`),
    isolate: asBoolean(obj['isolate'], `${field}.isolate`),
    include: asStringArray(obj['include'], `${field}.include`),
    exclude: asStringArray(obj['exclude'], `${field}.exclude`),
    testNamePattern: asNullableString(obj['testNamePattern'], `${field}.testNamePattern`),
    plugins: asStringArray(obj['plugins'], `${field}.plugins`),
    outside: asNonNegativeInt(obj['outside'], `${field}.outside`),
  };
}

function parseEnvironment(value: unknown, field: string): Record<string, string | null> {
  const obj = asObject(value, field);
  const out: Record<string, string | null> = {};
  for (const [key, item] of Object.entries(obj)) {
    assertSafeKey(key, field);
    const val = asNullableString(item, `${field}[${JSON.stringify(key)}]`);
    if (val !== null && !SHA256_HEX.test(val)) {
      fail(`${field}[${JSON.stringify(key)}] must be null or 64 lower-case hex characters`);
    }
    out[key] = val;
  }
  return out;
}

function comparePair(a: readonly [string, string], b: readonly [string, string]): number {
  return compareStrings(a[0], b[0]) || compareStrings(a[1], b[1]);
}

function parseSortedUniqueStrings(value: unknown, field: string): string[] {
  const items = asStringArray(value, field);
  for (let i = 1; i < items.length; i++) {
    assertSortedUnique(items[i - 1]!, items[i]!, compareStrings, field, i);
  }
  return items;
}

function parseClosure(value: unknown, field: string): ClosurePair[] {
  const items = asArray(value, field);
  const out: ClosurePair[] = [];
  for (let i = 0; i < items.length; i++) {
    const pair = asArray(items[i], `${field}[${i}]`);
    if (pair.length !== 2) {
      fail(`${field}[${i}] must be a [node, hash] pair`);
    }
    const node = asString(pair[0], `${field}[${i}][0]`);
    const hash = asNullableString(pair[1], `${field}[${i}][1]`);
    if (i > 0) {
      const prev = out[i - 1]![0];
      if (prev === node) {
        fail(`${field} has duplicate node ${JSON.stringify(node)}`);
      }
      if (compareStrings(prev, node) > 0) {
        fail(`${field} is not sorted at ${JSON.stringify(node)}`);
      }
    }
    out.push([node, hash]);
  }
  return out;
}

function parseDischarged(value: unknown, field: string): (readonly [string, string])[] {
  const items = asArray(value, field);
  const out: (readonly [string, string])[] = [];
  for (let i = 0; i < items.length; i++) {
    const pair = asArray(items[i], `${field}[${i}]`);
    if (pair.length !== 2) {
      fail(`${field}[${i}] must be a [node, cause] pair`);
    }
    const entry: readonly [string, string] = [asString(pair[0], `${field}[${i}][0]`), asString(pair[1], `${field}[${i}][1]`)];
    if (i > 0) {
      assertSortedUnique(out[i - 1]!, entry, comparePair, field, i);
    }
    out.push(entry);
  }
  return out;
}

function parseFlags(value: unknown, field: string): Flag[] {
  const items = asArray(value, field);
  const out: Flag[] = [];
  for (let i = 0; i < items.length; i++) {
    const pair = asArray(items[i], `${field}[${i}]`);
    if (pair.length !== 2) {
      fail(`${field}[${i}] must be a [kind, detail] pair`);
    }
    const kind = asString(pair[0], `${field}[${i}][0]`);
    if (!FLAG_KINDS.has(kind)) {
      fail(`${field}[${i}] has unknown flag kind ${JSON.stringify(kind)}`);
    }
    const detail = asString(pair[1], `${field}[${i}][1]`);
    const flag: Flag = [kind as FlagKind, detail];
    if (i > 0) {
      assertSortedUnique(out[i - 1]!, flag, comparePair, field, i);
    }
    out.push(flag);
  }
  return out;
}

function parseSources(value: unknown, field: string): Sources {
  const obj = asObject(value, field);
  assertAllowedKeys(obj, SOURCES_KEYS, field);
  return {
    static: asNonNegativeInt(obj['static'], `${field}.static`),
    declared: asNonNegativeInt(obj['declared'], `${field}.declared`),
    dynamic: asNonNegativeInt(obj['dynamic'], `${field}.dynamic`),
  };
}

function parseRecord(value: unknown, index: number): TestRecord {
  const prefix = `records[${index}]`;
  const obj = asObject(value, prefix);
  assertAllowedKeys(obj, RECORD_KEYS, prefix);
  const snap = asObject(obj['snapshot'], `${prefix}.snapshot`);
  assertAllowedKeys(snap, SNAPSHOT_KEYS, `${prefix}.snapshot`);
  const closure = parseClosure(obj['closure'], `${prefix}.closure`);
  const digest = asString(obj['digest'], `${prefix}.digest`);
  if (digest !== closureDigest(closure)) {
    fail(`${prefix}.digest does not match its closure`);
  }
  return {
    test: asString(obj['test'], `${prefix}.test`),
    project: asString(obj['project'], `${prefix}.project`),
    snapshot: {
      commit: asString(snap['commit'], `${prefix}.snapshot.commit`),
      tree: asString(snap['tree'], `${prefix}.snapshot.tree`),
    },
    config: asNullableString(obj['config'], `${prefix}.config`),
    engine: asString(obj['engine'], `${prefix}.engine`),
    recorder: asString(obj['recorder'], `${prefix}.recorder`),
    time: asString(obj['time'], `${prefix}.time`),
    environment: parseEnvironment(obj['environment'], `${prefix}.environment`),
    closure,
    digest,
    discharged: parseDischarged(obj['discharged'], `${prefix}.discharged`),
    flags: parseFlags(obj['flags'], `${prefix}.flags`),
    sources: parseSources(obj['sources'], `${prefix}.sources`),
    envRead: parseSortedUniqueStrings(obj['envRead'], `${prefix}.envRead`),
  };
}

function parseUnrecorded(value: unknown, index: number): Unrecorded {
  const prefix = `unrecorded[${index}]`;
  const obj = asObject(value, prefix);
  assertAllowedKeys(obj, UNRECORDED_KEYS, prefix);
  const reason = asString(obj['reason'], `${prefix}.reason`);
  if (!UNRECORDED_REASONS.has(reason)) {
    fail(`${prefix}.reason is unknown: ${JSON.stringify(reason)}`);
  }
  return {
    test: asString(obj['test'], `${prefix}.test`),
    project: asString(obj['project'], `${prefix}.project`),
    reason: reason as UnrecordedReason,
  };
}

/** Parse and validate a `trommel-records-1` JSON document, throwing `RecordsError` on any violation. */
export function parseRecords(text: string): RecordsFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    fail(`invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const doc = asObject(raw, 'records file');
  const format = asString(doc['format'], 'format');
  if (format !== RECORDS_FORMAT) {
    fail(`format must be ${RECORDS_FORMAT}, got ${JSON.stringify(format)}`);
  }
  assertAllowedKeys(doc, FILE_KEYS, 'records file');
  const rawConfigs = asObject(doc['configs'], 'configs');
  const configs: Record<string, ReportedConfig> = {};
  for (const [key, cfg] of Object.entries(rawConfigs)) {
    assertSafeKey(key, 'configs');
    if (!/^[0-9a-f]{64}$/.test(key)) {
      fail(`configs key ${JSON.stringify(key)} is not a SHA-256 digest`);
    }
    configs[key] = parseConfig(cfg, `configs[${JSON.stringify(key)}]`);
  }
  const rawRecords = asArray(doc['records'], 'records');
  const records: TestRecord[] = [];
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = parseRecord(rawRecords[i], i);
    if (i > 0) {
      assertSortedUnique(records[i - 1]!, rec, compareRecordsCanonical, 'records', i);
    }
    const stored = rec.environment['runner-config'];
    if (typeof stored === 'string' && !Object.hasOwn(configs, stored)) {
      fail(`records[${i}].environment.runner-config names no stored config`);
    }
    const inClosure = new Set(rec.closure.map(([node]) => node));
    for (const [node] of rec.discharged) {
      if (!inClosure.has(node)) {
        fail(`records[${i}].discharged names a node outside the closure: ${JSON.stringify(node)}`);
      }
    }
    records.push(rec);
  }
  const rawUnrecorded = asArray(doc['unrecorded'], 'unrecorded');
  const unrecorded: Unrecorded[] = [];
  for (let i = 0; i < rawUnrecorded.length; i++) {
    const entry = parseUnrecorded(rawUnrecorded[i], i);
    if (i > 0) {
      assertSortedUnique(unrecorded[i - 1]!, entry, compareUnrecorded, 'unrecorded', i);
    }
    unrecorded.push(entry);
  }
  const result: RecordsFile = { format, configs, records, unrecorded };
  if (encodeRecords(result) !== text) {
    fail('records file is not canonical');
  }
  return result;
}
