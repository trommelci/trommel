const sharedTests = [
  'test/01-static.test.ts',
  'test/09-env.test.ts',
  'test/16-shared-a.test.ts',
  'test/17-shared-b.test.ts',
  'test/18-shared-c.test.ts',
  'test/19-shared-d.test.ts',
];

export default [
  {
    extends: './probe.config.ts',
    test: {
      name: 'iso',
      pool: 'forks',
      isolate: true,
      poolOptions: { forks: { isolate: true, minForks: 1, maxForks: 2 } },
      include: ['test/*.test.ts'],
    },
  },
  {
    extends: './probe.config.ts',
    test: {
      name: 'shared',
      pool: 'forks',
      isolate: false,
      poolOptions: { forks: { isolate: false, minForks: 1, maxForks: 2 } },
      include: sharedTests,
    },
  },
  {
    extends: './probe.config.ts',
    test: {
      name: 'threads',
      pool: 'threads',
      isolate: true,
      poolOptions: { threads: { isolate: true, minThreads: 1, maxThreads: 2 } },
      include: ['test/01-static.test.ts', 'test/03-require.test.ts', 'test/06-url-fs.test.ts', 'test/09-env.test.ts'],
    },
  },
  {
    extends: './probe.config.ts',
    test: {
      name: 'env2',
      pool: 'forks',
      isolate: false,
      poolOptions: { forks: { isolate: false, minForks: 1, maxForks: 2 } },
      env: { PROBE_ENV: 'x' },
      include: ['test/09-env.test.ts', 'test/16-shared-a.test.ts', 'test/17-shared-b.test.ts'],
    },
  },
];
