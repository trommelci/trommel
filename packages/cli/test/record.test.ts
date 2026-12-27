import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { envHash, parseRecords, type RecordsFile, type TestRecord } from '@trommel/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fixtureRepo } from '../../vitest/test/helpers/fixture-repo.ts';
import { vitestBin, vitestVersion } from '../../vitest/test/helpers/vitest-bin.ts';

const MAIN = join(import.meta.dirname, '..', 'src', 'main.ts');
const VITEST = vitestBin();

let tempRoot: string;

beforeAll(() => {
  tempRoot = mkdtempSync(join(tmpdir(), 'trommel-rec-cli-'));
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

function cleanEnv(extra?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (k.startsWith('TROMMEL_') || k.startsWith('VITEST') || k.startsWith('GITHUB_') || k === 'NODE_OPTIONS') {
      continue;
    }
    out[k] = v;
  }
  if (extra !== undefined) {
    Object.assign(out, extra);
  }
  return out;
}

function runRecord(
  cwd: string,
  cliArgs: readonly string[],
  cmdArgs: readonly string[] = ['node', VITEST, 'run', '--config', 'fixture.config.ts'],
  envExtra?: Record<string, string>,
): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const r = spawnSync(process.execPath, [MAIN, 'record', ...cliArgs, '--', ...cmdArgs], {
    cwd,
    encoding: 'utf8',
    env: cleanEnv(envExtra),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function parentWithSpaces(): string {
  const p = join(tempRoot, 'with space é');
  mkdirSync(p, { recursive: true });
  return p;
}

function stripTimes(file: RecordsFile): RecordsFile {
  return {
    ...file,
    records: file.records.map((r): TestRecord => ({ ...r, time: '' })),
  };
}

const PACKAGE = { 'package.json': '{ "private": true }\n' };

describe('trommel record', () => {
  it('records the passing files', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('basic', { parent: parentWithSpaces() });
    const res = runRecord(repo, []);
    expect(res.status).toBe(0);

    const outPath = join(repo, '.trommel', 'records.json');
    const reportPath = join(repo, '.trommel', 'records.report.json');
    expect(existsSync(outPath)).toBe(true);
    expect(existsSync(reportPath)).toBe(true);

    const file = parseRecords(readFileSync(outPath, 'utf8'));
    expect(file.records.map((r) => r.test)).toEqual(['test/a.test.ts', 'test/b.test.ts']);

    const recA = file.records.find((r) => r.test === 'test/a.test.ts')!;
    expect(recA.engine).toBe('trommel-static-6');
    expect(recA.recorder).toBe('trommel-vitest-1');
    const keysA = recA.closure.map(([k]) => k);
    expect(keysA).toContain('f:src/a.ts');
    expect(keysA).toContain('f:src/b.ts');
    expect(keysA).toContain('f:data.json');
    expect(keysA).not.toContain('f:test/b.test.ts');
    expect(recA.environment['runner']).toBe(envHash(`vitest ${vitestVersion()}`));
    expect(recA.flags).not.toContainEqual(['untracked-read', 'd:']);
  });

  it('a failed file is unrecorded', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('basic', { parent: parentWithSpaces() });
    const res = runRecord(repo, ['--out', '.trommel/fail.json'], undefined, { FAIL_B: '1' });
    expect(res.status).toBe(1);

    const file = parseRecords(readFileSync(join(repo, '.trommel', 'fail.json'), 'utf8'));
    expect(file.records.map((r) => r.test)).toEqual(['test/a.test.ts']);
    expect(file.unrecorded).toEqual([{ test: 'test/b.test.ts', project: '', reason: 'failed' }]);
  });

  it('--config is refused when the tree has a config, and --config names the record config when absent', { timeout: 120_000 }, () => {
    const cfgBytes = Buffer.from('{"version":1,"env":{"track":["TROMMEL_TEST_CUSTOM"]}}\n');
    const cfgPath = join(tempRoot, 'custom.config.json');
    writeFileSync(cfgPath, cfgBytes);

    const repoWithTreeConfig = fixtureRepo('basic', {
      parent: parentWithSpaces(),
      extra: { 'trommel.config.json': '{"version":1}\n' },
    });
    const refused = runRecord(repoWithTreeConfig, ['--config', cfgPath]);
    expect(refused.status).toBe(2);

    const repoClean = fixtureRepo('basic', { parent: parentWithSpaces() });
    const accepted = runRecord(repoClean, ['--config', cfgPath, '--out', '.trommel/cfg.json']);
    expect(accepted.status).toBe(0);
    const file = parseRecords(readFileSync(join(repoClean, '.trommel', 'cfg.json'), 'utf8'));
    const expectedHash = createHash('sha256').update(cfgBytes).digest('hex');
    for (const rec of file.records) {
      expect(rec.config).toBe(expectedHash);
    }
  });

  it('a command that drops NODE_OPTIONS gives preload-missing', { timeout: 120_000 }, () => {
    const wrapper = [
      "import { spawnSync } from 'node:child_process';",
      'const env = { ...process.env };',
      'delete env.NODE_OPTIONS;',
      'const r = spawnSync(process.execPath, process.argv.slice(2), { stdio: "inherit", env });',
      'process.exit(r.status ?? 1);',
      '',
    ].join('\n');
    const repo = fixtureRepo('basic', {
      parent: parentWithSpaces(),
      extra: { 'wrapper.mjs': wrapper },
    });
    const res = runRecord(repo, [], ['node', 'wrapper.mjs', VITEST, 'run', '--config', 'fixture.config.ts']);
    expect(res.status).toBe(0);

    const file = parseRecords(readFileSync(join(repo, '.trommel', 'records.json'), 'utf8'));
    expect(file.records).toHaveLength(2);
    for (const rec of file.records) {
      expect(rec.flags).toContainEqual(['preload-missing', '']);
    }
  });

  it('a project coverage config does not interfere', { timeout: 120_000 }, () => {
    const cfg = [
      'export default {',
      '  test: {',
      '    globals: true,',
      "    setupFiles: ['./setup.ts'],",
      "    coverage: { provider: 'v8', thresholds: { lines: 100 }, reporter: ['html'] },",
      '  },',
      '};',
      '',
    ].join('\n');
    const repo = fixtureRepo('basic', {
      parent: parentWithSpaces(),
      extra: { 'fixture.config.ts': cfg },
    });
    const res = runRecord(repo, []);
    expect(res.status).toBe(0);
    const file = parseRecords(readFileSync(join(repo, '.trommel', 'records.json'), 'utf8'));
    expect(file.records).toHaveLength(2);
    expect(existsSync(join(repo, 'coverage'))).toBe(false);
  });

  it('two recordings differ only in time', { timeout: 120_000 }, () => {
    // Without a `package.json` here or above, Vite 6 keeps its cache in `.vite`, which the second run then lists.
    const repo = fixtureRepo('basic', { parent: parentWithSpaces(), extra: PACKAGE });
    const out1 = join(tempRoot, 'r1.json');
    const out2 = join(tempRoot, 'r2.json');
    expect(runRecord(repo, ['--out', out1]).status).toBe(0);
    expect(runRecord(repo, ['--out', out2]).status).toBe(0);

    const f1 = parseRecords(readFileSync(out1, 'utf8'));
    const f2 = parseRecords(readFileSync(out2, 'utf8'));
    expect(stripTimes(f1)).toEqual(stripTimes(f2));
  });

  it('no evidence when the command is not Vitest under the recorder', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('basic', { parent: parentWithSpaces() });
    const res = runRecord(repo, ['--out', '.trommel/none.json'], ['node', '-e', 'process.exit(0)', 'vitest']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('no evidence');
    expect(existsSync(join(repo, '.trommel', 'none.json'))).toBe(false);
    expect(existsSync(join(repo, '.trommel', 'none.report.json'))).toBe(false);
  });

  it.skipIf(process.platform !== 'win32')('works when the working directory has a lowercase drive letter', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('basic', { parent: parentWithSpaces(), extra: PACKAGE });
    const upperOut = join(tempRoot, 'upper.json');
    const lowerOut = join(tempRoot, 'lower.json');
    expect(runRecord(repo, ['--out', upperOut]).status).toBe(0);
    const lowerCwd = repo.replace(/^([A-Z]):/, (_, d: string) => `${d.toLowerCase()}:`);
    expect(runRecord(lowerCwd, ['--out', lowerOut]).status).toBe(0);

    const upperFile = parseRecords(readFileSync(upperOut, 'utf8'));
    const lowerFile = parseRecords(readFileSync(lowerOut, 'utf8'));
    expect(stripTimes(lowerFile)).toEqual(stripTimes(upperFile));
  });

  it('a --require in NODE_OPTIONS gives preload-missing', { timeout: 120_000 }, () => {
    const emptyCjs = join(tempRoot, 'empty.cjs');
    writeFileSync(emptyCjs, '// empty preload\n');
    const repo = fixtureRepo('basic', { parent: parentWithSpaces() });
    const res = runRecord(repo, [], undefined, { NODE_OPTIONS: `--require=${emptyCjs}` });
    expect(res.status).toBe(0);
    const file = parseRecords(readFileSync(join(repo, '.trommel', 'records.json'), 'utf8'));
    expect(file.records).toHaveLength(2);
    for (const rec of file.records) {
      expect(rec.flags).toContainEqual(['preload-missing', '']);
    }
  });

  it('produces no flags on an installed project with lockfile and node_modules', { timeout: 120_000 }, () => {
    const lock = {
      name: 'installed',
      version: '1.0.0',
      lockfileVersion: 3,
      requires: true,
      packages: {
        '': {
          name: 'installed',
          version: '1.0.0',
          dependencies: { dep: '1.0.0' },
        },
        'node_modules/dep': {
          version: '1.0.0',
          resolved: 'https://registry.npmjs.org/dep/-/dep-1.0.0.tgz',
          integrity: `sha512-${'A'.repeat(86)}==`,
        },
      },
    };
    const repo = fixtureRepo('basic', {
      parent: parentWithSpaces(),
      extra: {
        '.gitignore': 'node_modules\n.trommel\n',
        'package.json': '{"name":"installed","version":"1.0.0","private":true,"type":"module","dependencies":{"dep":"1.0.0"}}\n',
        'package-lock.json': `${JSON.stringify(lock, null, 2)}\n`,
        'test/a.test.ts': [
          "import { readFileSync } from 'node:fs';",
          "import { dirname, join } from 'node:path';",
          "import { fileURLToPath } from 'node:url';",
          "import { dep } from 'dep';",
          "import { a } from '../src/a';",
          "test('reads data and uses a and dep', () => {",
          '  const here = dirname(fileURLToPath(import.meta.url));',
          "  const data = JSON.parse(readFileSync(join(here, '..', 'data.json'), 'utf8')) as { value: number };",
          '  expect(a() + data.value + dep).toBe(46);',
          '});',
          '',
        ].join('\n'),
      },
    });
    mkdirSync(join(repo, 'node_modules', 'dep'), { recursive: true });
    writeFileSync(join(repo, 'node_modules', '.package-lock.json'), '{}\n');
    writeFileSync(
      join(repo, 'node_modules', 'dep', 'package.json'),
      '{"name":"dep","version":"1.0.0","type":"module","main":"index.js"}\n',
    );
    writeFileSync(join(repo, 'node_modules', 'dep', 'index.js'), 'export const dep = 1;\n');

    const res = runRecord(repo, []);
    expect(res.status).toBe(0);

    const file = parseRecords(readFileSync(join(repo, '.trommel', 'records.json'), 'utf8'));
    expect(file.records).toHaveLength(2);
    for (const rec of file.records) {
      expect(rec.flags).toEqual([]);
    }
    const recA = file.records.find((r) => r.test === 'test/a.test.ts')!;
    expect(recA.closure.map(([k]) => k)).toContain('p:npm:node_modules/dep');
  });
});
