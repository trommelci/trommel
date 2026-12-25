import { describe, expect, it } from 'vitest';

import { envHash, normalizeConfigValue, parseJsonc } from '../../src/index.ts';
import { buildRecords } from '../../src/record/build.ts';
import { encodeRecords } from '../../src/record/file.ts';
import { recordContext } from '../../src/record/context.ts';
import { fakeRepo } from '../graph/fake-repo.ts';
import { makeBuildContext, REPO_FILES, runEvidence, TESTS } from './run.ts';

describe('recordContext', () => {
  it('builds the same records as the fake run’s context', () => {
    const repo = fakeRepo(REPO_FILES);
    const ctx = recordContext({
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: TESTS,
      root: '/repo',
      snapshot: { commit: 'c'.repeat(40), tree: 't'.repeat(40) },
      configHash: null,
      bookkeeping: [],
      worktreeOid: (path) => repo.index.entry(path)?.oid ?? null,
      ignored: () => false,
    });
    const got = encodeRecords(buildRecords(runEvidence(), ctx).file);
    const want = encodeRecords(buildRecords(runEvidence(), makeBuildContext()).file);
    expect(got).toBe(want);
  });

  it('the subpath exports are the index’s functions', async () => {
    expect((await import('@trommel/core/environment')).envHash).toBe(envHash);
    expect((await import('@trommel/core/record-config')).normalizeConfigValue).toBe(normalizeConfigValue);
    expect((await import('@trommel/core/jsonc')).parseJsonc).toBe(parseJsonc);
  });
});
