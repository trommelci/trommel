import rawText from '../src/data.txt?raw';
import { localEsmFn } from 'local-esm-pkg';
import { virtualFn } from 'virtual:probe-mod';

describe('S3 script forms', () => {
  it('runs ?raw, virtual module, and ESM node_modules package', () => {
    expect(rawText.trim()).toBe('hello-probe');
    expect(virtualFn()).toBe('virtual-ok');
    expect(localEsmFn()).toBe('local-esm-ok');
  });
});
