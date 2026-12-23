import shared from 'shared';

test('loads local alias instead of node_modules package', () => {
  expect(shared).toBe('local');
});
