// Deterministic shard merge for `trommel-records-1` files (design §6.2, DECISIONS 64 item 10).
import { canonicalJson } from '../canonical-json.ts';
import { compareRecordsCanonical, compareStrings, compareUnrecorded, environmentDigest, RecordsError } from './file.ts';
import { RECORDS_FORMAT, type RecordsFile, type ReportedConfig, type TestRecord, type Unrecorded } from './types.ts';

function recordGroupKey(record: TestRecord): string {
  return canonicalJson([
    record.project,
    record.test,
    record.engine,
    record.recorder,
    record.config,
    record.digest,
    environmentDigest(record.environment),
    record.flags,
  ]);
}

function pickEarlier(a: TestRecord, b: TestRecord): TestRecord {
  const cmp = compareStrings(a.time, b.time) || compareStrings(canonicalJson(a), canonicalJson(b));
  return cmp <= 0 ? a : b;
}

/**
 * Merge records files from shards into one canonical `trommel-records-1` file, independently of
 * shard order or duplication (DECISIONS 64 item 10).
 */
export function mergeRecords(files: readonly RecordsFile[]): RecordsFile {
  const configEntries = new Map<string, { readonly config: ReportedConfig; readonly json: string }>();
  const groups = new Map<string, TestRecord>();
  const unrecordedMap = new Map<string, Unrecorded>();

  for (const file of files) {
    if (file.format !== RECORDS_FORMAT) {
      throw new RecordsError(`cannot merge records format ${JSON.stringify(file.format)}, expected ${RECORDS_FORMAT}`);
    }
    for (const [key, cfg] of Object.entries(file.configs)) {
      const json = canonicalJson(cfg);
      const prev = configEntries.get(key);
      if (prev === undefined) {
        configEntries.set(key, { config: cfg, json });
      } else if (prev.json !== json) {
        throw new RecordsError(`config ${JSON.stringify(key)} has conflicting definitions`);
      }
    }
    for (const record of file.records) {
      const key = recordGroupKey(record);
      const prev = groups.get(key);
      groups.set(key, prev === undefined ? record : pickEarlier(prev, record));
    }
    for (const entry of file.unrecorded) {
      const key = canonicalJson([entry.test, entry.project, entry.reason]);
      if (!unrecordedMap.has(key)) {
        unrecordedMap.set(key, entry);
      }
    }
  }

  const configs: Record<string, ReportedConfig> = {};
  for (const key of [...configEntries.keys()].sort(compareStrings)) {
    configs[key] = configEntries.get(key)!.config;
  }
  const records = [...groups.values()].sort(compareRecordsCanonical);
  const unrecorded = [...unrecordedMap.values()].sort(compareUnrecorded);

  return { format: RECORDS_FORMAT, configs, records, unrecorded };
}
