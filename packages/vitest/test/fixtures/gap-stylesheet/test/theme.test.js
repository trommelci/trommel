import css from '../styles/partials/_theme.fsass';

test('transforms partial directly', () => {
  expect(css).toContain('color: teal');
});
