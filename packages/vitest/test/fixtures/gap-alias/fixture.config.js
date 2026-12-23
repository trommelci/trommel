import { fileURLToPath } from 'node:url';

export default {
  resolve: {
    alias: {
      shared: fileURLToPath(new URL('./src/shared-local.js', import.meta.url)),
    },
  },
  test: {
    globals: true,
  },
};
