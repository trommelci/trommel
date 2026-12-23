import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

test('loads undeclared workspace member through third', () => {
  expect(require('third')).toBe('from-member');
});
