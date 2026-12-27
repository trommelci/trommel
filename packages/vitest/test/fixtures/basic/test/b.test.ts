import { b } from '../src/b';

test('checks b unless FAIL_B=1', () => {
  expect(process.env['FAIL_B']).not.toBe('1');
  expect(b).toBe(2);
});
