import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lexImports } from '@trommel/core';
import { afterEach, describe, expect, it } from 'vitest';

import { cleanEnv } from './helpers/clean-env.ts';

const src = join(import.meta.dirname, '..', 'src');
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'));

// A repository that holds the recorder has these files in every record. A `u:` node counts as changed in
// every plan (ADR-0005), so one here would keep all of them from ever supporting a skip.
describe("the recorder's own files are certain", () => {
  it('finds them', () => {
    expect(files).toContain('provider.ts');
    expect(files).toContain(join('adapters', 'vitest.ts'));
  });

  it.each(files)('%s names every import with a literal', (name) => {
    const lexed = lexImports(readFileSync(join(src, name), 'utf8'), 'ts');
    expect(lexed.diagnostics).toEqual([]);
    expect(lexed.imports.filter((record) => record.specifier === null)).toEqual([]);
  });
});

describe('viteVersionOf', () => {
  let dir: string | null = null;

  afterEach(() => {
    if (dir !== null) {
      rmSync(dir, { recursive: true, force: true });
      dir = null;
    }
  });

  function install(at: string, name: string, version: string): string {
    const folder = join(at, 'node_modules', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name, version }));
    return folder;
  }

  /** A Vitest in a folder of its own. Returns the project's folder and Vitest's. */
  function installVitest(): { root: string; vitest: string } {
    dir = mkdtempSync(join(tmpdir(), 'trommel-vite-version-'));
    const vitest = install(dir, 'vitest', '9.9.9');
    writeFileSync(join(vitest, 'vitest.mjs'), '');
    return { root: dir, vitest };
  }

  /**
   * The version it finds in a process that runs this Vitest. Not in this one: every record of this repository
   * holds the adapter, so a recording would flag them all for a lookup that found another Vite here.
   */
  function versionFor(vitest: string): string {
    const adapter = pathToFileURL(join(src, 'adapters', 'vitest.ts')).href;
    const code = `import fs from 'node:fs'; import { viteVersionOf } from '${adapter}'; console.log(viteVersionOf(null, [], fs));`;
    const args = ['--no-warnings', '--input-type=module', '-e', code, join(vitest, 'vitest.mjs')];
    return execFileSync(process.execPath, args, { env: cleanEnv(), encoding: 'utf8' }).trim();
  }

  it("takes the Vite beside the running Vitest, not the recorder's", () => {
    const { root, vitest } = installVitest();
    install(root, 'vite', '91.0.0');
    expect(versionFor(vitest)).toBe('91.0.0');
  });

  it("takes Vitest's own copy over the project's", () => {
    const { root, vitest } = installVitest();
    install(root, 'vite', '91.0.0');
    install(vitest, 'vite', '92.0.0');
    expect(versionFor(vitest)).toBe('92.0.0');
  });

  it('is null when Vitest has no Vite', () => {
    expect(versionFor(installVitest().vitest)).toBe('null');
  });
});
