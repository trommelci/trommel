import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import type { RunEvidence, Window } from '@trommel/core';

import { ENV } from '../src/payload.ts';
import { cleanEnv } from './helpers/clean-env.ts';
import { fixtureRepo } from './helpers/fixture-repo.ts';
import { vitestBin, vitestVersion } from './helpers/vitest-bin.ts';

const PROVIDER_PATH = resolve(import.meta.dirname, '..', 'src', 'provider.ts');
const PRELOAD_URL = pathToFileURL(resolve(import.meta.dirname, '..', 'src', 'preload.ts')).href;

type WindowLine = Window & { readonly format: string };
type RunJson = Omit<RunEvidence, 'windows'> & { readonly format: string };

function coverageFlags(): string[] {
  return [
    '--coverage.enabled=true',
    '--coverage.provider=custom',
    `--coverage.customProviderModule=${PROVIDER_PATH}`,
    '--coverage.reportOnFailure=true',
  ];
}

function runFixture(
  fixture: string,
  recordDir: string,
  options?: { withPreload?: boolean; extraEnv?: Record<string, string>; extraArgs?: string[] },
) {
  const env: Record<string, string> = {
    ...cleanEnv(),
    [ENV.dir]: recordDir,
    [ENV.root]: fixture,
    [ENV.track]: '[]',
    ...(options?.extraEnv ?? {}),
  };
  if (options?.withPreload !== false) {
    env['NODE_OPTIONS'] = `--import=${PRELOAD_URL}`;
    env[ENV.preload] = PRELOAD_URL;
  }
  return spawnSync(
    process.execPath,
    [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts', ...coverageFlags(), ...(options?.extraArgs ?? [])],
    { cwd: fixture, env, encoding: 'utf8' },
  );
}

function readEvidenceFiles(recordDir: string): { readonly run: RunJson; readonly windows: WindowLine[] } {
  const run = JSON.parse(fs.readFileSync(join(recordDir, 'run.json'), 'utf8')) as RunJson;
  const ndjson = fs.readFileSync(join(recordDir, 'windows.ndjson'), 'utf8').trim();
  const windows = ndjson === '' ? [] : ndjson.split('\n').map((line) => JSON.parse(line) as WindowLine);
  return { run, windows };
}

function hasNoFunctions(value: unknown): boolean {
  if (typeof value === 'function') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.every(hasNoFunctions);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).every(hasNoFunctions);
  }
  return true;
}

describe('provider', () => {
  const dirs: string[] = [];

  const makeTmp = (): string => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'trommel-provider-'));
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes one window per test file and run.json for the run', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run, windows } = readEvidenceFiles(outDir);
    expect(windows).toHaveLength(2);
    const testA = fs.realpathSync.native(join(fixture, 'test', 'a.test.ts'));
    const testB = fs.realpathSync.native(join(fixture, 'test', 'b.test.ts'));
    const srcA = fs.realpathSync.native(join(fixture, 'src', 'a.ts'));
    const srcB = fs.realpathSync.native(join(fixture, 'src', 'b.ts'));
    const dataJson = fs.realpathSync.native(join(fixture, 'data.json'));

    for (const w of windows) {
      expect(w.testFiles).toHaveLength(1);
      expect(w.project).toBe('');
    }
    expect(windows[0]!.worker).not.toBe(windows[1]!.worker);
    const winA = windows.find((w) => w.testFiles[0] === testA)!;
    expect(winA.scripts).toContain(srcA);
    expect(winA.scripts).toContain(srcB);
    expect(winA.files.some((e) => e.op === 'read' && e.real === dataJson)).toBe(true);

    expect(run.root).toBe(fixture);
    expect(run.runner).toBe(`vitest ${vitestVersion()}`);
    expect(run.preload).toBe(true);
    expect(run.projects).toHaveLength(1);
    expect(run.projects[0]!.isolated).toBe(true);
    expect(run.projects[0]!.reported.configFile).toMatch(/fixture\.config\.ts$/);
    expect(run.projects[0]!.reported.setupFiles.some((f) => f.endsWith('setup.ts'))).toBe(true);
    expect(run.outcomes).toHaveLength(2);
    for (const outcome of run.outcomes) {
      expect(outcome.state).toBe('pass');
    }
    expect(run.resolutions).toContainEqual({
      importer: testA,
      specifier: '../src/a',
      target: srcA,
      via: 'vite',
    });
    expect(run.transformed.some((m) => m.file === srcA)).toBe(true);
    expect(run.bookkeeping.length).toBeGreaterThan(0);
    expect(run.outcomes).toContainEqual(expect.objectContaining({ test: testA, state: 'pass' }));
    expect(run.outcomes).toContainEqual(expect.objectContaining({ test: testB, state: 'pass' }));
    expect(hasNoFunctions(run.rootOptions)).toBe(true);
  });

  it('sets preload false when the preload did not run', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir, { withPreload: false });
    expect(res.status).toBe(0);
    const { run } = readEvidenceFiles(outDir);
    expect(run.preload).toBe(false);
  });

  it('still writes run.json when a test file fails', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir, { extraEnv: { FAIL_B: '1' } });
    expect(res.status).toBe(1);
    const { run } = readEvidenceFiles(outDir);
    const testB = fs.realpathSync.native(join(fixture, 'test', 'b.test.ts'));
    expect(run.outcomes.find((o) => o.test === testB)?.state).toBe('fail');
  });

  it('refuses to run outside trommel record', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);

    const res = spawnSync(
      process.execPath,
      [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts', ...coverageFlags()],
      { cwd: fixture, env: cleanEnv(), encoding: 'utf8' },
    );
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('trommel record');
  });

  it('produces the same Tests summary line as a plain run', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const plain = spawnSync(
      process.execPath,
      [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts'],
      { cwd: fixture, env: cleanEnv(), encoding: 'utf8' },
    );
    const recorded = runFixture(fixture, outDir);
    expect(plain.status).toBe(0);
    expect(recorded.status).toBe(0);

    const esc = String.fromCharCode(27);
    const ansiRe = new RegExp(`${esc}\\[[0-9;]*m`, 'g');
    const testsLine = (text: string): string | undefined =>
      text
        .replace(ansiRe, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.startsWith('Tests '));

    expect(testsLine(recorded.stdout)).toBeDefined();
    expect(testsLine(recorded.stdout)).toBe(testsLine(plain.stdout));
  });

  const major = Number(vitestVersion().split('.')[0]);
  it.skipIf(major < 4)('a warm module cache hides no import', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();
    const cacheFlag = major === 4 ? '--experimental.fsModuleCache=true' : '--fsModuleCache=true';

    const warm = spawnSync(
      process.execPath,
      [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts', cacheFlag],
      { cwd: fixture, env: cleanEnv(), encoding: 'utf8' },
    );
    expect(warm.status).toBe(0);

    const recorded = runFixture(fixture, outDir, { extraArgs: [cacheFlag] });
    expect(recorded.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const testA = fs.realpathSync.native(join(fixture, 'test', 'a.test.ts'));
    const srcA = fs.realpathSync.native(join(fixture, 'src', 'a.ts'));
    const srcB = fs.realpathSync.native(join(fixture, 'src', 'b.ts'));
    expect(run.resolutions).toContainEqual({ importer: testA, specifier: '../src/a', target: srcA, via: 'vite' });
    expect(run.resolutions).toContainEqual({ importer: srcA, specifier: './b', target: srcB, via: 'vite' });
    const cacheDirName = major === 4 ? '.experimental-vitest-cache' : '.vitest-cache';
    expect(run.bookkeeping.some((entry) => entry.replaceAll('\\', '/').endsWith(cacheDirName))).toBe(true);
  });

  it('keeps dynamically imported cyclic user modules and their resolutions while excluding the provider subgraph', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic', {
      extra: {
        'test/c.test.ts': [
          "test('loads a cycle through a variable import', async () => {",
          "  const p = '../src/cx.ts';",
          '  const m = (await import(/* @vite-ignore */ p)) as { x: () => number };',
          '  expect(m.x()).toBe(2);',
          '});',
          '',
        ].join('\n'),
        'src/cx.ts': [
          "import { y } from './cy';",
          'export const one = 1;',
          'export function x(): number {',
          '  return y() + 1;',
          '}',
          '',
        ].join('\n'),
        'src/cy.ts': [
          "import { one } from './cx';",
          "import { z } from './cz';",
          'export function y(): number {',
          '  return one + z - 1;',
          '}',
          '',
        ].join('\n'),
        'src/cz.ts': 'export const z = 1;\n',
      },
    });
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const cx = fs.realpathSync.native(join(fixture, 'src', 'cx.ts'));
    const cy = fs.realpathSync.native(join(fixture, 'src', 'cy.ts'));
    const cz = fs.realpathSync.native(join(fixture, 'src', 'cz.ts'));
    const transformedFiles = run.transformed.map((m) => m.file);
    expect(transformedFiles).toContain(cx);
    expect(transformedFiles).toContain(cy);
    expect(transformedFiles).toContain(cz);
    expect(transformedFiles).not.toContain(fs.realpathSync.native(PROVIDER_PATH));
    expect(transformedFiles).not.toContain(fs.realpathSync.native(resolve(import.meta.dirname, '..', 'src', 'report-config.ts')));

    expect(run.resolutions).toContainEqual({ importer: cx, specifier: './cy', target: cy, via: 'vite' });
    expect(run.resolutions).toContainEqual({ importer: cy, specifier: './cx', target: cx, via: 'vite' });
    expect(run.resolutions).toContainEqual({ importer: cy, specifier: './cz', target: cz, via: 'vite' });
  });
});
