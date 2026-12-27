import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const req = createRequire(import.meta.url);

/** Return the Vitest CLI entrypoint (`TROMMEL_VITEST_BIN`, else the installed `vitest/vitest.mjs`). */
export function vitestBin(): string {
  const override = process.env['TROMMEL_VITEST_BIN'];
  if (override !== undefined && override !== '') {
    return override;
  }
  return join(dirname(req.resolve('vitest/package.json')), 'vitest.mjs');
}

/** Read the Vitest package version from the package.json nearest to `vitestBin()`. */
export function vitestVersion(): string {
  let dir = dirname(fs.realpathSync.native(vitestBin()));
  for (let i = 0; i < 4; i++) {
    const candidate = join(dir, 'package.json');
    if (fs.existsSync(candidate)) {
      const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { name?: string; version?: string };
      if (pkg.name === 'vitest' && typeof pkg.version === 'string') {
        return pkg.version;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error(`cannot determine vitest version from ${vitestBin()}`);
}
