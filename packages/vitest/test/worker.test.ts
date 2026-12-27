import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { envHash } from '@trommel/core/environment';

import { ENV, type WindowPayload } from '../src/payload.ts';
import { scriptLocation } from '../src/worker.ts';
import { cleanEnv } from './helpers/clean-env.ts';

const CHILD = join(import.meta.dirname, 'helpers', 'worker-child.ts');

function runWorkerChild(scenario: string, tmp: string, extraEnv: Record<string, string> = {}): string {
  const res = spawnSync(process.execPath, [CHILD, scenario, tmp], {
    env: {
      ...cleanEnv(),
      [ENV.root]: tmp,
      ...extraEnv,
    },
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`worker-child ${scenario} failed (${res.status}):\n${res.stderr}\n${res.stdout}`);
  }
  return res.stdout;
}

describe('worker', () => {
  const dirs: string[] = [];

  const makeTmp = (): string => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'trommel-worker-'));
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const writeAb = (tmp: string): { readonly realA: string; readonly realB: string } => {
    const a = join(tmp, 'a.mjs');
    const b = join(tmp, 'b.mjs');
    fs.writeFileSync(b, 'export function b() { return 1; }\n');
    fs.writeFileSync(a, "import { b } from './b.mjs';\nexport function run() { return b(); }\n");
    return { realA: fs.realpathSync.native(a), realB: fs.realpathSync.native(b) };
  };

  it('a window holds the scripts that ran, and a second window omits unexecuted modules', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const { realA, realB } = writeAb(tmp);
    const { w1, w2 } = JSON.parse(runWorkerChild('two-windows', tmp)) as { w1: WindowPayload; w2: WindowPayload };
    expect(w1.scripts).toContain(realA);
    expect(w1.scripts).toContain(realB);
    expect(w1.before).not.toBeNull();
    expect(w2.scripts).not.toContain(realB);
    expect(w2.before).toBeNull();
    expect(w2.worker).toBe(w1.worker);
  });

  it('stopCoverage keeps the session', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    writeAb(tmp);
    const c = join(tmp, 'c.mjs');
    fs.writeFileSync(c, 'export function runC() { return 2; }\n');
    const realC = fs.realpathSync.native(c);
    const { w2 } = JSON.parse(runWorkerChild('stop-keeps-session', tmp)) as { w1: WindowPayload; w2: WindowPayload };
    expect(w2.scripts).toContain(realC);
  });

  it('code that ran before startCoverage is in the first window', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const pre = join(tmp, 'pre.mjs');
    fs.writeFileSync(pre, 'export function runPre() { return 3; }\n');
    const realPre = fs.realpathSync.native(pre);
    const w1 = JSON.parse(runWorkerChild('before-start', tmp)) as WindowPayload;
    expect(w1.scripts).toContain(realPre);
  });

  it('hashes the environment with the preload stripped from NODE_OPTIONS', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    writeAb(tmp);
    const preloadUrl = pathToFileURL(resolve(import.meta.dirname, '..', 'src', 'preload.ts')).href;
    const { w1 } = JSON.parse(
      runWorkerChild('two-windows', tmp, {
        NODE_OPTIONS: `--import=${preloadUrl} --max-old-space-size=100`,
        [ENV.preload]: preloadUrl,
      }),
    ) as { w1: WindowPayload };
    expect(w1.environment['env/NODE_OPTIONS']).toBe(envHash('--max-old-space-size=100'));
    for (const val of Object.values(w1.environment)) {
      if (val !== null) {
        expect(val).toMatch(/^[0-9a-f]{64}$/);
      }
    }
    expect(Object.keys(w1.environment)).toEqual(
      expect.arrayContaining(['runtime', 'platform', 'image', 'env/TZ']),
    );
  });

  it('a window holds the file events of its time', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const data = join(tmp, 'data.txt');
    fs.writeFileSync(data, 'payload');
    const w1 = JSON.parse(runWorkerChild('with-read', tmp)) as WindowPayload;
    expect(w1.files.some((e) => e.op === 'read' && e.real === fs.realpathSync.native(data))).toBe(true);
  });

  it('count mode reports the same scripts', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const { realA, realB } = writeAb(tmp);
    const { w1 } = JSON.parse(
      runWorkerChild('two-windows', tmp, { [ENV.coverage]: 'count' }),
    ) as { w1: WindowPayload };
    expect(w1.scripts).toContain(realA);
    expect(w1.scripts).toContain(realB);
  });

  it('user-created dynamic Function scripts still report empty string in scripts', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const w1 = JSON.parse(runWorkerChild('user-new-function', tmp)) as WindowPayload;
    expect(w1.scripts).toContain('');
  });

  it("never pauses at a user's debugger statement while Debugger is enabled", { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const out = JSON.parse(runWorkerChild('debugger-statement', tmp)) as { pauses: number };
    expect(out.pauses).toBe(0);
  });

  it('scriptLocation maps URLs, ?raw queries, %00 virtual ids, /@fs/ ids, builtins and missing paths', () => {
    const tmp = makeTmp();
    const realDir = join(tmp, 'real');
    const linkDir = join(tmp, 'link');
    fs.mkdirSync(realDir);
    const a = join(realDir, 'a.mjs');
    const data = join(realDir, 'data.txt');
    fs.writeFileSync(a, '');
    fs.writeFileSync(data, 'raw');
    fs.symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    const realTmp = fs.realpathSync.native(realDir);
    const linkAUrl = pathToFileURL(join(linkDir, 'a.mjs')).href;
    const linkRawUrl = `${pathToFileURL(join(linkDir, 'data.txt')).href}%3Fraw`;
    const linkVirtualUrl = `${pathToFileURL(linkDir).href}/%00virtual:x`;
    const missing = join(tmp, 'does-not-exist.mjs');
    const fsPrefixUrl = `/@fs/${a.replaceAll('\\', '/')}`;
    const fsPrefixMissing = `/@fs/${missing.replaceAll('\\', '/')}`;

    expect(scriptLocation(linkAUrl, realTmp)).toBe(fs.realpathSync.native(a));
    expect(scriptLocation(linkRawUrl, realTmp)).toBe(`${fs.realpathSync.native(data)}?raw`);
    expect(scriptLocation(linkVirtualUrl, realTmp)).toBe('\0virtual:x');
    expect(scriptLocation('\0virtual:x', realTmp)).toBe('\0virtual:x');
    expect(scriptLocation(fsPrefixUrl, realTmp)).toBe(fs.realpathSync.native(a));
    expect(scriptLocation(fsPrefixMissing, realTmp)).toBe(missing.replaceAll('\\', '/'));
    expect(scriptLocation('/a.mjs', realTmp)).toBe(fs.realpathSync.native(a));
    expect(scriptLocation('node:fs', realTmp)).toBe('node:fs');
    expect(scriptLocation('data:text/javascript,0', realTmp)).toBe('data:text/javascript,0');
    expect(scriptLocation(missing, realTmp)).toBe(missing);
  });
});
