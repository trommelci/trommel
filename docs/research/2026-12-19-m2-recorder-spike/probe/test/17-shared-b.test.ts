import { sharedB } from '../src/shared-mod.ts';

describe('shared b', () => {
  it('calls sharedB', () => {
    expect(sharedB()).toBe('B');
  });
});
