import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type { Captured } from '../src/payload.ts';
import { cleanEnv } from './helpers/clean-env.ts';

const CHILD = join(import.meta.dirname, 'helpers', 'hook-child.ts');

function runChild(scenario: string, tmp: string, ...args: string[]): string {
  const res = spawnSync(process.execPath, [CHILD, scenario, tmp, ...args], {
    env: cleanEnv(),
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`hook-child ${scenario} failed (${res.status}):\n${res.stderr}\n${res.stdout}`);
  }
  return res.stdout;
}

function runScenario(scenario: string, tmp: string, ...args: string[]): Captured {
  return JSON.parse(runChild(scenario, tmp, ...args)) as Captured;
}

describe('hooks', () => {
  const dirs: string[] = [];

  const makeTmp = (): string => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'trommel-hooks-'));
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('readFileSync, fs.promises.readFile and callback readFile each give one read', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const f = join(tmp, 'f.txt');
    fs.writeFileSync(f, 'hello');
    const real = fs.realpathSync.native(f);
    const out = runScenario('read-forms', tmp);
    expect(out.files).toHaveLength(3);
    for (const ev of out.files) {
      expect(ev.op).toBe('read');
      expect(ev.found).toBe('file');
      expect(ev.real).toBe(real);
    }
  });

  it('a failed import throws what Node throws, wherever its script says it is', { timeout: 120_000 }, () => {
    const [before, after] = JSON.parse(runChild('import-virtual', makeTmp())) as [string[], string[]];
    expect(before).not.toContain('found');
    expect(after).toEqual(before);
  });

  it('existsSync miss gives stat with found null and deepest existing ancestor realpath', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const a = join(tmp, 'a');
    fs.mkdirSync(a);
    const out = runScenario('exists-miss', tmp);
    expect(out.files).toHaveLength(1);
    const ev = out.files[0]!;
    expect(ev.op).toBe('stat');
    expect(ev.found).toBeNull();
    expect(ev.real).toBe(join(fs.realpathSync.native(a), 'b', 'c'));
  });

  it('readdirSync gives a list whose names are the directory entries', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const dir = join(tmp, 'dir');
    fs.mkdirSync(dir);
    fs.writeFileSync(join(dir, 'alpha.txt'), 'a');
    fs.writeFileSync(join(dir, 'beta.txt'), 'b');
    const out = runScenario('readdir', tmp);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.op).toBe('list');
    expect(out.files[0]!.found).toBe('dir');
    expect([...(out.files[0]!.names ?? [])].sort()).toEqual(['alpha.txt', 'beta.txt']);
  });

  it('writeFileSync of a new file gives one write with t >= hrtime before the call', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const before = Number(process.hrtime.bigint()) / 1e6;
    const out = runScenario('write-new', tmp);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.op).toBe('write');
    expect(out.files[0]!.found).toBe('file');
    expect(out.files[0]!.t).toBeGreaterThanOrEqual(before);
  });

  it('appendFileSync gives a read then a write with a larger t', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    fs.writeFileSync(join(tmp, 'app.txt'), 'hello ');
    const out = runScenario('append', tmp);
    expect(out.files.map((e) => e.op)).toEqual(['read', 'write']);
    expect(out.files[1]!.t).toBeGreaterThan(out.files[0]!.t);
  });

  it('renameSync(A, P) gives read A, remove A and write P', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const a = join(tmp, 'a.txt');
    const p = join(tmp, 'p.txt');
    fs.writeFileSync(a, 'data');
    const realA = fs.realpathSync.native(a);
    const out = runScenario('rename', tmp);
    expect(out.files.map((e) => [e.op, e.real, e.found])).toEqual([
      ['read', realA, 'file'],
      ['remove', realA, null],
      ['write', fs.realpathSync.native(p), 'file'],
    ]);
  });

  it('mkdirSync recursive writes each created directory and repeating gives nothing', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const x = join(tmp, 'x');
    fs.mkdirSync(x);
    const realX = fs.realpathSync.native(x);
    const out = runScenario('mkdir', tmp);
    expect(out.files.map((e) => [e.op, e.real, e.found])).toEqual([
      ['write', join(realX, 'y'), 'dir'],
      ['write', join(realX, 'y', 'z'), 'dir'],
    ]);
  });

  it('cpSync gives a read per source file, a list per source directory, and a write for dst', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const src = join(tmp, 'src');
    const sub = join(src, 'sub');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(join(src, 'one.txt'), '1');
    fs.writeFileSync(join(sub, 'two.txt'), '2');
    const out = runScenario('cp', tmp);
    const realSrc = fs.realpathSync.native(src);
    const realSub = fs.realpathSync.native(sub);
    const realDst = fs.realpathSync.native(join(tmp, 'dst'));
    expect(out.files.map((e) => [e.op, e.real])).toEqual([
      ['list', realSrc],
      ['read', join(realSrc, 'one.txt')],
      ['list', realSub],
      ['read', join(realSub, 'two.txt')],
      ['write', realDst],
    ]);
  });

  it('openSync r+ gives read and write while r gives read only', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const p = join(tmp, 'p.txt');
    const q = join(tmp, 'q.txt');
    fs.writeFileSync(p, 'p');
    fs.writeFileSync(q, 'q');
    const out = runScenario('open-modes', tmp);
    expect(out.files.map((e) => [e.op, e.real])).toEqual([
      ['read', fs.realpathSync.native(p)],
      ['write', fs.realpathSync.native(p)],
      ['read', fs.realpathSync.native(q)],
    ]);
  });

  it('spawnSync and new Worker log child starts with allowed false in worker role', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const out = runScenario('children', tmp);
    expect(out.children).toEqual([
      { command: 'node', allowed: false },
      { command: 'worker_threads', allowed: false },
    ]);
  });

  it('createRequire logs realpathed importer and target, and target null on throw', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const entry = join(tmp, 'entry.mjs');
    const local = join(tmp, 'local.cjs');
    fs.writeFileSync(entry, 'export {};\n');
    fs.writeFileSync(local, 'module.exports = 42;\n');
    const out = runScenario('require', tmp);
    const meta = JSON.parse(fs.readFileSync(join(tmp, 'req-meta.json'), 'utf8')) as { missingCode: string | null };
    expect(meta.missingCode).toBe('MODULE_NOT_FOUND');
    expect(out.resolutions).toEqual([
      {
        importer: fs.realpathSync.native(entry),
        specifier: './local.cjs',
        target: fs.realpathSync.native(local),
        via: 'require',
      },
      {
        importer: fs.realpathSync.native(entry),
        specifier: './missing.cjs',
        target: null,
        via: 'require',
      },
    ]);
  });

  it('reading through a symlink keeps link path and realpath target', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const realDir = join(tmp, 'real');
    const linkDir = join(tmp, 'link');
    fs.mkdirSync(realDir);
    fs.writeFileSync(join(realDir, 'f.txt'), 'sym');
    fs.symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    const out = runScenario('symlink', tmp);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.path).toBe(join(linkDir, 'f.txt'));
    expect(out.files[0]!.real).toBe(join(fs.realpathSync.native(realDir), 'f.txt'));
  });

  it('paths given as Buffer or URL give the same events as string', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const f = join(tmp, 'f.txt');
    fs.writeFileSync(f, 'forms');
    const out = runScenario('path-forms', tmp);
    expect(out.files).toHaveLength(3);
    expect(out.files.map((e) => [e.op, e.path, e.real, e.found])).toEqual([
      ['read', f, fs.realpathSync.native(f), 'file'],
      ['read', f, fs.realpathSync.native(f), 'file'],
      ['read', f, fs.realpathSync.native(f), 'file'],
    ]);
  });

  it('preserves native realpath, promisify(exists), fs.promises identity, ESM named import, error fields and callback once', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const data = join(tmp, 'data.txt');
    fs.writeFileSync(data, 'esm');
    fs.writeFileSync(join(tmp, 'esm-reader.mjs'), `import { readFileSync } from 'node:fs';\nreadFileSync(${JSON.stringify(data)}, 'utf8');\n`);

    const out = runScenario('preservation', tmp);
    const meta = JSON.parse(fs.readFileSync(join(tmp, 'pres-meta.json'), 'utf8')) as {
      hasNativeRealpath: boolean;
      existsPromisified: boolean;
      existsCustomName: string;
      existsCustomLength: number;
      execCustomName: string;
      execFileCustomName: string;
      fhKeys: string[];
      fhReadFileName: string;
      samePromises: boolean;
      syncErr: { code: string | null; path: string | null };
      cbCount: number;
      cbCode: string | null;
    };

    const missing = join(tmp, 'does-not-exist.txt');
    const unhooked = spawnSync(
      process.execPath,
      [
        '-e',
        `const fs=require('node:fs');let syncErr={};try{fs.readFileSync(${JSON.stringify(missing)})}catch(e){syncErr={code:e.code,path:e.path}}fs.promises.open(${JSON.stringify(data)},'r').then(async fh=>{const fhKeys=Object.keys(fh).sort();await fh.close();console.log(JSON.stringify({syncErr,fhKeys}))})`,
      ],
      { env: cleanEnv(), encoding: 'utf8' },
    );
    const unhookedInfo = JSON.parse(unhooked.stdout) as { syncErr: { code: string; path: string }; fhKeys: string[] };

    expect(meta.hasNativeRealpath).toBe(true);
    expect(meta.existsPromisified).toBe(false);
    expect(meta.existsCustomName).toBe('exists');
    expect(meta.existsCustomLength).toBe(1);
    expect(meta.execCustomName).toBe('exec');
    expect(meta.execFileCustomName).toBe('execFile');
    expect(meta.fhKeys).toEqual(unhookedInfo.fhKeys);
    expect(meta.fhReadFileName).toBe('readFile');
    expect(meta.samePromises).toBe(true);
    expect(meta.syncErr).toEqual(unhookedInfo.syncErr);
    expect(meta.cbCount).toBe(1);
    expect(meta.cbCode).toBe(unhookedInfo.syncErr.code);
    expect(out.files.some((e) => e.op === 'read' && e.real === fs.realpathSync.native(data))).toBe(true);
    expect(out.files.some((e) => e.op === 'stat' && e.found === null && e.real === join(fs.realpathSync.native(tmp), 'does-not-exist.txt'))).toBe(true);
  });

  it('installHooks is idempotent per thread and a read logs once', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const f = join(tmp, 'f.txt');
    fs.writeFileSync(f, 'once');
    const out = runScenario('idempotent', tmp);
    const meta = JSON.parse(fs.readFileSync(join(tmp, 'idemp-meta.json'), 'utf8')) as {
      sameRef: boolean;
      worker1: string;
      worker2: string;
    };
    expect(meta.sameRef).toBe(true);
    expect(meta.worker1).toBe(meta.worker2);
    expect(out.files).toHaveLength(1);
  });

  it('cpSync logs exactly the walk events without internal calls', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const src = join(tmp, 'src');
    fs.mkdirSync(src);
    fs.writeFileSync(join(src, 'a.txt'), 'a');
    fs.writeFileSync(join(src, 'b.txt'), 'b');
    const out = runScenario('cp', tmp);
    expect(out.files).toHaveLength(4);
    expect(out.files.map((e) => e.op)).toEqual(['list', 'read', 'read', 'write']);
  });

  it('trackEnv records get and has keys while coercing assigned numbers and passing them to children', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const out = runScenario('track-env', tmp);
    const meta = JSON.parse(fs.readFileSync(join(tmp, 'env-meta.json'), 'utf8')) as {
      nType: string;
      nVal: string;
      childN: string;
    };
    expect(out.envRead).toEqual(['BAR', 'FOO']);
    expect(meta.nType).toBe('string');
    expect(meta.nVal).toBe('1');
    expect(meta.childN).toBe('1');
  });

  it.runIf(process.platform === 'win32')('a path with a lower-case drive letter gives the same realpath', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const f = join(tmp, 'f.txt');
    fs.writeFileSync(f, 'drive');
    const out = runScenario('win-drive', tmp);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.real).toBe(fs.realpathSync.native(f));
  });

  it('hrtime timestamps compare cleanly across forked processes', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    fs.writeFileSync(join(tmp, 'clock.txt'), 'tick');
    const results = JSON.parse(runChild('clock', tmp)) as { before: number; after: number; t: number }[];
    expect(results).toHaveLength(20);
    for (const r of results) {
      expect(r.t).toBeGreaterThanOrEqual(r.before);
      expect(r.t).toBeLessThanOrEqual(r.after);
    }
  });

  it('main role passes command string for execSync and module path for fork to allowedChild', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const mod = join(tmp, 'fork-target.mjs');
    fs.writeFileSync(mod, 'export {};\n');
    const result = JSON.parse(runChild('main-children', tmp)) as {
      calls: { file: string; args: readonly string[] }[];
      captured: Captured;
    };
    expect(result.calls).toEqual([
      { file: 'node -e 0', args: [] },
      { file: mod, args: ['x'] },
    ]);
    expect(result.captured.children).toEqual([
      { command: 'node', allowed: false },
      { command: 'node', allowed: false },
    ]);
  });

  it('handles truncate, unlink, rm force miss, FileHandle, createWriteStream a-mode, copyFileSync, linkSync and symlinkSync', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const trunc = join(tmp, 'trunc.txt');
    const gone = join(tmp, 'gone.txt');
    const fhFile = join(tmp, 'fh.txt');
    const wsFile = join(tmp, 'ws.txt');
    const symTarget = join(tmp, 'symtarget');
    fs.writeFileSync(trunc, '123456');
    fs.writeFileSync(gone, 'bye');
    fs.writeFileSync(fhFile, 'handle');
    fs.writeFileSync(wsFile, 'seed');
    fs.mkdirSync(symTarget);
    const realGone = fs.realpathSync.native(gone);
    const realFh = fs.realpathSync.native(fhFile);
    const realWs = fs.realpathSync.native(wsFile);
    const realSymDir = join(fs.realpathSync.native(tmp), 'symdir');
    const out = runScenario('extra-ops', tmp);
    expect(out.files.map((e) => [e.op, e.real, e.found])).toEqual([
      ['read', fs.realpathSync.native(trunc), 'file'],
      ['write', fs.realpathSync.native(trunc), 'file'],
      ['stat', fs.realpathSync.native(trunc), 'file'],
      ['write', fs.realpathSync.native(trunc), 'file'],
      ['remove', realGone, null],
      ['write', realFh, 'file'],
      ['write', realFh, 'file'],
      ['read', realFh, 'file'],
      ['write', realFh, 'file'],
      ['read', realWs, 'file'],
      ['write', realWs, 'file'],
      ['read', realFh, 'file'],
      ['write', fs.realpathSync.native(join(tmp, 'copied.txt')), 'file'],
      ['read', realFh, 'file'],
      ['write', fs.realpathSync.native(join(tmp, 'linked.txt')), 'file'],
      ['write', realSymDir, 'dir'],
    ]);
  });

  it('async fs.promises.cp and globSync log without leaking internal Node fs calls', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const src = join(tmp, 'src');
    const sub = join(src, 'sub');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(join(src, 'a.txt'), 'a');
    fs.writeFileSync(join(sub, 'b.txt'), 'b');
    const out = runScenario('async-cp-glob', tmp);
    const realSrc = fs.realpathSync.native(src);
    const realSub = fs.realpathSync.native(sub);
    const realDst = fs.realpathSync.native(join(tmp, 'dst'));
    expect(out.files.map((e) => [e.op, e.real])).toEqual([
      ['list', realSrc],
      ['read', join(realSrc, 'a.txt')],
      ['list', realSub],
      ['read', join(realSub, 'b.txt')],
      ['write', realDst],
      ['list', realSrc],
      ['list', realSub],
      ['stat', join(realSrc, 'a.txt')],
      ['stat', join(realSub, 'b.txt')],
    ]);
  });

  it('logs reads inside createReadStream, createWriteStream, FileHandle stream/readLines handlers', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    for (const name of ['crs.txt', 'a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt', 'f.txt', 'g.txt', 'h.txt']) {
      fs.writeFileSync(join(tmp, name), name);
    }
    const out = runScenario('stream-handlers', tmp);
    const reads = out.files.filter((e) => e.op === 'read').map((e) => e.real);
    for (const name of ['crs.txt', 'a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt', 'f.txt', 'g.txt', 'h.txt']) {
      expect(reads).toContain(fs.realpathSync.native(join(tmp, name)));
    }
    expect(out.files.some((e) => e.op === 'write' && e.real === fs.realpathSync.native(join(tmp, 'out.txt')))).toBe(true);
  });

  it('logs reads inside spawn, exec and Worker event handlers', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    for (const name of ['b.txt', 'c.txt', 'd.txt']) {
      fs.writeFileSync(join(tmp, name), name);
    }
    const out = runScenario('spawn-worker-handlers', tmp);
    const reads = out.files.filter((e) => e.op === 'read').map((e) => e.real);
    expect(reads).toContain(fs.realpathSync.native(join(tmp, 'b.txt')));
    expect(reads).toContain(fs.realpathSync.native(join(tmp, 'c.txt')));
    expect(reads).toContain(fs.realpathSync.native(join(tmp, 'd.txt')));
  });

  it('main role logs reads in a forked child async message handler', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const out = runScenario('main-rpc', tmp);
    const reads = out.files.filter((e) => e.op === 'read').map((e) => e.real);
    expect(reads).toContain(fs.realpathSync.native(join(tmp, 'mod.ts')));
  });

  it('logs reads inside cp filter and glob exclude user callbacks', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const src = join(tmp, 'src');
    fs.mkdirSync(src);
    fs.writeFileSync(join(src, 'item.txt'), 'item');
    for (const name of ['f1.txt', 'f2.txt', 'f3.txt', 'f4.txt', 'f5.txt']) {
      fs.writeFileSync(join(tmp, name), name);
    }
    const out = runScenario('user-callbacks', tmp);
    const reads = out.files.filter((e) => e.op === 'read').map((e) => e.real);
    for (const name of ['f1.txt', 'f2.txt', 'f3.txt', 'f4.txt', 'f5.txt']) {
      expect(reads).toContain(fs.realpathSync.native(join(tmp, name)));
    }
  });

  it('promisify(execFile) and promisify(exec) log children and pass expected arguments to allowedChild', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const workerOut = runScenario('promisify-children', tmp);
    expect(workerOut.children).toEqual([
      { command: 'node', allowed: false },
      { command: 'node', allowed: false },
    ]);

    const mainResult = JSON.parse(runChild('main-promisify-children', tmp)) as {
      calls: { file: string; args: readonly string[] }[];
      captured: Captured;
    };
    expect(mainResult.calls).toEqual([
      { file: 'node -e 0', args: [] },
      { file: process.execPath, args: ['-e', '0'] },
    ]);
    expect(mainResult.captured.children).toEqual([
      { command: 'node', allowed: false },
      { command: 'node', allowed: false },
    ]);
  });

  it('logs missing glob prefixes, non-magic glob stat, recursive opendir, and openAsBlob', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const tree = join(tmp, 'tree');
    const sub = join(tree, 'sub');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(join(sub, 'leaf.txt'), 'leaf');
    const blobFile = join(tmp, 'blob.txt');
    fs.writeFileSync(blobFile, 'blob');
    const realTmp = fs.realpathSync.native(tmp);
    const realTree = fs.realpathSync.native(tree);
    const realSub = fs.realpathSync.native(sub);

    const out = runScenario('glob-missing-and-opendir-blob', tmp);
    expect(out.files).toContainEqual(
      expect.objectContaining({ op: 'list', real: join(realTmp, 'missing'), found: null }),
    );
    expect(out.files).toContainEqual(
      expect.objectContaining({ op: 'list', real: join(realTmp, 'config.local.json'), found: null }),
    );
    expect(out.files).toContainEqual(
      expect.objectContaining({ op: 'stat', real: join(realTmp, 'config.local.json'), found: null }),
    );
    const listReals = out.files.filter((e) => e.op === 'list').map((e) => e.real);
    expect(listReals.filter((r) => r === realTree)).toHaveLength(3);
    expect(listReals.filter((r) => r === realSub)).toHaveLength(3);
    expect(out.files).toContainEqual(
      expect.objectContaining({ op: 'read', real: fs.realpathSync.native(blobFile), found: 'file' }),
    );
  });

  it('logs recursive readdir, FileHandle reads/stat, lstat, access, realpath, readlink, and rm/rmdir', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const tree = join(tmp, 'tree');
    const sub = join(tree, 'sub');
    fs.mkdirSync(sub, { recursive: true });
    const fhFile = join(tmp, 'fh.txt');
    fs.writeFileSync(fhFile, 'handle');
    const sym = join(tmp, 'sym');
    fs.symlinkSync(tree, sym, process.platform === 'win32' ? 'junction' : 'dir');
    const toRm = join(tmp, 'to-rm.txt');
    fs.writeFileSync(toRm, 'rm');
    const toRmdir = join(tmp, 'to-rmdir');
    fs.mkdirSync(toRmdir);

    const realTree = fs.realpathSync.native(tree);
    const realSub = fs.realpathSync.native(sub);
    const realFh = fs.realpathSync.native(fhFile);
    const realRm = fs.realpathSync.native(toRm);
    const realRmdir = fs.realpathSync.native(toRmdir);

    const out = runScenario('note6-extra-ops', tmp);
    const ops = out.files.map((e) => [e.op, e.real, e.found]);
    expect(ops).toContainEqual(['list', realTree, 'dir']);
    expect(ops).toContainEqual(['list', realSub, 'dir']);
    expect(ops.filter(([op, real]) => op === 'read' && real === realFh).length).toBeGreaterThanOrEqual(4);
    expect(ops.filter(([op, real]) => op === 'stat' && real === realFh).length).toBeGreaterThanOrEqual(1);
    expect(ops.filter(([op, real]) => op === 'stat' && real === realTree).length).toBeGreaterThanOrEqual(4);
    expect(ops).toContainEqual(['remove', realRm, null]);
    expect(ops).toContainEqual(['remove', realRmdir, null]);
  });

  it('symlinkSync, renameSync onto link, and cpSync symlink writes give the entry own location as real', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const target = join(tmp, 'target');
    fs.mkdirSync(target);
    fs.writeFileSync(join(target, 'one.txt'), 'one');
    const realTmp = fs.realpathSync.native(tmp);
    const realTarget = fs.realpathSync.native(target);

    const out = runScenario('symlink-entry-real', tmp);
    const writes = out.files.filter((e) => e.op === 'write').map((e) => e.real);
    expect(writes).toContain(join(realTmp, 'link'));
    expect(writes).toContain(join(realTmp, 'renamed'));
    if (process.platform !== 'win32') {
      expect(writes).toContain(join(realTmp, 'copied'));
    }
    expect(writes).not.toContain(realTarget);
    expect(out.files).toContainEqual(
      expect.objectContaining({ op: 'read', real: join(realTarget, 'one.txt'), found: 'file' }),
    );
  });

  it('sync errors keep calling function frames within Error.stackTraceLimit = 10', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const res = JSON.parse(runChild('sync-error-stack', tmp)) as { stack: string };
    expect(res.stack).toContain('readMissingFromCaller');
    expect(res.stack).toContain('outerCaller');
    const hookFrames = res.stack.split('\n').filter((line) => line.includes('hooks.ts'));
    expect(hookFrames.length).toBeLessThanOrEqual(2);
    expect(res.stack).not.toContain('AsyncLocalStorage.run');
  });

  it.runIf(process.platform === 'win32')('logs no event for paths that cannot exist on Windows (DECISIONS 66 item 14)', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const okFile = join(tmp, 'ok.txt');
    fs.writeFileSync(okFile, 'ok');
    const realTmp = fs.realpathSync.native(tmp);
    const realOk = fs.realpathSync.native(okFile);
    const out = runScenario('win-invalid-paths', tmp);
    expect(out.files.map((e) => [e.op, e.real, e.found])).toEqual([
      ['stat', join(realTmp, 'foo:bar'), null],
      ['stat', realOk, 'file'],
      ['read', realOk, 'file'],
    ]);
  });

  it.runIf(process.platform === 'win32')('logs a read of an NTFS ::$DATA stream with realpath of the file', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const aFile = join(tmp, 'a.txt');
    fs.writeFileSync(aFile, 'stream');
    const realA = fs.realpathSync.native(aFile);
    const out = runScenario('win-ntfs-data-stream', tmp);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]).toMatchObject({
      op: 'read',
      path: join(tmp, 'a.txt::$DATA'),
      real: realA,
      found: 'file',
    });
  });

  it.runIf(process.platform === 'win32')('logs a list for readdir of an NTFS ::$INDEX_ALLOCATION stream', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const dDir = join(tmp, 'd');
    fs.mkdirSync(dDir);
    fs.writeFileSync(join(dDir, 'x.txt'), 'x');
    const realD = fs.realpathSync.native(dDir);
    const out = runScenario('win-ntfs-index-stream', tmp);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]).toMatchObject({
      op: 'list',
      path: join(tmp, 'd::$INDEX_ALLOCATION'),
      real: realD,
      found: 'dir',
      names: ['x.txt'],
    });
  });

  it.runIf(process.platform === 'win32')('logs no event for a stat under a colon-ending segment such as c:\\Users', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const out = runScenario('win-colon-end-stat', tmp);
    expect(out.files).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('keeps colon-containing path segments on non-Windows platforms', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    fs.mkdirSync(join(tmp, 'c:'));
    const out = runScenario('posix-colon-path', tmp);
    expect(out.files).toEqual([
      expect.objectContaining({
        op: 'stat',
        real: join(fs.realpathSync.native(tmp), 'c:', 'item.txt'),
        found: null,
      }),
    ]);
  });

  function setupCallerFixture(tmp: string): { readonly targetReal: string; readonly outsideReal: string; readonly writtenReal: string } {
    const repo = join(tmp, 'repo');
    fs.mkdirSync(join(repo, 'src'), { recursive: true });
    fs.mkdirSync(join(repo, 'node_modules', 'vite'), { recursive: true });
    fs.mkdirSync(join(repo, 'node_modules', 'vitest'), { recursive: true });
    fs.mkdirSync(join(repo, 'node_modules', 'vite-node'), { recursive: true });
    fs.mkdirSync(join(repo, 'node_modules', '.pnpm', 'vitest@1.0.0', 'node_modules', 'vitest'), { recursive: true });
    fs.mkdirSync(join(repo, 'node_modules', '.vite-temp'), { recursive: true });

    const target = join(repo, 'src', 'mod.js');
    const outside = join(tmp, 'outside.js');
    fs.writeFileSync(target, 'export const mod = 1;\n');
    fs.writeFileSync(outside, 'export const out = 1;\n');

    fs.writeFileSync(
      join(repo, 'node_modules', 'vite', 'index.cjs'),
      [
        "const fs = require('node:fs');",
        "const vm = require('node:vm');",
        'function loadAndTransform(p) { return fs.readFileSync(p, "utf8"); }',
        'function otherRead(p) { return fs.readFileSync(p, "utf8"); }',
        'function viteStat(p) { return fs.statSync(p); }',
        'function viteStatViaArrayMap(p) { return [p].map((x) => fs.statSync(x)); }',
        'function viteWrite(p) { fs.writeFileSync(p, "written"); }',
        'function evalCalls(p) {',
        '  function loadAndTransformEval() {',
        '    eval("fs.readFileSync(" + JSON.stringify(p) + ", \\"utf8\\")");',
        '    eval("fs.statSync(" + JSON.stringify(p) + ")");',
        '  }',
        '  loadAndTransformEval();',
        '  (new Function("fs", "p", "return fs.readFileSync(p, \\"utf8\\")"))(fs, p);',
        '  (new Function("fs", "p", "return fs.statSync(p)"))(fs, p);',
        '  vm.runInNewContext("fs.readFileSync(p, \\"utf8\\"); fs.statSync(p);", { fs, p });',
        '}',
        'module.exports = { loadAndTransformRead: loadAndTransform, otherRead, viteStat, viteStatViaArrayMap, viteWrite, evalCalls };',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      join(repo, 'node_modules', 'vitest', 'index.cjs'),
      [
        "const fs = require('node:fs');",
        'exports.vitestRead = (p) => fs.readFileSync(p, "utf8");',
        'exports.vitestStat = (p) => fs.statSync(p);',
        'exports.vitestStatViaMapBuiltin = (p) => [p].map(fs.existsSync);',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      join(repo, 'node_modules', 'vite-node', 'index.cjs'),
      [
        "const fs = require('node:fs');",
        'exports.viteNodeRead = (p) => fs.readFileSync(p, "utf8");',
        'exports.viteNodeStat = (p) => fs.statSync(p);',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      join(repo, 'node_modules', '.pnpm', 'vitest@1.0.0', 'node_modules', 'vitest', 'index.cjs'),
      [
        "const fs = require('node:fs');",
        'exports.pnpmVitestRead = (p) => fs.readFileSync(p, "utf8");',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      join(repo, 'node_modules', '.vite-temp', 'bundled.mjs'),
      [
        "import fs from 'node:fs';",
        'export function runBundled(p) { fs.readFileSync(p, "utf8"); fs.statSync(p); }',
        '',
      ].join('\n'),
    );
    const userPkgDir = join(repo, 'user-pkg');
    fs.mkdirSync(userPkgDir, { recursive: true });
    fs.writeFileSync(
      join(userPkgDir, 'index.cjs'),
      [
        "const fs = require('node:fs');",
        'exports.fakeStat = (p) => fs.statSync(p);',
        '',
      ].join('\n'),
    );
    fs.symlinkSync(
      userPkgDir,
      join(repo, 'node_modules', 'fake-vite-link'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    return {
      targetReal: fs.realpathSync.native(target),
      outsideReal: fs.realpathSync.native(outside),
      writtenReal: join(fs.realpathSync.native(join(repo, 'src')), 'written.txt'),
    };
  }

  it('marks main-process runner reads and stats with by: "runner" according to the direct caller', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const { targetReal, outsideReal, writtenReal } = setupCallerFixture(tmp);
    const out = runScenario('main-caller-kinds', tmp, 'vite-node-stats');

    // Exact expected event sequence on targetReal, outsideReal, and writtenReal.
    expect(out.files.map((e) => [e.op, e.real, e.by ?? null])).toEqual([
      ['read', targetReal, 'runner'],     // vite loadAndTransform, after its `load`
      ['read', targetReal, null],         // vite loadAndTransform of a server nothing wrapped
      ['read', targetReal, null],         // vite otherRead
      ['stat', targetReal, 'runner'],     // vite viteStat
      ['stat', targetReal, 'runner'],     // vite [p].map((x) => fs.statSync(x))
      ['write', writtenReal, null],       // vite write never marked
      ['read', targetReal, null],         // eval read
      ['stat', targetReal, null],         // eval stat
      ['read', targetReal, null],         // new Function read
      ['stat', targetReal, null],         // new Function stat
      ['read', targetReal, null],         // vm read
      ['stat', targetReal, null],         // vm stat
      ['read', targetReal, 'runner'],     // vitest read
      ['stat', targetReal, 'runner'],     // vitest stat
      ['stat', targetReal, 'runner'],     // vitest [p].map(fs.existsSync)
      ['read', outsideReal, null],        // vitest read outside root -> skipped caller lookup
      ['read', targetReal, null],         // vite-node read: a plugin can run a server of its own
      ['stat', targetReal, 'runner'],     // vite-node stat, on Vitest 3
      ['read', targetReal, 'runner'],     // pnpm vitest read (last node_modules/)
      ['read', targetReal, null],         // node_modules/.vite-temp/ read -> user code
      ['stat', targetReal, null],         // node_modules/.vite-temp/ stat -> user code
      ['stat', targetReal, null],         // symlinked fake package -> user code
      ['read', targetReal, null],         // user direct read
      ['stat', targetReal, null],         // user [p].map(stat)
    ]);
  });

  it('gives no vite-node call the mark on Vitest 4 and later', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    setupCallerFixture(tmp);
    const marks = (args: string[]): (string | null)[] => runScenario('main-caller-kinds', tmp, ...args).files.map((e) => e.by ?? null);
    const stats = marks(['vite-node-stats']);
    const without = marks([]);
    // Only the one vite-node stat differs.
    expect(without.filter((by, i) => by !== stats[i])).toEqual([null]);
  });

  it('never sets by: "runner" in worker role even for runner callers', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    setupCallerFixture(tmp);
    const out = runScenario('worker-caller-kinds', tmp);
    expect(out.files.length).toBeGreaterThan(0);
    expect(out.files.every((e) => e.by === undefined)).toBe(true);
  });

  it('captures call sites without running replaced Error.prepareStackTrace and restores it on success and throw', { timeout: 120_000 }, () => {
    const tmp = makeTmp();
    const { targetReal } = setupCallerFixture(tmp);
    const res = JSON.parse(runChild('main-prepare-stack-trace', tmp)) as {
      captured: Captured;
      afterNormalCapture: { samePrepare: boolean; limit: number };
      afterThrowCapture: { samePrepare: boolean; limit: number };
      formattedStack: string;
      formattedAfterRead: string;
    };

    expect(res.afterNormalCapture).toEqual({ samePrepare: true, limit: 17 });
    expect(res.afterThrowCapture).toEqual({ samePrepare: true, limit: 17 });
    expect(res.formattedStack).toMatch(/^CUSTOM:\d+$/);
    expect(res.formattedAfterRead).toBe(res.formattedStack);
    expect(res.captured.files.map((e) => [e.op, e.real, e.by ?? null])).toEqual([
      ['read', targetReal, 'runner'],
      ['read', targetReal, null],
      ['read', targetReal, null],
    ]);
  });
});
