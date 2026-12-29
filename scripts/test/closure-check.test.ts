import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { closureDigest, encodeRecords, parseRecords, type Flag, type RecordsFile, type TestRecord } from '@trommel/core';

import { cleanEnv } from '../../packages/vitest/test/helpers/clean-env.ts';
import { fixtureRepo } from '../../packages/vitest/test/helpers/fixture-repo.ts';
import { vitestBin } from '../../packages/vitest/test/helpers/vitest-bin.ts';
import { checkRecord, copyProblem, filesToSpoil, sampleRecords, spoil, SPOILED } from '../lib/closure-check.ts';

const ROOT = join(import.meta.dirname, '..', '..');
// As every project has: without a lockfile nothing owns node_modules, and each look into it flags the record.
const PROJECT = {
  '.gitignore': 'node_modules\n.trommel\n',
  'package.json': '{"name":"basic","private":true,"type":"module"}\n',
  'package-lock.json': '{"name":"basic","lockfileVersion":3,"packages":{"":{"name":"basic"}}}\n',
};
const tracked = ['a.ts', 'b.ts', 'c.ts', 'd.ts'];

function recordOf(test: string, closure: TestRecord['closure'], flags: readonly Flag[] = []): TestRecord {
  return {
    test,
    project: '',
    snapshot: { commit: 'c', tree: 't' },
    config: null,
    engine: 'e',
    recorder: 'r',
    time: '2026-12-28T00:00:00Z',
    environment: {},
    closure,
    digest: '',
    discharged: [],
    flags,
    sources: { static: 0, declared: 0, dynamic: 0 },
    envRead: [],
  };
}

const record = recordOf('a.ts', [
  ['d:', 'h'],
  ['f:a.ts', 'h'],
  ['f:gone.ts', null],
]);

describe('checkRecord', () => {
  it('spoils every tracked file that the record does not hold', () => {
    expect(filesToSpoil(record, tracked)).toEqual(['b.ts', 'c.ts', 'd.ts']);
  });

  it('holds when the test still gives its outcomes', () => {
    const spoiled: (readonly string[])[] = [];
    const run = (spoil: readonly string[]): boolean => {
      spoiled.push(spoil);
      return true;
    };
    expect(checkRecord(record, { tracked, run })).toEqual({ kind: 'holds' });
    expect(spoiled).toEqual([[], ['b.ts', 'c.ts', 'd.ts']]);
  });

  it.each(['b.ts', 'c.ts', 'd.ts'])('finds the missed file %s in about log2 of the files', (file) => {
    let runs = 0;
    const run = (spoil: readonly string[]): boolean => {
      runs++;
      return !spoil.includes(file);
    };
    expect(checkRecord(record, { tracked, run })).toEqual({ kind: 'miss', file });
    expect(runs).toBeLessThanOrEqual(2 + Math.ceil(Math.log2(tracked.length)));
  });

  it('calls a test that fails with nothing spoiled unstable, and stops there', () => {
    let runs = 0;
    const run = (): boolean => {
      runs++;
      return false;
    };
    expect(checkRecord(record, { tracked, run })).toEqual({ kind: 'unstable' });
    expect(runs).toBe(1);
  });
});

describe('sampleRecords', () => {
  const file: RecordsFile = {
    format: 'trommel-records-1',
    configs: {},
    records: Array.from({ length: 20 }, (_, i) =>
      recordOf(`${String(i).padStart(2, '0')}.ts`, [], i % 2 === 0 ? [] : [['subprocess', 'git']]),
    ),
    unrecorded: [],
  };

  it('takes the same unflagged records for the same seed, in the order of the file', () => {
    const sample = sampleRecords(file, 5, 1);
    expect(sample).toHaveLength(5);
    expect(sample).toEqual(sampleRecords(file, 5, 1));
    expect(sample.flatMap(({ flags }) => flags)).toEqual([]);
    expect(sample).toEqual(file.records.filter((entry) => sample.includes(entry)));
    expect(new Set([1, 2, 3, 4].map((seed) => JSON.stringify(sampleRecords(file, 5, seed)))).size).toBeGreaterThan(1);
  });

  it('takes every unflagged record when the size is larger', () => {
    expect(sampleRecords(file, 100, 1)).toHaveLength(10);
  });
});

describe('a copy that the check can write to', () => {
  const dirs: string[] = [];
  const MANIFEST = '{"name":"member"}\n';
  const manifests = ['package.json', 'packages/member/package.json'];

  /** A checkout with one workspace member, which nothing links yet. */
  function checkout(): string {
    const dir = mkdtempSync(join(tmpdir(), 'trommel-copy-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'packages/member'), { recursive: true });
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'package.json'), '{"name":"repo"}\n');
    writeFileSync(join(dir, 'packages/member/package.json'), MANIFEST);
    return dir;
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is one whose links lead to its own folders', () => {
    const repo = checkout();
    expect(copyProblem(repo, manifests)).toBeNull();
    symlinkSync(join(repo, 'packages/member'), join(repo, 'node_modules/member'), 'junction');
    expect(copyProblem(repo, manifests)).toBeNull();
  });

  it('is not one whose member became a folder of its own, or is the original', () => {
    const repo = checkout();
    mkdirSync(join(repo, 'node_modules/member'));
    writeFileSync(join(repo, 'node_modules/member/package.json'), MANIFEST);
    expect(copyProblem(repo, manifests)).toMatch(/node_modules.member/);
    // A published copy is another package of the same name.
    writeFileSync(join(repo, 'node_modules/member/package.json'), '{"name":"member","version":"0.9.0"}\n');
    expect(copyProblem(repo, manifests)).toBeNull();

    const copy = checkout();
    symlinkSync(join(repo, 'packages/member'), join(copy, 'node_modules/member'), 'junction');
    expect(copyProblem(copy, manifests)).toMatch(/node_modules.member/);
  });

  it('is not one whose node_modules is another checkout\'s', () => {
    const [repo, copy] = [checkout(), checkout()];
    rmSync(join(copy, 'node_modules'), { recursive: true });
    symlinkSync(join(repo, 'node_modules'), join(copy, 'node_modules'), 'junction');
    expect(copyProblem(copy, manifests)).toMatch(/node_modules/);
  });

  it('keeps the other end of a hard link as it was', () => {
    const [repo, copy] = [checkout(), checkout()];
    rmSync(join(copy, 'package.json'));
    linkSync(join(repo, 'package.json'), join(copy, 'package.json'));
    spoil(copy, 'package.json');
    expect(readFileSync(join(copy, 'package.json'), 'utf8')).toBe(SPOILED);
    expect(readFileSync(join(repo, 'package.json'), 'utf8')).toBe('{"name":"repo"}\n');
  });
});

describe('bench/record-closure-check.ts', () => {
  const dirs: string[] = [];
  const dataPath = 'f:data.json';

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function node(repo: string, args: readonly string[]) {
    return spawnSync(process.execPath, args, { cwd: repo, env: cleanEnv(), encoding: 'utf8' });
  }

  it('finds the file that a record lost, and refuses a checkout that is not made for it', { timeout: 240_000 }, () => {
    const repo = fixtureRepo('basic', {
      extra: { ...PROJECT, '.editorconfig': 'root = true\n', '.gitattributes': '* text eol=lf\n', 'notes.txt': 'two\nlines\n' },
      installed: true,
    });
    dirs.push(repo);
    // Without its .gitattributes, which the check overwrites too, git would write CRLF here.
    expect(node(repo, ['-e', "require('node:child_process').execFileSync('git', ['config', 'core.autocrlf', 'true'])"]).status).toBe(0);
    const vitest = ['node', vitestBin(), 'run', '--config', 'fixture.config.ts'];
    const recorded = node(repo, [join(ROOT, 'packages/cli/src/main.ts'), 'record', '--', ...vitest]);
    expect(recorded.status, recorded.stderr).toBe(0);
    const whole = join(repo, '.trommel', 'records.json');
    const check = (records: string) => node(repo, [join(ROOT, 'bench/record-closure-check.ts'), records, '--', ...vitest]);

    const refused = check(whole);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('.trommel-check');
    writeFileSync(join(repo, '.trommel-check'), '');

    const held = check(whole);
    expect(held.status, held.stderr).toBe(0);
    expect(JSON.parse(held.stdout)).toMatchObject({ checked: 2, verdicts: { holds: 2 }, misses: [], unstable: [] });

    const file = parseRecords(readFileSync(whole, 'utf8'));
    const lost = join(repo, '.trommel', 'lost.json');
    const without = (entry: TestRecord): TestRecord => {
      const closure = entry.closure.filter(([key]) => key !== dataPath);
      return { ...entry, closure, digest: closureDigest(closure) };
    };
    expect(file.records[0]!.closure.map(([key]) => key)).toContain(dataPath);
    writeFileSync(lost, encodeRecords({ ...file, records: file.records.map(without) }));
    const missed = check(lost);
    expect(missed.status, missed.stderr).toBe(1);
    expect(JSON.parse(missed.stdout)).toMatchObject({
      verdicts: { holds: 1, miss: 1 },
      misses: [{ project: '', test: 'test/a.test.ts', file: 'data.json' }],
    });
    // It leaves the checkout as it was.
    expect(readFileSync(join(repo, 'data.json'), 'utf8')).not.toBe(SPOILED);
    expect(readFileSync(join(repo, 'notes.txt'), 'utf8')).toBe('two\nlines\n');

    writeFileSync(join(repo, 'data.json'), '{"value":43}\n');
    const changed = check(whole);
    expect(changed.status).toBe(1);
    expect(changed.stderr).toContain('data.json');
  });
});
