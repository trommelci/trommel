import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const helperTag = 'probe-helper-loaded';

export function probePlugin() {
  return {
    name: 'trommel-probe-plugin',
    resolveId(id: string) {
      if (id === 'virtual:probe-mod') {
        return '\0virtual:probe-mod';
      }
      return null;
    },
    load(id: string) {
      if (id === '\0virtual:probe-mod') {
        return 'export function virtualFn() { return "virtual-ok"; }';
      }
      return null;
    },
    transform(code: string, id: string) {
      const cleanId = id.split('?')[0] ?? id;
      if (!cleanId.endsWith('.probe')) {
        return null;
      }
      const match = /@include\s+"([^"]+)"/.exec(code);
      if (match?.[1] !== undefined) {
        const partialPath = resolve(dirname(cleanId), 'partials', match[1]);
        this.addWatchFile(partialPath);
        const partialText = readFileSync(partialPath, 'utf8').trim();
        return {
          code: `export function probeMsg() { return ${JSON.stringify(`partial:${partialText}`)}; }`,
          map: null,
        };
      }
      return {
        code: `export function probeMsg() { return ${JSON.stringify(join(dirname(cleanId), 'none'))}; }`,
        map: null,
      };
    },
  };
}
