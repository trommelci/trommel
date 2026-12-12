import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJson, decodeSmap } from '@trommel/core';
import { afterEach, describe, expect, it } from 'vitest';
import type { Pin } from '../src/pins.ts';
import { buildGolden } from '../src/build.ts';
import { fetchPin, goldenCommit } from '../src/tree.ts';
import { makeRepo, removeDir } from './repo.ts';

const made: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'golden-build-'));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) {
    removeDir(dir);
  }
});

const FILES = {
  'package.json': '{"name":"widget"}\n',
  'src/a.ts': "import { b } from './b.ts';\nexport const a = b;\n",
  'src/b.ts': 'export const b = 1;\n',
  'src/a.test.ts': "import { a } from './a.ts';\nconsole.log(a);\n",
};
const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

describe('buildGolden', () => {
  it('builds the map of a golden commit through the CLI', async () => {
    const clones = scratch();
    const { commit, tree } = makeRepo(FILES, join(clones, 'acme__widget'));
    const pin: Pin = { name: 'acme/widget', url: 'https://github.com/acme/widget.git', commit, tree, objectFormat: 'sha1' };
    const dir = await fetchPin(pin, join(scratch(), 'cache'), clones);
    const golden = await goldenCommit(dir, pin, new TextEncoder().encode('{"version":1}\n'));

    const built = await buildGolden(dir, golden.commit, scratch());

    expect(built.json.endsWith('\n')).toBe(false);
    expect(sha256(built.json)).toBe(sha256(canonicalJson(built.map)));
    expect(decodeSmap(built.smap).map).toEqual(built.map);
    expect(built.map.rootTree).toBe(golden.tree);
    expect(built.map.config).toBe(golden.configBlob);
    expect(built.map.tests).toEqual(['src/a.test.ts']);
  });

  it('throws with the CLI stderr when the commit does not exist', async () => {
    const { dir } = makeRepo(FILES);
    made.push(dir);
    // The message starts `trommel graph --rev … exited with 1: `; only the CLI's stderr adds `trommel: `.
    await expect(buildGolden(dir, 'f'.repeat(40), scratch())).rejects.toThrow(/exited with 1: trommel: /);
  });
});
