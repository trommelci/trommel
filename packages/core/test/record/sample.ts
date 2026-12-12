import { envHash } from '../../src/environment.ts';
import { ENGINE } from '../../src/graph/static.ts';
import { closureDigest } from '../../src/record/file.ts';
import { RECORDER, type ClosurePair, type TestRecord } from '../../src/record/types.ts';

const DEFAULT_CLOSURE: readonly ClosurePair[] = [
  ['f:src/a.ts', 'a'.repeat(40)],
  ['f:test/a.test.ts', 'b'.repeat(40)],
];

export function sampleRecord(overrides: Partial<TestRecord> = {}): TestRecord {
  const closure = overrides.closure ?? DEFAULT_CLOSURE;
  return {
    test: 'test/a.test.ts',
    project: '',
    snapshot: { commit: '0'.repeat(40), tree: '1'.repeat(40) },
    config: null,
    engine: ENGINE,
    recorder: RECORDER,
    time: '2026-12-12T00:00:00Z',
    environment: { runtime: envHash('node 22.18.0'), platform: envHash('linux-x64') },
    closure,
    digest: overrides.digest ?? closureDigest(closure),
    discharged: [],
    flags: [],
    sources: { static: closure.length, declared: 0, dynamic: 0 },
    envRead: [],
    ...overrides,
    // Keep the computed digest unless overrides explicitly supplied one.
    ...(overrides.digest === undefined ? { digest: closureDigest(closure) } : {}),
  };
}
