import { aValue } from '../src/a.ts';

describe('static import chain', () => {
  it('calls through src/a -> src/b and setup global', () => {
    expect(globalThis.__probeSetup).toBe(true);
    expect(globalThis.__probeSetupFn?.()).toBe('setup-ok');
    expect(aValue()).toBe(42);
  });
});
