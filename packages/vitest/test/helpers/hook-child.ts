import { exec, execFile, execSync, fork, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import util from 'node:util';
import vm from 'node:vm';
import { Worker } from 'node:worker_threads';

import { installHooks, recorderState } from '../../src/hooks.ts';

const scenario = process.argv[2];
const tmp = process.argv[3];

if (scenario === undefined || tmp === undefined) {
  throw new Error('usage: hook-child.ts <scenario> <tmpDir>');
}

if (scenario === 'clock-worker') {
  installHooks({ role: 'worker', allowedChild: () => false });
  const target = join(tmp, 'clock.txt');
  process.on('message', (msg: unknown) => {
    if (msg === 'stop') {
      process.exit(0);
    }
    fs.readFileSync(target, 'utf8');
    process.send?.(recorderState()!.drain());
  });
} else if (scenario === 'clock') {
  const childUrl = import.meta.filename;
  const child = fork(childUrl, ['clock-worker', tmp], { stdio: 'ignore' });
  const results: { before: number; after: number; t: number }[] = [];
  for (let i = 0; i < 20; i++) {
    const before = Number(process.hrtime.bigint()) / 1e6;
    const drained = await new Promise<{ files: { op: string; t: number }[] }>((resolve, reject) => {
      child.once('message', (msg: { files: { op: string; t: number }[] }) => {
        resolve(msg);
      });
      child.once('error', reject);
      child.send('read');
    });
    const after = Number(process.hrtime.bigint()) / 1e6;
    const read = drained.files.find((e) => e.op === 'read');
    if (!read) {
      throw new Error(`missing read in round ${i}`);
    }
    results.push({ before, after, t: read.t });
  }
  child.send('stop');
  await new Promise<void>((resolve) => {
    child.once('exit', () => {
      resolve();
    });
  });
  process.stdout.write(JSON.stringify(results));
} else if (scenario === 'main-children') {
  const calls: { file: string; args: readonly string[] }[] = [];
  const state = installHooks({
    role: 'main',
    allowedChild: (file, args) => {
      calls.push({ file, args: [...args] });
      return false;
    },
  });
  execSync('node -e 0', { stdio: 'ignore' });
  const childMod = join(tmp, 'fork-target.mjs');
  await new Promise<void>((resolve, reject) => {
    const cp = fork(childMod, ['x'], { stdio: 'ignore' });
    cp.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`fork exited with ${code}`));
    });
    cp.once('error', reject);
  });
  process.stdout.write(JSON.stringify({ calls, captured: state.drain() }));
} else if (scenario === 'main-rpc') {
  const state = installHooks({ role: 'main', allowedChild: () => true });
  const childMod = join(tmp, 'rpc-child.mjs');
  const modTs = join(tmp, 'mod.ts');
  state.raw.writeFileSync(modTs, 'export {};\n');
  state.raw.writeFileSync(
    childMod,
    "process.send('fetchModule'); process.on('message', () => process.exit(0));\n",
  );
  state.drain();
  await new Promise<void>((resolve, reject) => {
    const cp = fork(childMod, { stdio: 'ignore' });
    cp.on('message', () => {
      void fs.promises.readFile(modTs, 'utf8').then(
        () => {
          cp.send('done');
        },
        reject,
      );
    });
    cp.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`rpc-child exited with ${code}`));
    });
    cp.once('error', reject);
  });
  process.stdout.write(JSON.stringify(state.drain()));
} else if (scenario === 'main-promisify-children') {
  const calls: { file: string; args: readonly string[] }[] = [];
  const state = installHooks({
    role: 'main',
    allowedChild: (file, args) => {
      calls.push({ file, args: [...args] });
      return false;
    },
  });
  await util.promisify(exec)('node -e 0');
  await util.promisify(execFile)(process.execPath, ['-e', '0']);
  process.stdout.write(JSON.stringify({ calls, captured: state.drain() }));
} else if (scenario === 'main-caller-kinds' || scenario === 'worker-caller-kinds') {
  const role = scenario === 'main-caller-kinds' ? 'main' : 'worker';
  const repoRoot = join(tmp, 'repo');
  const viteNodeStats = process.argv[4] === 'vite-node-stats';
  const state = installHooks({ role, allowedChild: () => true, root: repoRoot, viteNodeStats });
  const target = join(repoRoot, 'src', 'mod.js');
  const outsideTarget = join(tmp, 'outside.js');

  const req = createRequire(join(repoRoot, 'entry.cjs'));
  const viteMod = req('./node_modules/vite/index.cjs') as {
    loadAndTransformRead: (p: string) => string;
    otherRead: (p: string) => string;
    viteStat: (p: string) => unknown;
    viteStatViaArrayMap: (p: string) => unknown;
    viteWrite: (p: string) => void;
    evalCalls: (p: string) => void;
  };
  const vitestMod = req('./node_modules/vitest/index.cjs') as {
    vitestRead: (p: string) => string;
    vitestStat: (p: string) => unknown;
    vitestStatViaMapBuiltin: (p: string) => unknown;
  };
  const viteNodeMod = req('./node_modules/vite-node/index.cjs') as {
    viteNodeRead: (p: string) => string;
    viteNodeStat: (p: string) => unknown;
  };
  const pnpmVitestMod = req('./node_modules/.pnpm/vitest@1.0.0/node_modules/vitest/index.cjs') as {
    pnpmVitestRead: (p: string) => string;
  };
  const viteTempMod = (await import(pathToFileURL(join(repoRoot, 'node_modules', '.vite-temp', 'bundled.mjs')).href)) as {
    runBundled: (p: string) => void;
  };
  const fakeLinkMod = req('./node_modules/fake-vite-link/index.cjs') as {
    fakeStat: (p: string) => unknown;
  };
  state.drain();

  state.expectLoadRead(target);
  viteMod.loadAndTransformRead(target);
  // The token is used up: a second read is no server's that the recorder wrapped.
  viteMod.loadAndTransformRead(target);
  viteMod.otherRead(target);
  viteMod.viteStat(target);
  viteMod.viteStatViaArrayMap(target);
  viteMod.viteWrite(join(repoRoot, 'src', 'written.txt'));
  viteMod.evalCalls(target);

  vitestMod.vitestRead(target);
  vitestMod.vitestStat(target);
  vitestMod.vitestStatViaMapBuiltin(target);
  vitestMod.vitestRead(outsideTarget);

  viteNodeMod.viteNodeRead(target);
  viteNodeMod.viteNodeStat(target);

  pnpmVitestMod.pnpmVitestRead(target);
  viteTempMod.runBundled(target);
  fakeLinkMod.fakeStat(target);

  fs.readFileSync(target, 'utf8');
  [target].map((p) => fs.statSync(p));

  process.stdout.write(JSON.stringify(state.drain()));
} else if (scenario === 'main-prepare-stack-trace') {
  const repoRoot = join(tmp, 'repo');
  const state = installHooks({ role: 'main', allowedChild: () => true, root: repoRoot });
  const target = join(repoRoot, 'src', 'mod.js');
  const req = createRequire(join(repoRoot, 'entry.cjs'));
  const viteMod = req('./node_modules/vite/index.cjs') as {
    loadAndTransformRead: (p: string) => string;
  };
  state.drain();

  const customPrepare = (): string => {
    throw new Error('custom prepareStackTrace must not run during capture');
  };
  Error.prepareStackTrace = customPrepare;
  Error.stackTraceLimit = 17;

  state.expectLoadRead(target);
  viteMod.loadAndTransformRead(target);
  const afterNormalCapture = {
    samePrepare: Error.prepareStackTrace === customPrepare,
    limit: Error.stackTraceLimit,
  };

  const origCapture: unknown = Reflect.get(Error, 'captureStackTrace');
  Error.captureStackTrace = () => {
    throw new Error('capture failed');
  };
  let afterThrowCapture: { samePrepare: boolean; limit: number };
  try {
    viteMod.loadAndTransformRead(target);
  } finally {
    afterThrowCapture = {
      samePrepare: Reflect.get(Error, 'prepareStackTrace') === customPrepare,
      limit: Error.stackTraceLimit,
    };
    Reflect.set(Error, 'captureStackTrace', origCapture);
  }

  Error.prepareStackTrace = (_err, sites) => `CUSTOM:${sites.length}`;
  const formattedStack = new Error('probe').stack;
  fs.readFileSync(target, 'utf8');
  const formattedAfterRead = new Error('probe').stack;

  process.stdout.write(
    JSON.stringify({
      captured: state.drain(),
      afterNormalCapture,
      afterThrowCapture,
      formattedStack,
      formattedAfterRead,
    }),
  );
} else if (scenario === 'import-virtual') {
  // Scripts that say they are at an address no file can have, or at one that only another system can.
  const codes = async (): Promise<string[]> => {
    const found: string[] = [];
    for (const filename of ['file:///virtual/x.js', 'file://server/share/x.js', 'file:///C:/virtual/x.js']) {
      // On Linux Node 24 itself aborts when a script at an address with a host imports a package's name.
      const names = filename.startsWith('file:///') ? ['gone', '#gone', 'http://['] : [];
      for (const specifier of ['./gone.js', ...names]) {
        const script = new vm.Script(`import(${JSON.stringify(specifier)})`, {
          filename,
          importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
        });
        const imported = script.runInThisContext() as Promise<unknown>;
        found.push(await imported.then(() => 'found', (error: unknown) => (error as { code: string }).code));
      }
    }
    return found;
  };
  const before = await codes();
  installHooks({ role: 'worker', allowedChild: () => false });
  process.stdout.write(JSON.stringify([before, await codes()]));
} else {
  const state = installHooks({ role: 'worker', allowedChild: () => false });

  switch (scenario) {
    case 'read-forms': {
      const f = join(tmp, 'f.txt');
      fs.readFileSync(f, 'utf8');
      await fs.promises.readFile(f, 'utf8');
      await new Promise<void>((resolve, reject) => {
        fs.readFile(f, 'utf8', (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'exists-miss': {
      fs.existsSync(join(tmp, 'a', 'b', 'c'));
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'readdir': {
      fs.readdirSync(join(tmp, 'dir'));
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'write-new': {
      fs.writeFileSync(join(tmp, 'new.txt'), 'hello');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'append': {
      fs.appendFileSync(join(tmp, 'app.txt'), 'world');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'rename': {
      fs.renameSync(join(tmp, 'a.txt'), join(tmp, 'p.txt'));
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'mkdir': {
      const target = join(tmp, 'x', 'y', 'z');
      fs.mkdirSync(target, { recursive: true });
      fs.mkdirSync(target, { recursive: true });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'cp': {
      fs.cpSync(join(tmp, 'src'), join(tmp, 'dst'), { recursive: true });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'open-modes': {
      const fd1 = fs.openSync(join(tmp, 'p.txt'), 'r+');
      fs.closeSync(fd1);
      const fd2 = fs.openSync(join(tmp, 'q.txt'), 'r');
      fs.closeSync(fd2);
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'children': {
      spawnSync(process.execPath, ['-e', '0'], { stdio: 'ignore' });
      const w = new Worker('setTimeout(() => {}, 0)', { eval: true });
      await new Promise<void>((resolve, reject) => {
        w.once('exit', () => {
          resolve();
        });
        w.once('error', reject);
      });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'require': {
      const req = createRequire(join(tmp, 'entry.mjs'));
      req('./local.cjs');
      let missingCode: string | null = null;
      try {
        req('./missing.cjs');
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
          missingCode = err.code;
        }
      }
      state.raw.writeFileSync(join(tmp, 'req-meta.json'), JSON.stringify({ missingCode }));
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'symlink': {
      fs.readFileSync(join(tmp, 'link', 'f.txt'), 'utf8');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'path-forms': {
      const p = join(tmp, 'f.txt');
      fs.readFileSync(p, 'utf8');
      fs.readFileSync(Buffer.from(p, 'utf8'), 'utf8');
      fs.readFileSync(pathToFileURL(p), 'utf8');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'preservation': {
      const req = createRequire(import.meta.url);
      const cpMod = req('node:child_process') as typeof import('node:child_process');
      const missing = join(tmp, 'does-not-exist.txt');
      const hasNativeRealpath = typeof fs.realpathSync.native === 'function';
      const existsFn = Reflect.get(fs, 'exists') as (path: string, cb: (exists: boolean) => void) => void;
      const promisifiedExists = util.promisify(existsFn) as unknown as ((path: string) => Promise<boolean>) & {
        readonly name: string;
        readonly length: number;
      };
      const existsPromisified = await promisifiedExists(missing);
      const execCustom = Reflect.get(cpMod.exec, util.promisify.custom) as { readonly name: string; readonly length: number };
      const execFileCustom = Reflect.get(cpMod.execFile, util.promisify.custom) as { readonly name: string; readonly length: number };
      const samePromises = fs.promises === req('node:fs/promises');
      await import(pathToFileURL(join(tmp, 'esm-reader.mjs')).href);

      const fh = await fs.promises.open(join(tmp, 'data.txt'), 'r');
      const fhKeys = Object.keys(fh).sort();
      const fhReadFileName = fh.readFile.name;
      await fh.close();

      let syncErr: { code: string | null; path: string | null } = { code: null, path: null };
      try {
        fs.readFileSync(missing);
      } catch (err: unknown) {
        if (err && typeof err === 'object') {
          const e = err as { code?: unknown; path?: unknown };
          syncErr = {
            code: typeof e.code === 'string' ? e.code : null,
            path: typeof e.path === 'string' ? e.path : null,
          };
        }
      }

      let cbCount = 0;
      let cbCode: string | null = null;
      await new Promise<void>((resolve) => {
        fs.readFile(missing, (err) => {
          cbCount++;
          if (err && 'code' in err && typeof err.code === 'string') {
            cbCode = err.code;
          }
          resolve();
        });
      });

      state.raw.writeFileSync(
        join(tmp, 'pres-meta.json'),
        JSON.stringify({
          hasNativeRealpath,
          existsPromisified,
          existsCustomName: promisifiedExists.name,
          existsCustomLength: promisifiedExists.length,
          execCustomName: execCustom.name,
          execFileCustomName: execFileCustom.name,
          fhKeys,
          fhReadFileName,
          samePromises,
          syncErr,
          cbCount,
          cbCode,
        }),
      );
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'idempotent': {
      const second = installHooks({ role: 'worker', allowedChild: () => false });
      fs.readFileSync(join(tmp, 'f.txt'), 'utf8');
      state.raw.writeFileSync(
        join(tmp, 'idemp-meta.json'),
        JSON.stringify({ sameRef: state === second, worker1: state.worker, worker2: second.worker }),
      );
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'track-env': {
      state.trackEnv();
      const readFoo = process.env['FOO'];
      const hasBar = 'BAR' in process.env;
      if (readFoo !== undefined && !hasBar) {
        throw new Error('unreachable');
      }
      const capturedBeforeRead = state.drain();
      Reflect.set(process.env, 'N', 1);
      const nVal = process.env['N'];
      const childOut = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.env.N))'], {
        encoding: 'utf8',
      });
      state.raw.writeFileSync(
        join(tmp, 'env-meta.json'),
        JSON.stringify({ nType: typeof nVal, nVal, childN: childOut.stdout }),
      );
      process.stdout.write(JSON.stringify(capturedBeforeRead));
      break;
    }

    case 'win-drive': {
      const target = join(tmp, 'f.txt');
      const lower = target[0]!.toLowerCase() + target.slice(1);
      fs.readFileSync(lower, 'utf8');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'extra-ops': {
      // Truncate >0 vs 0, unlink, rm(force on missing), FileHandle, createWriteStream
      const f = join(tmp, 'trunc.txt');
      fs.truncateSync(f, 3);
      fs.truncateSync(f, 0);
      fs.unlinkSync(join(tmp, 'gone.txt'));
      fs.rmSync(join(tmp, 'never-existed.txt'), { force: true });
      const fh = await fs.promises.open(join(tmp, 'fh.txt'), 'w+');
      await fh.writeFile('abc');
      await fh.truncate(2);
      await fh.close();
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(join(tmp, 'ws.txt'), { flags: 'a' });
        ws.once('error', reject);
        ws.once('close', resolve);
        ws.end('written');
      });
      fs.copyFileSync(join(tmp, 'fh.txt'), join(tmp, 'copied.txt'));
      fs.linkSync(join(tmp, 'fh.txt'), join(tmp, 'linked.txt'));
      fs.symlinkSync(join(tmp, 'symtarget'), join(tmp, 'symdir'), process.platform === 'win32' ? 'junction' : 'dir');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'async-cp-glob': {
      await fs.promises.cp(join(tmp, 'src'), join(tmp, 'dst'), { recursive: true });
      const globSyncFn = Reflect.get(fs, 'globSync') as ((pattern: string) => string[]) | undefined;
      if (typeof globSyncFn === 'function') {
        globSyncFn(`${join(tmp, 'src').replaceAll('\\', '/')}/**/*.txt`);
      }
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'stream-handlers': {
      await new Promise<void>((resolve, reject) => {
        const s = fs.createReadStream(join(tmp, 'crs.txt'));
        s.on('data', () => {
          fs.readFileSync(join(tmp, 'b.txt'), 'utf8');
        });
        s.on('end', () => {
          fs.readFileSync(join(tmp, 'c.txt'), 'utf8');
        });
        s.on('close', () => {
          fs.readFileSync(join(tmp, 'd.txt'), 'utf8');
          resolve();
        });
        s.on('error', reject);
      });
      await new Promise<void>((resolve, reject) => {
        const w = fs.createWriteStream(join(tmp, 'out.txt'));
        w.on('finish', () => {
          fs.readFileSync(join(tmp, 'e.txt'), 'utf8');
        });
        w.on('close', () => {
          resolve();
        });
        w.on('error', reject);
        w.end('ok');
      });
      const fh = await fs.promises.open(join(tmp, 'a.txt'));
      await new Promise<void>((resolve, reject) => {
        const s = fh.createReadStream();
        s.on('data', () => {
          fs.readFileSync(join(tmp, 'f.txt'), 'utf8');
        });
        s.on('close', () => {
          resolve();
        });
        s.on('error', reject);
      });
      const fh2 = await fs.promises.open(join(tmp, 'a.txt'));
      const rl = fh2.readLines();
      await new Promise<void>((resolve, reject) => {
        rl.on('line', () => {
          fs.readFileSync(join(tmp, 'g.txt'), 'utf8');
        });
        rl.on('close', () => {
          resolve();
        });
        rl.on('error', reject);
      });
      const fh3 = await fs.promises.open(join(tmp, 'a.txt'));
      const webStream = fh3.readableWebStream();
      const reader = webStream.getReader();
      await reader.read();
      fs.readFileSync(join(tmp, 'h.txt'), 'utf8');
      await reader.cancel();
      await fh3.close();
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'user-callbacks': {
      fs.cpSync(join(tmp, 'src'), join(tmp, 'dst1'), {
        recursive: true,
        filter: () => {
          fs.readFileSync(join(tmp, 'f1.txt'), 'utf8');
          return true;
        },
      });
      await fs.promises.cp(join(tmp, 'src'), join(tmp, 'dst2'), {
        recursive: true,
        filter: async () => {
          await Promise.resolve();
          fs.readFileSync(join(tmp, 'f2.txt'), 'utf8');
          return true;
        },
      });
      await new Promise<void>((resolve, reject) => {
        fs.cp(
          join(tmp, 'src'),
          join(tmp, 'dst3'),
          {
            recursive: true,
            filter: () => {
              fs.readFileSync(join(tmp, 'f3.txt'), 'utf8');
              return true;
            },
          },
          (err) => {
            if (err) reject(err);
            else resolve();
          },
        );
      });
      const globSyncFn = Reflect.get(fs, 'globSync') as
        | ((pattern: string, opts: { cwd: string; exclude: (name: string) => boolean }) => string[])
        | undefined;
      if (typeof globSyncFn === 'function') {
        globSyncFn('src/**/*.txt', {
          cwd: tmp,
          exclude: () => {
            fs.readFileSync(join(tmp, 'f4.txt'), 'utf8');
            return false;
          },
        });
      }
      const globPromisesFn = Reflect.get(fs.promises, 'glob') as
        | ((pattern: string, opts: { cwd: string; exclude: (name: string) => boolean }) => AsyncIterable<string>)
        | undefined;
      if (typeof globPromisesFn === 'function') {
        const entries: string[] = [];
        for await (const entry of globPromisesFn('src/**/*.txt', {
          cwd: tmp,
          exclude: () => {
            fs.readFileSync(join(tmp, 'f5.txt'), 'utf8');
            return false;
          },
        })) {
          entries.push(entry);
        }
      }
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'spawn-worker-handlers': {
      await new Promise<void>((resolve, reject) => {
        const cp = spawn(process.execPath, ['-e', '0']);
        cp.on('close', () => {
          fs.readFileSync(join(tmp, 'b.txt'), 'utf8');
          resolve();
        });
        cp.on('error', reject);
      });
      await new Promise<void>((resolve, reject) => {
        exec(`"${process.execPath}" -e 0`, () => {
          fs.readFileSync(join(tmp, 'c.txt'), 'utf8');
          resolve();
        }).on('error', reject);
      });
      await new Promise<void>((resolve, reject) => {
        const w = new Worker("require('node:worker_threads').parentPort.postMessage(1)", { eval: true });
        w.on('message', () => {
          fs.readFileSync(join(tmp, 'd.txt'), 'utf8');
        });
        w.on('exit', () => {
          resolve();
        });
        w.on('error', reject);
      });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'promisify-children': {
      await util.promisify(execFile)(process.execPath, ['-e', '0']);
      await util.promisify(exec)(`"${process.execPath}" -e 0`);
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'glob-missing-and-opendir-blob': {
      const globSyncFn = Reflect.get(fs, 'globSync') as ((pattern: string, opts: { cwd: string }) => string[]) | undefined;
      if (typeof globSyncFn === 'function') {
        globSyncFn('missing/**/*.txt', { cwd: tmp });
        globSyncFn('config.local.json', { cwd: tmp });
      }
      const dir1 = fs.opendirSync(join(tmp, 'tree'), { recursive: true });
      while (dir1.readSync() !== null) {
        // drain
      }
      dir1.closeSync();
      const dir2 = await fs.promises.opendir(join(tmp, 'tree'), { recursive: true });
      const dir2Names: string[] = [];
      for await (const entry of dir2) {
        dir2Names.push(entry.name);
      }
      await new Promise<void>((resolve, reject) => {
        fs.opendir(join(tmp, 'tree'), { recursive: true }, (err, dir3) => {
          if (err) {
            reject(err);
            return;
          }
          void dir3.close().then(resolve, reject);
        });
      });
      const openAsBlobFn = Reflect.get(fs, 'openAsBlob') as ((path: string) => Promise<Blob>) | undefined;
      if (typeof openAsBlobFn === 'function') {
        const blob = await openAsBlobFn(join(tmp, 'blob.txt'));
        await blob.text();
      }
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'note6-extra-ops': {
      fs.readdirSync(join(tmp, 'tree'), { recursive: true });
      const fh = await fs.promises.open(join(tmp, 'fh.txt'), 'r');
      await fh.readFile('utf8');
      await fh.read(Buffer.alloc(4), 0, 4, 0);
      await fh.readv([Buffer.alloc(2)], 0);
      await fh.stat();
      await fh.close();
      fs.lstatSync(join(tmp, 'sym'));
      fs.accessSync(join(tmp, 'fh.txt'));
      fs.realpathSync(join(tmp, 'sym'));
      fs.realpathSync.native(join(tmp, 'sym'));
      fs.readlinkSync(join(tmp, 'sym'));
      fs.rmSync(join(tmp, 'to-rm.txt'));
      fs.rmdirSync(join(tmp, 'to-rmdir'));
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'symlink-entry-real': {
      const target = join(tmp, 'target');
      const link = join(tmp, 'link');
      const renamed = join(tmp, 'renamed');
      fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
      fs.readFileSync(join(link, 'one.txt'), 'utf8');
      fs.renameSync(link, renamed);
      if (process.platform !== 'win32') {
        fs.cpSync(renamed, join(tmp, 'copied'), { recursive: true });
      }
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'sync-error-stack': {
      Error.stackTraceLimit = 10;
      const missing = join(tmp, 'missing-stack.txt');
      function readMissingFromCaller(): void {
        fs.readFileSync(missing);
      }
      function outerCaller(): void {
        readMissingFromCaller();
      }
      let stack = '';
      try {
        outerCaller();
      } catch (err: unknown) {
        if (err instanceof Error && typeof err.stack === 'string') {
          stack = err.stack;
        }
      }
      process.stdout.write(JSON.stringify({ stack }));
      break;
    }

    case 'win-invalid-paths': {
      fs.existsSync(join(tmp, 'c:', 'Users', 'x'));
      fs.statSync(join(tmp, 'foo:bar'), { throwIfNoEntry: false });
      fs.existsSync(join(tmp, 'bad<name>.txt'));
      fs.existsSync(join(tmp, 'bad"quote.txt'));
      fs.existsSync(join(tmp, 'bad|pipe.txt'));
      fs.existsSync(join(tmp, 'bad?q.txt'));
      fs.existsSync(join(tmp, 'bad*star.txt'));
      try {
        fs.readdirSync(join(tmp, 'c:'));
      } catch {
        // expected ENOENT/EINVAL
      }
      fs.existsSync(`\\\\?\\${join(tmp, 'ok.txt')}`);
      fs.readFileSync(join(tmp, 'ok.txt'), 'utf8');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'posix-colon-path': {
      fs.statSync(join(tmp, 'c:', 'item.txt'), { throwIfNoEntry: false });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'win-ntfs-data-stream': {
      fs.readFileSync(join(tmp, 'a.txt::$DATA'), 'utf8');
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'win-ntfs-index-stream': {
      fs.readdirSync(join(tmp, 'd::$INDEX_ALLOCATION'));
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    case 'win-colon-end-stat': {
      fs.statSync(join(tmp, 'c:', 'Users'), { throwIfNoEntry: false });
      process.stdout.write(JSON.stringify(state.drain()));
      break;
    }

    default:
      throw new Error(`unknown scenario: ${scenario}`);
  }
}
