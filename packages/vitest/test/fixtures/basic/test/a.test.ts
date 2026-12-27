import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { a } from '../src/a';

test('reads data and uses a', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const data = JSON.parse(readFileSync(join(here, '..', 'data.json'), 'utf8')) as { value: number };
  expect(a() + data.value).toBe(45);
});
