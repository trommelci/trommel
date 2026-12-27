import { sharedD } from '../src/shared-mod.ts';

describe('shared d', () => {
  it('calls sharedD', () => {
    expect(sharedD()).toBe('D');
  });
});
