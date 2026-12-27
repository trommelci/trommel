import { bValue } from '../src/b';

vi.mock('../src/b', () => ({
  bValue: () => 99,
}));

describe('vi.mock', () => {
  it('mocks ../src/b', () => {
    expect(bValue()).toBe(99);
  });
});
