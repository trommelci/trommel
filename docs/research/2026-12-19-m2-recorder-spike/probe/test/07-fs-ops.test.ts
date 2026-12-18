import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { threadId } from 'node:worker_threads';

describe('fs operations', () => {
  it('reads, lists, misses, writes and reads back', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const root = join(here, '..');
    const data = readFileSync(join(root, 'src', 'data.txt'), 'utf8').trim();
    expect(data).toBe('hello-probe');

    const names = readdirSync(join(root, 'src'));
    expect(names).toContain('data.txt');

    expect(existsSync(join(root, 'src', 'does-not-exist-probe.txt'))).toBe(false);

    const written = join(root, `tmp-written-${process.pid}-${threadId}.txt`);
    writeFileSync(written, 'written-ok', 'utf8');
    try {
      expect(readFileSync(written, 'utf8')).toBe('written-ok');
    } finally {
      unlinkSync(written);
    }
  });
});
