import { sharedA } from '../src/shared-mod.ts';

describe('shared a', () => {
  it('calls sharedA', () => {
    expect(sharedA()).toBe('A');
  });
});
