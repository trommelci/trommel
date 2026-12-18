import { sharedC } from '../src/shared-mod.ts';

describe('shared c', () => {
  it('calls sharedC', () => {
    expect(sharedC()).toBe('C');
  });
});
