describe('failure flag test', () => {
  it('fails when PROBE_FAIL=1', () => {
    if (process.env.PROBE_FAIL === '1') {
      expect(1).toBe(2);
    } else {
      expect(1).toBe(1);
    }
  });
});
