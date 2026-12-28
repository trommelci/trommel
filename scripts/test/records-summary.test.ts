import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cleanEnv } from '../../packages/vitest/test/helpers/clean-env.ts';
import { fixtureRepo } from '../../packages/vitest/test/helpers/fixture-repo.ts';
import { vitestBin } from '../../packages/vitest/test/helpers/vitest-bin.ts';

const ROOT = join(import.meta.dirname, '..', '..');
// As every project has: without a lockfile nothing owns node_modules, and each look into it flags the record.
const PROJECT = {
  '.gitignore': 'node_modules\n.trommel\n',
  'package.json': '{"name":"basic","private":true,"type":"module"}\n',
  'package-lock.json': '{"name":"basic","lockfileVersion":3,"packages":{"":{"name":"basic"}}}\n',
};
const good = '{"version":1,"env":{"track":["GOOD"]}}\n';
const other = '{"version":1}\n';
const [GOOD, OTHER] = ['.trommel/good.json', '.trommel/other.json'];
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('bench/records-summary.ts', () => {
  let repo: string;

  function node(...args: readonly string[]) {
    return spawnSync(process.execPath, args, { cwd: repo, env: cleanEnv(), encoding: 'utf8' });
  }
  const summarize = (...options: readonly string[]) =>
    node(join(ROOT, 'bench/records-summary.ts'), ...options, '.trommel/records.json', '.trommel/records.report.json');

  beforeAll(() => {
    repo = fixtureRepo('basic', { extra: PROJECT, installed: true });
    // Beside the records, which no listing of the repository holds.
    mkdirSync(join(repo, '.trommel'));
    writeFileSync(join(repo, GOOD), good);
    writeFileSync(join(repo, OTHER), other);
    const run = ['node', vitestBin(), 'run', '--config', 'fixture.config.ts'];
    const recorded = node(join(ROOT, 'packages/cli/src/main.ts'), 'record', '--config', GOOD, '--', ...run);
    expect(recorded.status, recorded.stderr).toBe(0);
  }, 120_000);

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('summarizes with the config the records were made with', { timeout: 60_000 }, () => {
    const { status, stdout, stderr } = summarize('--config', GOOD);
    expect(status, stderr).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ records: 2, unflagged: 2, flagDetails: {} });
  });

  it('refuses another config, and names both', { timeout: 60_000 }, () => {
    const wrong = summarize('--config', OTHER);
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain(sha256(good));
    expect(wrong.stderr).toContain(sha256(other));
    expect(wrong.stdout).toBe('');
  });

  it("refuses HEAD's config, which is none, for records made with another", { timeout: 60_000 }, () => {
    const wrong = summarize();
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain(sha256(good));
  });
});
