import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

function fakeSass(options) {
  const loadPaths = options.loadPaths.map((p) => resolve(HERE, p));
  return {
    name: 'fake-sass',
    transform(code, id) {
      const cleanId = id.split('?', 1)[0];
      if (!cleanId.endsWith('.fsass')) {
        return null;
      }
      const out = code.replace(/@use\s+"([^"]+)"\s*;?/g, (_match, name) => {
        for (const dir of loadPaths) {
          const partial = join(dir, `_${name}.fsass`);
          try {
            const text = readFileSync(partial, 'utf8');
            this.addWatchFile(partial);
            return text;
          } catch {
            // try next load path
          }
        }
        return '';
      });
      return {
        code: `export default ${JSON.stringify(out)};`,
        map: null,
      };
    },
  };
}

export default {
  plugins: [fakeSass({ loadPaths: ['styles/partials'] })],
  test: {
    globals: true,
  },
};
