import { linkedFn } from 'linked';

describe('workspace link', () => {
  it('imports linked workspace package', () => {
    expect(linkedFn()).toBe('linked-ok');
  });
});
