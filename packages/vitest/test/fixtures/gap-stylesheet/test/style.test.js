import css from '../src/app.fsass';

test('includes partial from loadPaths', () => {
  expect(css).toContain('color: teal');
});
