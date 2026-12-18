import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function setup() {
  const dir = dirname(fileURLToPath(import.meta.url));
  const raw = readFileSync(join(dir, 'data', 'global.json'), 'utf8');
  const parsed = JSON.parse(raw) as { global: boolean };
  if (!parsed.global) {
    throw new Error('global.json invalid');
  }
}
