describe('process.env read', () => {
  it('reads PROBE and PROBE_ENV', () => {
    const val = process.env.PROBE;
    const env2 = process.env.PROBE_ENV;
    expect(val === undefined || typeof val === 'string').toBe(true);
    expect(env2 === undefined || typeof env2 === 'string').toBe(true);
  });
});
