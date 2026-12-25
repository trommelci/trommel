// Packages of the Vitest under test, which a fixture in a temporary directory cannot import by name.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { vitestBin } from './vitest-bin.ts';

/** The directory of `name` as `from` would load it: Node's own walk up through `node_modules`. */
export function packageDir(name: string, from: string = fs.realpathSync.native(vitestBin())): string | null {
  for (const dir of createRequire(from).resolve.paths(name) ?? []) {
    const candidate = join(dir, name);
    if (fs.existsSync(join(candidate, 'package.json'))) {
      return fs.realpathSync.native(candidate);
    }
  }
  return null;
}

/** A native addon that is installed beside the Vitest under test, the smaller ones first. */
export function installedAddon(): string {
  const vite = packageDir('vite')!;
  const nodeModules = dirname(vite);
  for (const prefix of ['lightningcss-', '@rollup/rollup-', '@rolldown/binding-']) {
    const scope = prefix.startsWith('@') ? prefix.slice(0, prefix.indexOf('/')) : '';
    const start = prefix.slice(scope === '' ? 0 : scope.length + 1);
    for (const dir of createRequire(join(vite, 'package.json')).resolve.paths('x') ?? [nodeModules]) {
      const parent = join(dir, scope);
      for (const name of fs.existsSync(parent) ? fs.readdirSync(parent) : []) {
        if (!name.startsWith(start)) {
          continue;
        }
        const addon = fs.readdirSync(join(parent, name)).find((file) => file.endsWith('.node'));
        if (addon !== undefined) {
          return join(parent, name, addon);
        }
      }
    }
  }
  throw new Error('no installed native addon');
}
