import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('symlink read', () => {
  it('reads through symlinked directory', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const secret = readFileSync(join(here, '..', 'src', 'link-dir', 'secret.txt'), 'utf8').trim();
    expect(secret).toBe('secret');
  });
});
