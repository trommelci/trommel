import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { environment } from '@trommel/core';
import { afterAll, describe, expect, it } from 'vitest';

import { UsageError } from '../src/args.ts';
import { coverageFlags, prepareCommand, recordEnv, spawnCommand, worktreeLookups } from '../src/record.ts';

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
      argv: ['npx', 'vitest', '--config', 'x.config.js', 'src/run', '--', 'run'],
      expected: ['npx', 'vitest', 'run', ...FLAGS, '--config', 'x.config.js', 'src/run', '--', 'run'],
    },
    {
      argv: ['npx', 'vitest', 'src', 'run'],
      expected: ['npx', 'vitest', 'run', ...FLAGS, 'src', 'run'],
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
    ['npx', 'vitest', '--config', 'x.config.js', 'run'],
    ['npx', 'vitest', '--config', 'x.config.js', 'related', 'a.ts'],
    ['npx', 'vitest', '--root', 'app', 'watch'],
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

describe('worktreeLookups with symlinks', () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const dir of roots) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not fail on paths below symlinks or junctions and checks ignore status safely', () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'trommel-lk-')));
    const outside = realpathSync.native(mkdtempSync(join(tmpdir(), 'trommel-lk-out-')));
    roots.push(root, outside);

    mkdirSync(join(root, 'pkgs', 'foo', 'sub'), { recursive: true });
    writeFileSync(join(root, 'pkgs', 'foo', 'index.js'), 'x\n');
    writeFileSync(join(root, 'pkgs', 'foo', 'ignored.log'), 'log\n');
    writeFileSync(join(outside, 'ext.js'), 'out\n');
    writeFileSync(join(root, '.gitignore'), 'node_modules\n*.log\n');
    mkdirSync(join(root, 'node_modules'), { recursive: true });

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    symlinkSync(
      process.platform === 'win32' ? join(root, 'pkgs', 'foo') : '../pkgs/foo',
      join(root, 'node_modules', 'foo'),
      linkType,
    );
    symlinkSync(
      process.platform === 'win32' ? join(root, 'pkgs', 'foo') : 'pkgs/foo',
      join(root, 'link-in'),
      linkType,
    );
    symlinkSync(outside, join(root, 'link-out'), linkType);

    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args],
        { cwd: root, stdio: 'pipe' },
      );
    git('init', '-q', '.');
    git('add', '.gitignore', 'pkgs/foo/index.js');
    git('commit', '-q', '-m', 'init');

    const content = Buffer.from('x\n');
    const expectedBlob = createHash('sha1').update(`blob ${content.byteLength}\0`).update(content).digest('hex');

    const batched = worktreeLookups(root, 'sha1', [
      'pkgs/foo/index.js',
      'node_modules/foo/package.json',
      'node_modules/foo/index.js',
      'node_modules/foo/sub',
      'link-in/index.js',
      'link-in/ignored.log',
      'link-out/ext.js',
    ]);
    expect(batched.worktreeOid('pkgs/foo/index.js')).toBe(expectedBlob);
    expect(batched.ignored('node_modules/foo/index.js')).toBe(true);
    expect(batched.ignored('node_modules/foo/package.json')).toBe(true);
    expect(batched.ignored('node_modules/foo/sub')).toBe(true);
    expect(batched.ignored('link-in/index.js')).toBe(false);
    expect(batched.ignored('link-in/ignored.log')).toBe(true);
    expect(batched.ignored('link-out/ext.js')).toBe(false);

    const uncached = worktreeLookups(root, 'sha1', []);
    expect(uncached.worktreeOid('pkgs/foo/index.js')).toBe(expectedBlob);
    expect(uncached.ignored('node_modules/foo/index.js')).toBe(true);
    expect(uncached.ignored('link-in/ignored.log')).toBe(true);
    expect(uncached.ignored('link-out/ext.js')).toBe(false);
  });
});

describe('worktreeLookups with many paths', () => {
  it('reads more of an answer than a process may write by default', () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'trommel-lk-many-')));
    try {
      execFileSync('git', ['init', '-q', '.'], { cwd: root });
      writeFileSync(join(root, '.gitignore'), 'node_modules\n');
      // Few paths, and long ones, because a recorder logs each lookup.
      const folder = `${'a-long-name-'.repeat(20)}/`.repeat(5);
      const paths = Array.from({ length: 1000 }, (_, i) => `node_modules/${folder}${i}.js`);
      expect(paths.join('').length).toBeGreaterThan(1024 * 1024);
      const lookups = worktreeLookups(root, 'sha1', paths);
      expect(paths.every((path) => lookups.ignored(path))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('worktreeLookups with gitlinks', () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const dir of roots) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not pass paths below a gitlink to git check-ignore and agrees between batched and uncached', () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'trommel-lk-sub-')));
    roots.push(root);

    const git = (cwd: string, ...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args],
        { cwd, stdio: 'pipe' },
      );

    mkdirSync(join(root, 'sub'), { recursive: true });
    writeFileSync(join(root, 'sub', 'file.js'), 'x\n');
    git(join(root, 'sub'), 'init', '-q', '.');
    git(join(root, 'sub'), 'add', '.');
    git(join(root, 'sub'), 'commit', '-q', '-m', 'sub');

    writeFileSync(join(root, '.gitignore'), '*.log\n');
    writeFileSync(join(root, 'ignored.log'), 'log\n');
    git(root, 'init', '-q', '.');
    git(root, 'add', '.gitignore', 'sub');
    git(root, 'commit', '-q', '-m', 'init');

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    symlinkSync(
      process.platform === 'win32' ? join(root, 'sub') : 'sub',
      join(root, 'link-sub'),
      linkType,
    );

    const batched = worktreeLookups(root, 'sha1', ['sub', 'sub/file.js', 'sub/.git', 'link-sub/file.js', 'ignored.log']);
    expect(batched.ignored('sub')).toBe(false);
    expect(batched.ignored('sub/file.js')).toBe(false);
    expect(batched.ignored('sub/.git')).toBe(false);
    expect(batched.ignored('link-sub/file.js')).toBe(false);
    expect(batched.ignored('ignored.log')).toBe(true);

    const uncached = worktreeLookups(root, 'sha1', []);
    expect(uncached.ignored('sub')).toBe(false);
    expect(uncached.ignored('sub/file.js')).toBe(false);
    expect(uncached.ignored('sub/.git')).toBe(false);
    expect(uncached.ignored('link-sub/file.js')).toBe(false);
    expect(uncached.ignored('ignored.log')).toBe(true);
  });
});
