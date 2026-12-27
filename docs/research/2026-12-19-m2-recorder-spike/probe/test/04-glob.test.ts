describe('import.meta.glob', () => {
  it('loads eager and lazy globs', async () => {
    const eager = import.meta.glob<{ globOne?: () => number; globTwo?: () => number }>('../src/globbed/*.ts', { eager: true });
    const vals = Object.values(eager).map((m) => (m.globOne ? m.globOne() : m.globTwo ? m.globTwo() : 0));
    expect(vals.sort()).toEqual([1, 2]);

    const lazy = import.meta.glob<{ globLazy: () => string }>('../src/globbed-lazy/*.ts');
    const loader = Object.values(lazy)[0];
    expect(loader).toBeDefined();
    const loaded = await loader!();
    expect(loaded.globLazy()).toBe('lazy');
  });
});
