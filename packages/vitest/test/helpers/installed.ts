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

/** Whether this Node can load the addon: npm may install one built for another toolchain beside it. */
function loads(addon: string): boolean {
  try {
    createRequire(addon)(addon);
    return true;
  } catch {
    return false;
  }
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
        if (addon !== undefined && loads(join(parent, name, addon))) {
          return join(parent, name, addon);
        }
      }
    }
  }
  throw new Error('no installed native addon');
}

export interface Installed {
  /** `package.json` and `package-lock.json` that list the packages. */
  readonly files: Readonly<Record<string, string>>;
  /** Copy the packages into the repository's `node_modules`, which its `.gitignore` leaves out. */
  copyInto(repo: string): void;
}

/**
 * The packages `names`, with what they depend on, as the Vitest under test has them beside its Vite; null when
 * one of `names` is not installed for that version.
 */
export function installedPackages(names: readonly string[]): Installed | null {
  const vite = join(packageDir('vite')!, 'package.json');
  const found = new Map<string, { readonly dir: string; readonly version: string }>();
  const add = (name: string, from: string): boolean => {
    if (found.has(name)) {
      return true;
    }
    const dir = packageDir(name, from);
    if (dir === null) {
      return false;
    }
    const pkg = JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')) as {
      version: string;
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    found.set(name, { dir, version: pkg.version });
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      add(dep, join(dir, 'package.json'));
    }
    return true;
  };
  if (!names.every((name) => add(name, vite))) {
    return null;
  }
  const root = { name: 'caller-rule', version: '1.0.0' };
  const dependencies = Object.fromEntries(names.map((name) => [name, found.get(name)!.version]));
  const locked = Object.fromEntries([...found].map(([name, { version }]) => [`node_modules/${name}`, { version }]));
  return {
    files: {
      'package.json': `${JSON.stringify({ ...root, private: true, type: 'module', dependencies })}\n`,
      'package-lock.json': `${JSON.stringify({ ...root, lockfileVersion: 3, requires: true, packages: { '': { ...root, dependencies }, ...locked } })}\n`,
    },
    copyInto(repo: string): void {
      for (const [name, { dir }] of found) {
        fs.cpSync(dir, join(repo, 'node_modules', name), { recursive: true });
      }
    },
  };
}
