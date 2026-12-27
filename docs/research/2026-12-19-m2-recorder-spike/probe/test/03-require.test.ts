import { createRequire } from 'node:module';

describe('createRequire', () => {
  it('requires local cjs and hand-made local-pkg', () => {
    const req = createRequire(import.meta.url);
    const local = req('../src/local.cjs') as { cjsVal: () => string };
    const pkg = req('local-pkg') as { pkgFn: () => string };
    expect(local.cjsVal()).toBe('cjs-ok');
    expect(pkg.pkgFn()).toBe('local-pkg-ok');
  });
});
