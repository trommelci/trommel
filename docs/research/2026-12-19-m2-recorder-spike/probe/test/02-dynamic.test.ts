describe('dynamic import with variable', () => {
  it('imports target dynamically', async () => {
    const name = '../src/dyn-target.ts';
    const mod = (await import(name)) as { dynValue: () => string };
    expect(mod.dynValue()).toBe('dynamic-ok');
  });
});
