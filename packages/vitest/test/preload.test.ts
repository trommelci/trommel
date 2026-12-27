import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { mainAllowedChild, preloadFirst, processRole, startupFlag, workerAllowedChild } from '../src/role.ts';
import { cleanEnv } from './helpers/clean-env.ts';

const PRELOAD_URL = pathToFileURL(resolve(import.meta.dirname, '..', 'src', 'preload.ts')).href;
const REPORT_SCRIPT = "const r=require('node:process').report;r.excludeNetwork=true;console.log(JSON.stringify(r.getReport().header));";

describe('role', () => {
  const dirs: string[] = [];

  const makeTmp = (): string => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'trommel-preload-'));
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('processRole classifies Vitest main, Vitest 3/4/5 workers, and non-Vitest scripts', () => {
    expect(processRole('/r/node_modules/vitest/vitest.mjs', true)).toBe('main');
    expect(processRole('/r/node_modules/.pnpm/vitest@5.1.0/node_modules/vitest/dist/workers/forks.js', true)).toBe('worker');
    expect(processRole('/r/node_modules/vitest/vitest.mjs', false)).toBe('worker');
    expect(processRole('/r/node_modules/tinypool/dist/entry/process.js', true)).toBe('worker');
    expect(processRole('/r/node_modules/tinypool/dist/entry/worker.js', false)).toBe('worker');
    expect(processRole('/r/node_modules/tinypool/dist/index.js', true)).toBeNull();
    expect(processRole('/r/packages/cli/src/main.ts', true)).toBeNull();
    expect(processRole(undefined, true)).toBeNull();
    expect(processRole('\\r\\node_modules\\vitest\\vitest.mjs', true)).toBe('main');
  });

  it('processRole resolves realpath when the script exists', () => {
    const tmp = makeTmp();
    const realBase = join(tmp, 'real', 'node_modules', 'vitest');
    fs.mkdirSync(realBase, { recursive: true });
    const realEntry = join(realBase, 'vitest.mjs');
    fs.writeFileSync(realEntry, '');
    const linkDir = join(tmp, 'link');
    fs.symlinkSync(join(tmp, 'real'), linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    expect(processRole(join(linkDir, 'node_modules', 'vitest', 'vitest.mjs'), true)).toBe('main');
  });

  it('mainAllowedChild allows Vitest, tinypool, esbuild --service, Rollup report probe, net use and core counts only', () => {
    const tmp = makeTmp();
    const vitestFile = join(tmp, 'node_modules', 'vitest', 'dist', 'workers', 'forks.js');
    const tinypoolFile = join(tmp, 'node_modules', 'tinypool', 'dist', 'entry', 'process.js');
    fs.mkdirSync(join(tmp, 'node_modules', 'vitest', 'dist', 'workers'), { recursive: true });
    fs.mkdirSync(join(tmp, 'node_modules', 'tinypool', 'dist', 'entry'), { recursive: true });
    fs.writeFileSync(vitestFile, '');
    fs.writeFileSync(tinypoolFile, '');

    expect(mainAllowedChild(vitestFile, [])).toBe(true);
    expect(mainAllowedChild(tinypoolFile, [])).toBe(true);
    expect(mainAllowedChild('/tools/esbuild.exe', ['--service=0.25.0', '--ping'])).toBe(true);
    expect(mainAllowedChild('/tools/esbuild', ['--version'])).toBe(false);
    expect(mainAllowedChild(process.execPath, ['-p', REPORT_SCRIPT])).toBe(true);
    expect(mainAllowedChild(process.execPath, ['-p', '1'])).toBe(false);
    expect(mainAllowedChild('net use', [])).toBe(true);
    expect(mainAllowedChild('net view', [])).toBe(false);
    expect(mainAllowedChild('cat /proc/cpuinfo | grep "physical id" | sort |uniq | wc -l', [])).toBe(true);
    expect(mainAllowedChild('cat /proc/cpuinfo | grep "core id" | sort | uniq | wc -l', [])).toBe(true);
    expect(mainAllowedChild('sysctl -n hw.physicalcpu_max', [])).toBe(true);
    expect(mainAllowedChild('cat src/a.js', [])).toBe(false);
    expect(mainAllowedChild('cat /proc/cpuinfo | grep "core id" | sort | uniq | wc -l; cat src/a.js', [])).toBe(false);
  });

  it("workerAllowedChild allows Tinypool's core counts, and nothing the main process may start besides", () => {
    expect(workerAllowedChild('cat /proc/cpuinfo | grep "physical id" | sort |uniq | wc -l', [])).toBe(true);
    expect(workerAllowedChild('sysctl -n hw.physicalcpu_max', [])).toBe(true);
    expect(workerAllowedChild('cat src/a.js', [])).toBe(false);
    expect(workerAllowedChild('cat', ['/proc/cpuinfo'])).toBe(false);
    expect(workerAllowedChild('net use', [])).toBe(false);
    expect(workerAllowedChild('/tools/esbuild', ['--service=0.25.0', '--ping'])).toBe(false);
  });

  it("mainAllowedChild allows Vitest's own type checker, however it is started, and no other", () => {
    const info = 'C:\\my repo\\node_modules\\vitest\\dist\\tsconfig.tmp.tsbuildinfo';
    const three = ['--noEmit', '--pretty', 'false', '-p', '/r/tsconfig.vitest-temp.json'];
    const four = ['--noEmit', '--pretty', 'false', '--incremental', '--tsBuildInfoFile', info];
    const five = ['--pretty', 'false', '--noEmit', '--incremental', '--tsBuildInfoFile', info, '-p', '/r/tsconfig.json'];
    const quoted = (args: readonly string[]): string[] => ['/d', '/s', '/c', `"tsc ${args.map((arg) => `^"${arg.replaceAll(' ', '^ ')}^"`).join(' ')}"`];
    for (const args of [three, [...three, '--allowJs', '--checkJs'], four, five]) {
      expect(mainAllowedChild('tsc', args)).toBe(true);
      expect(mainAllowedChild('sh', ['/r/node_modules/.bin/tsc', ...args])).toBe(true);
      expect(mainAllowedChild('cmd.exe', quoted(args))).toBe(true);
    }
    expect(mainAllowedChild('tsc', [])).toBe(false);
    expect(mainAllowedChild('tsc', ['--noEmit', '--pretty', 'false', '-p', '/r/tsconfig.json'])).toBe(false);
    expect(mainAllowedChild('tsc', ['--build', '--pretty', 'false'])).toBe(false);
    expect(mainAllowedChild('tsc', ['--pretty', 'false', '--noEmit', '--incremental', '--tsBuildInfoFile', '/r/dist/x.tsbuildinfo'])).toBe(false);
    expect(mainAllowedChild('git', ['status'])).toBe(false);
  });

  it('startupFlag recognizes preloading and env-file flags', () => {
    expect(startupFlag(['-r', './x.cjs'])).toBe(true);
    expect(startupFlag(['--require'])).toBe(true);
    expect(startupFlag(['--require=./x.cjs'])).toBe(true);
    expect(startupFlag(['--loader=./l.mjs'])).toBe(true);
    expect(startupFlag(['--experimental-loader', 'l.mjs'])).toBe(true);
    expect(startupFlag(['--env-file=.env'])).toBe(true);
    expect(startupFlag(['--env-file-if-exists=.env'])).toBe(true);
    expect(startupFlag(['--conditions=dev', '--max-old-space-size=100'])).toBe(false);
  });

  it('preloadFirst checks startup flags and --import order', () => {
    const u = 'file:///x/preload.ts';
    expect(preloadFirst([], `--import=${u} --max-old-space-size=100`, u)).toBe(true);
    expect(preloadFirst([], undefined, u)).toBe(true);
    expect(preloadFirst([], `--import=./x.mjs --import=${u}`, u)).toBe(false);
    expect(preloadFirst([], `--import=${u} --import=./x.mjs`, u)).toBe(true);
    expect(preloadFirst([], `--import=${u} -r ./x.cjs`, u)).toBe(false);
    expect(preloadFirst([], `--import=${u} --require=./x.cjs`, u)).toBe(false);
    expect(preloadFirst(['--env-file=.env'], `--import=${u}`, u)).toBe(false);
    expect(preloadFirst(['--experimental-loader', 'x.mjs'], `--import=${u}`, u)).toBe(false);
    expect(preloadFirst(['--conditions=dev'], `--import=${u}`, u)).toBe(true);
  });

  it('is silent for a child that is not Vitest', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const res = spawnSync(
      process.execPath,
      ['-e', "process.stdout.write('out\\n'); process.stderr.write('err\\n')"],
      {
        env: {
          ...cleanEnv(),
          NODE_OPTIONS: `--import=${PRELOAD_URL}`,
          TROMMEL_RECORD_DIR: tmp,
        },
        encoding: 'utf8',
      },
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('out\n');
    expect(res.stderr).toBe('err\n');
  });

  it('is silent and installs main hooks for a Vitest main child', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const entryDir = join(tmp, 'node_modules', 'vitest');
    fs.mkdirSync(entryDir, { recursive: true });
    const entry = join(entryDir, 'vitest.mjs');
    fs.writeFileSync(
      entry,
      "process.stdout.write('out\\n'); process.stderr.write('err\\n'); const s = process[Symbol.for('trommel.recorder')]; process.stdout.write(String(s?.role ?? 'none') + '\\n');\n",
    );
    const res = spawnSync(process.execPath, [entry], {
      env: {
        ...cleanEnv(),
        NODE_OPTIONS: `--import=${PRELOAD_URL}`,
        TROMMEL_RECORD_DIR: tmp,
      },
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('out\nmain\n');
    expect(res.stderr).toBe('err\n');
  });

  it('is silent, installs worker hooks, and opens coverage session for a Vitest 3 tinypool worker', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const entryDir = join(tmp, 'node_modules', 'tinypool', 'dist', 'entry');
    fs.mkdirSync(entryDir, { recursive: true });
    const entry = join(entryDir, 'process.js');
    fs.writeFileSync(
      entry,
      "process.stdout.write('out\\n'); process.stderr.write('err\\n'); const s = process[Symbol.for('trommel.recorder')]; process.stdout.write(String(s?.role ?? 'none') + ' ' + String(Boolean(s?.session)) + '\\n');\n",
    );
    const res = spawnSync(process.execPath, [entry], {
      env: {
        ...cleanEnv(),
        NODE_OPTIONS: `--import=${PRELOAD_URL}`,
        TROMMEL_RECORD_DIR: tmp,
      },
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('out\nworker true\n');
    expect(res.stderr).toBe('err\n');
  });

  it('installs nothing when TROMMEL_RECORD_DIR is unset', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const entryDir = join(tmp, 'node_modules', 'vitest');
    fs.mkdirSync(entryDir, { recursive: true });
    const entry = join(entryDir, 'vitest.mjs');
    fs.writeFileSync(
      entry,
      "const s = process[Symbol.for('trommel.recorder')]; process.stdout.write(String(s?.role ?? 'none'));\n",
    );
    const res = spawnSync(process.execPath, [entry], {
      env: {
        ...cleanEnv(),
        NODE_OPTIONS: `--import=${PRELOAD_URL}`,
      },
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('none');
    expect(res.stderr).toBe('');
  });
});
