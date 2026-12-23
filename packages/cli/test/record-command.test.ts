import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { environment } from '@trommel/core';
import { afterAll, describe, expect, it } from 'vitest';

import { UsageError } from '../src/args.ts';
import { coverageFlags, prepareCommand, recordEnv, spawnCommand } from '../src/record.ts';

const PROVIDER = '/tmp/provider.ts';
const FLAGS = coverageFlags(PROVIDER);

describe('coverageFlags', () => {
  it('passes all four required coverage flags in order', () => {
    expect(FLAGS).toEqual([
      '--coverage.enabled=true',
      '--coverage.provider=custom',
      '--coverage.customProviderModule=/tmp/provider.ts',
      '--coverage.reportOnFailure=true',
    ]);
  });
});

describe('prepareCommand', () => {
  it.each([
    {
      argv: ['npx', 'vitest'],
      expected: ['npx', 'vitest', 'run', ...FLAGS],
    },
    {
      argv: ['npx', 'vitest', 'run', '--project', 'unit'],
      expected: ['npx', 'vitest', 'run', ...FLAGS, '--project', 'unit'],
    },
    {
      argv: ['pnpm', 'exec', 'vitest', 'related', 'a.ts'],
      expected: ['pnpm', 'exec', 'vitest', 'related', ...FLAGS, 'a.ts'],
    },
    {
      argv: ['node', 'node_modules/vitest/vitest.mjs', 'run'],
      expected: ['node', 'node_modules/vitest/vitest.mjs', 'run', ...FLAGS],
    },
    {
      argv: ['C:\\r\\node_modules\\.bin\\vitest.cmd'],
      expected: ['C:\\r\\node_modules\\.bin\\vitest.cmd', 'run', ...FLAGS],
    },
  ])('rewrites $argv', ({ argv, expected }) => {
    expect(prepareCommand(argv, PROVIDER)).toEqual(expected);
  });

  it.each([
    ['npm', 'test'],
    ['npx', 'vitest', 'watch'],
    ['npx', 'vitest', 'dev'],
    ['npx', 'vitest', 'bench'],
    ['npx', 'vitest', 'init'],
    ['npx', 'vitest', 'list'],
    ['npx', 'vitest', 'run', '--coverage.enabled=false'],
    ['npx', 'vitest', 'run', '--coverage'],
  ])('rejects %j', (...argv) => {
    expect(() => prepareCommand(argv, PROVIDER)).toThrow(UsageError);
  });
});

describe('recordEnv', () => {
  const preloadUrl = 'file:///tmp/preload.ts';

  it('prepends --import before existing NODE_OPTIONS and sets recorder variables', () => {
    const env = recordEnv(
      { PATH: '/bin', NODE_OPTIONS: '--max-old-space-size=100' },
      { preloadUrl, dir: '/tmp/rec', root: '/tmp/repo', track: ['FOO'] },
    );
    expect(env['NODE_OPTIONS']).toBe(`--import=${preloadUrl} --max-old-space-size=100`);
    expect(env['TROMMEL_RECORD_DIR']).toBe('/tmp/rec');
    expect(env['TROMMEL_RECORD_ROOT']).toBe('/tmp/repo');
    expect(env['TROMMEL_RECORD_TRACK']).toBe('["FOO"]');
    expect(env['TROMMEL_RECORD_PRELOAD']).toBe(preloadUrl);

    const parsed = environment([], { versions: process.versions, platform: process.platform, arch: process.arch, env }, preloadUrl);
    expect(parsed['env/NODE_OPTIONS']).toBe('--max-old-space-size=100');
  });

  it('sets --import alone when base NODE_OPTIONS is missing or blank', () => {
    const env = recordEnv({}, { preloadUrl, dir: '/tmp/rec', root: '/tmp/repo', track: [] });
    expect(env['NODE_OPTIONS']).toBe(`--import=${preloadUrl}`);
  });
});

describe('Windows .cmd shim quoting', () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const dir of roots) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform !== 'win32')('passes arguments with spaces and shell metacharacters verbatim through a .cmd shim', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trommel cmd-'));
    roots.push(dir);
    mkdirSync(dir, { recursive: true });
    const shim = join(dir, 'echo.cmd');
    writeFileSync(shim, '@echo off\r\nnode -e "console.log(JSON.stringify(process.argv.slice(1)))" %*\r\n');
    const result = spawnCommand([shim, 'a b&c'], { cwd: dir, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    expect(result.status).toBe(0);
    expect(JSON.parse((result.stdout ?? '').trim())).toEqual(['a b&c']);
  });

  it.skipIf(process.platform !== 'win32')('escapes metacharacters twice for npm cmd-shim templates under node_modules/.bin', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trommel npm-shim-'));
    roots.push(dir);
    mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
    mkdirSync(join(dir, 'node_modules', 'vitest'), { recursive: true });
    writeFileSync(
      join(dir, 'node_modules', 'vitest', 'vitest.mjs'),
      'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n',
    );
    const shim = join(dir, 'node_modules', '.bin', 'vitest.cmd');
    writeFileSync(
      shim,
      [
        '@ECHO off',
        'GOTO start',
        ':find_dp0',
        'SET dp0=%~dp0',
        'EXIT /b',
        ':start',
        'SETLOCAL',
        'CALL :find_dp0',
        '',
        'IF EXIST "%dp0%\\node.exe" (',
        '  SET "_prog=%dp0%\\node.exe"',
        ') ELSE (',
        '  SET "_prog=node"',
        '  SET PATHEXT=%PATHEXT:;.JS;=;%',
        ')',
        '',
        'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\..\\vitest\\vitest.mjs" %*',
        '',
      ].join('\r\n'),
    );
    const tricky = ['x"&echo INJECTED', 'a b&c^d%PATH%e"f&g'];
    for (const arg of tricky) {
      const result = spawnCommand([shim, arg], { cwd: dir, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(JSON.stringify([arg]));
    }
  });
});
