import { readFileSync } from 'node:fs';

describe('URL + fs', () => {
  it('reads data.txt via import.meta.url', () => {
    const url = new URL('../src/data.txt', import.meta.url);
    expect(readFileSync(url, 'utf8').trim()).toBe('hello-probe');
  });
});
