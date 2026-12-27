import { createRequire, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const PRELOAD_SYM = Symbol.for('trommel.probe.preload');
const probeOut = process.env.PROBE_OUT;

if (probeOut && !globalThis[PRELOAD_SYM]) {
  const require = createRequire(import.meta.url);
  const fs = require('node:fs');
  const fsPromises = require('node:fs/promises');
  const childProcess = require('node:child_process');
  const util = require('node:util');
  const workerThreads = require('node:worker_threads');
  const Module = require('node:module');

  const rawMkdirSync = fs.mkdirSync;
  const rawWriteFileSync = fs.writeFileSync;

  const fsEvents = [];
  const children = [];
  const requires = [];
  let depth = 0;

  function toPathStr(arg) {
    if (typeof arg === 'string') {
      return arg;
    }
    if (Buffer.isBuffer(arg)) {
      return arg.toString('utf8');
    }
    if (arg instanceof URL) {
      if (arg.protocol === 'file:') {
        try {
          return fileURLToPath(arg);
        } catch {
          return arg.href;
        }
      }
      return arg.href;
    }
    return null;
  }

  function extractFlags(arg) {
    if (typeof arg === 'string') {
      return arg;
    }
    if (arg && typeof arg === 'object' && 'flags' in arg && typeof arg.flags === 'string') {
      return arg.flags;
    }
    return undefined;
  }

  const TWO_PATH_FNS = new Set([
    'copyFile',
    'copyFileSync',
    'cp',
    'cpSync',
    'link',
    'linkSync',
    'rename',
    'renameSync',
    'symlink',
    'symlinkSync',
  ]);

  const FLAG_FNS = new Set(['open', 'openSync', 'createWriteStream', 'createReadStream']);

  function copyProps(orig, wrapped) {
    for (const key of Reflect.ownKeys(orig)) {
      if (key === 'prototype' || key === util.promisify.custom) {
        continue;
      }
      const desc = Object.getOwnPropertyDescriptor(orig, key);
      if (!desc) {
        continue;
      }
      if (key === 'length' || key === 'name') {
        try {
          Object.defineProperty(wrapped, key, desc);
        } catch {
          // ignore
        }
        continue;
      }
      try {
        Object.defineProperty(wrapped, key, { ...desc, configurable: true });
      } catch {
        // ignore
      }
    }
    if (typeof orig[util.promisify.custom] === 'function') {
      const origCustom = orig[util.promisify.custom];
      const wrappedCustom = function (...args) {
        if (depth === 0) {
          const p1 = toPathStr(args[0]);
          if (p1 !== null) {
            fsEvents.push({ fn: `${orig.name || 'fs'}.promisify`, path: p1, t: performance.timeOrigin + performance.now() });
          }
        }
        depth++;
        try {
          return origCustom.apply(this, args);
        } finally {
          depth--;
        }
      };
      Object.defineProperty(wrapped, util.promisify.custom, {
        value: wrappedCustom,
        configurable: true,
        writable: true,
      });
    }
    return wrapped;
  }

  function wrapFsMethod(target, prop, label) {
    const orig = target[prop];
    if (typeof orig !== 'function') {
      return;
    }
    const wrapped = function (...args) {
      if (depth === 0) {
        const p1 = toPathStr(args[0]);
        if (p1 !== null) {
          const entry = {
            fn: label,
            path: p1,
            t: performance.timeOrigin + performance.now(),
          };
          if (TWO_PATH_FNS.has(prop)) {
            const p2 = toPathStr(args[1]);
            if (p2 !== null) {
              entry.path2 = p2;
            }
          } else if (FLAG_FNS.has(prop)) {
            const flags = extractFlags(args[1]);
            if (flags !== undefined) {
              entry.flags = flags;
            }
          }
          fsEvents.push(entry);
        }
      }
      depth++;
      try {
        return orig.apply(this, args);
      } finally {
        depth--;
      }
    };
    copyProps(orig, wrapped);
    target[prop] = wrapped;
  }

  const FS_SYNC_METHODS = [
    'accessSync',
    'appendFileSync',
    'chmodSync',
    'chownSync',
    'copyFileSync',
    'cpSync',
    'existsSync',
    'lchmodSync',
    'lchownSync',
    'linkSync',
    'lstatSync',
    'lutimesSync',
    'mkdirSync',
    'mkdtempSync',
    'openSync',
    'opendirSync',
    'readdirSync',
    'readFileSync',
    'readlinkSync',
    'realpathSync',
    'renameSync',
    'rmSync',
    'rmdirSync',
    'statSync',
    'statfsSync',
    'symlinkSync',
    'truncateSync',
    'unlinkSync',
    'utimesSync',
    'writeFileSync',
    'globSync',
  ];

  const FS_CB_METHODS = [
    'access',
    'appendFile',
    'chmod',
    'chown',
    'copyFile',
    'cp',
    'createReadStream',
    'createWriteStream',
    'exists',
    'lchmod',
    'lchown',
    'link',
    'lstat',
    'lutimes',
    'mkdir',
    'mkdtemp',
    'open',
    'opendir',
    'readdir',
    'readFile',
    'readlink',
    'realpath',
    'rename',
    'rm',
    'rmdir',
    'stat',
    'statfs',
    'symlink',
    'truncate',
    'unlink',
    'utimes',
    'watch',
    'watchFile',
    'unwatchFile',
    'writeFile',
    'glob',
  ];

  const FS_PROMISE_METHODS = [
    'access',
    'appendFile',
    'chmod',
    'chown',
    'copyFile',
    'cp',
    'lchmod',
    'lchown',
    'link',
    'lstat',
    'lutimes',
    'mkdir',
    'mkdtemp',
    'open',
    'opendir',
    'readdir',
    'readFile',
    'readlink',
    'realpath',
    'rename',
    'rm',
    'rmdir',
    'stat',
    'statfs',
    'symlink',
    'truncate',
    'unlink',
    'utimes',
    'watch',
    'writeFile',
    'glob',
  ];

  for (const name of FS_SYNC_METHODS) {
    wrapFsMethod(fs, name, name);
  }
  if (typeof fs.realpathSync?.native === 'function') {
    wrapFsMethod(fs.realpathSync, 'native', 'realpathSync.native');
  }
  for (const name of FS_CB_METHODS) {
    wrapFsMethod(fs, name, name);
  }
  if (typeof fs.realpath?.native === 'function') {
    wrapFsMethod(fs.realpath, 'native', 'realpath.native');
  }
  for (const name of FS_PROMISE_METHODS) {
    wrapFsMethod(fsPromises, name, `promises.${name}`);
  }

  for (const method of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
    const orig = childProcess[method];
    if (typeof orig !== 'function') {
      continue;
    }
    const wrapped = function (...args) {
      if (depth === 0) {
        const file = method === 'fork' ? process.execPath : String(args[0] ?? '');
        let cmdArgs = [];
        if (method === 'fork') {
          cmdArgs = [String(args[0] ?? ''), ...(Array.isArray(args[1]) ? args[1].map(String) : [])];
        } else if (method === 'exec' || method === 'execSync') {
          cmdArgs = [];
        } else if (Array.isArray(args[1])) {
          cmdArgs = args[1].map(String);
        }
        children.push({
          api: method,
          file,
          args: cmdArgs,
          t: performance.timeOrigin + performance.now(),
        });
      }
      depth++;
      try {
        return orig.apply(this, args);
      } finally {
        depth--;
      }
    };
    copyProps(orig, wrapped);
    try {
      childProcess[method] = wrapped;
    } catch {
      // ignore if non-writable
    }
  }

  const OrigWorker = workerThreads.Worker;
  if (typeof OrigWorker === 'function') {
    const WrappedWorker = new Proxy(OrigWorker, {
      construct(Target, argsList, newTarget) {
        if (depth === 0) {
          children.push({
            api: 'Worker',
            file: toPathStr(argsList[0]) ?? String(argsList[0] ?? ''),
            args: [],
            t: performance.timeOrigin + performance.now(),
          });
        }
        depth++;
        try {
          return Reflect.construct(Target, argsList, newTarget);
        } finally {
          depth--;
        }
      },
    });
    try {
      workerThreads.Worker = WrappedWorker;
    } catch {
      // ignore
    }
  }

  const origResolveFilename = Module._resolveFilename;
  if (typeof origResolveFilename === 'function') {
    Module._resolveFilename = function (request, parent, isMain, options) {
      if (depth > 0) {
        return origResolveFilename.call(this, request, parent, isMain, options);
      }
      depth++;
      try {
        const target = origResolveFilename.call(this, request, parent, isMain, options);
        requires.push({
          importer: parent?.filename ?? null,
          specifier: request,
          target,
          error: null,
        });
        return target;
      } catch (err) {
        requires.push({
          importer: parent?.filename ?? null,
          specifier: request,
          target: null,
          error: err && typeof err === 'object' && 'code' in err ? String(err.code) : String(err),
        });
        throw err;
      } finally {
        depth--;
      }
    };
  }

  try {
    syncBuiltinESMExports();
  } catch {
    // ignore
  }

  const state = {
    pid: process.pid,
    threadId: workerThreads.threadId,
    isMainThread: workerThreads.isMainThread,
    argv: process.argv,
    fsEvents,
    children,
    requires,
    drainRequires() {
      return requires.splice(0, requires.length);
    },
    snapshot() {
      return {
        pid: process.pid,
        threadId: workerThreads.threadId,
        isMainThread: workerThreads.isMainThread,
        argv1: process.argv[1] ?? null,
        argv: process.argv,
        fsEvents,
        children,
        requires,
      };
    },
    flush() {
      try {
        rawMkdirSync(probeOut, { recursive: true });
        const outPath = join(probeOut, `preload-${process.pid}-${workerThreads.threadId}.json`);
        rawWriteFileSync(outPath, JSON.stringify(state.snapshot(), null, 2));
      } catch {
        // must never print or throw on exit
      }
    },
  };

  globalThis[PRELOAD_SYM] = state;
  process.on('exit', () => {
    state.flush();
  });
}
