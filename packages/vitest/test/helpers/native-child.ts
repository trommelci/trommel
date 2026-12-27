// Run one scenario under installed hooks, in a process of its own, and print what it saw.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { installHooks } from '../../src/hooks.ts';

const [scenario, tmp] = process.argv.slice(2);
if (scenario === undefined || tmp === undefined) {
  throw new Error('usage: native-child.ts <scenario> <tmpDir>');
}

const errorOf = (call: () => void): readonly (string | null)[] => {
  try {
    call();
    return [null, null];
  } catch (error) {
    return [(error as NodeJS.ErrnoException).code ?? null, (error as Error).message];
  }
};

if (scenario === 'load-env-file') {
  const original = Reflect.get(process, 'loadEnvFile') as (path?: unknown) => void;
  const missing = join(tmp, 'missing.env');
  const plain = { name: original.name, length: original.length, missing: errorOf(() => {
    original(missing);
  }), wrong: errorOf(() => {
    original(1);
  }) };
  const state = installHooks({ role: 'worker', allowedChild: () => false });
  process.chdir(tmp);
  process.loadEnvFile();
  process.loadEnvFile('a.env');
  process.loadEnvFile(Buffer.from(join(tmp, 'b.env')));
  process.loadEnvFile(pathToFileURL(join(tmp, 'c.env')));
  const wrapped = {
    name: process.loadEnvFile.name,
    length: process.loadEnvFile.length,
    missing: errorOf(() => {
      process.loadEnvFile(missing);
    }),
    wrong: errorOf(() => {
      process.loadEnvFile(1 as never);
    }),
  };
  const loaded = [process.env['FROM_DEFAULT'], process.env['FROM_A'], process.env['FROM_B'], process.env['FROM_C']];
  process.stdout.write(JSON.stringify({ plain, wrapped, loaded, captured: state.drain() }));
} else if (scenario === 'addons-main' || scenario === 'addons-worker') {
  const original = Reflect.get(process, 'dlopen') as { readonly name: string; readonly length: number };
  const plain = { name: original.name, length: original.length };
  const state = installHooks({ role: scenario === 'addons-main' ? 'main' : 'worker', allowedChild: () => false });
  const require = createRequire(import.meta.url);
  const addons = [
    'node_modules/sharp/a.node',
    'node_modules/@rolldown/binding-x/b.node',
    'node_modules/@rollup/rollup-x/c.node',
    'node_modules/fsevents/d.node',
    'node_modules/@rolldown/other/e.node',
    'native/f.node',
  ];
  for (const addon of addons) {
    require(join(tmp, addon));
  }
  // The same addon again, into a module of its own each time.
  const twice = [0, 1].map(() => {
    const module = { exports: {} as object };
    process.dlopen(module, join(tmp, addons[0]!));
    return Object.keys(module.exports).length;
  });
  const failed = errorOf(() => {
    process.dlopen({ exports: {} }, join(tmp, 'none.node'));
  });
  const first = state.drain().natives;
  const second = state.drain().natives;
  process.stdout.write(JSON.stringify({ plain, wrapped: { name: (Reflect.get(process, 'dlopen') as { readonly name: string }).name, length: (Reflect.get(process, 'dlopen') as { readonly length: number }).length }, twice, failed: failed[0], first, second }));
} else if (scenario === 'builtins') {
  const state = installHooks({ role: 'worker', allowedChild: () => false });
  const require = createRequire(import.meta.url);
  const start = state.drain().natives;
  require('node:crypto');
  const crypto = state.drain().natives;
  require('node:wasi');
  const wasi = state.drain().natives;
  require('node:sqlite');
  const sqlite = state.drain().natives;
  Object.defineProperty(process, 'moduleLoadList', { value: undefined, configurable: true });
  const missing = state.drain().natives;
  process.stdout.write(JSON.stringify({ start, crypto, wasi, sqlite, missing }));
} else {
  throw new Error(`unknown scenario: ${scenario}`);
}
