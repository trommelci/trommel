import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { helperTag, probePlugin } from './probe.helper.ts';

function detectVitestMajor(): number {
  if (process.argv.includes('--workspace')) {
    return 3;
  }
  const arg1 = process.argv[1];
  if (arg1) {
    try {
      let dir = dirname(realpathSync(arg1));
      for (let i = 0; i < 4; i++) {
        try {
          const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string };
          if (pkg.name === 'vitest' && pkg.version) {
            const major = Number.parseInt(pkg.version.split('.')[0] ?? '5', 10);
            if (Number.isFinite(major)) {
              return major;
            }
          }
        } catch {
          // walk up
        }
        const parent = dirname(dir);
        if (parent === dir) {
          break;
        }
        dir = parent;
      }
    } catch {
      // ignore
    }
  }
  return 5;
}

const major = detectVitestMajor();
const sharedTests = [
  'test/01-static.test.ts',
  'test/09-env.test.ts',
  'test/16-shared-a.test.ts',
  'test/17-shared-b.test.ts',
  'test/18-shared-c.test.ts',
  'test/19-shared-d.test.ts',
];

const projects = [
  {
    extends: true,
    test: {
      name: 'iso',
      pool: 'forks',
      isolate: true,
      include: ['test/*.test.ts'],
    },
  },
  {
    extends: true,
    test: {
      name: 'shared',
      pool: 'forks',
      isolate: false,
      include: sharedTests,
    },
  },
  {
    extends: true,
    test: {
      name: 'threads',
      pool: 'threads',
      isolate: true,
      include: ['test/01-static.test.ts', 'test/03-require.test.ts', 'test/06-url-fs.test.ts', 'test/09-env.test.ts'],
    },
  },
  {
    extends: true,
    test: {
      name: 'env2',
      pool: 'forks',
      isolate: false,
      env: { PROBE_ENV: 'x' },
      include: ['test/09-env.test.ts', 'test/16-shared-a.test.ts', 'test/17-shared-b.test.ts'],
    },
  },
];

export default {
  plugins: [probePlugin()],
  define: {
    __PROBE_HELPER_TAG__: JSON.stringify(helperTag),
  },
  test: {
    globals: true,
    css: true,
    setupFiles: ['./probe.setup.ts'],
    globalSetup: ['./probe.global-setup.ts'],
    maxWorkers: 2,
    ...(major < 4 ? { minWorkers: 1 } : { projects }),
  },
};
