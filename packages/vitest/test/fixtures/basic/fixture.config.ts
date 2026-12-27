export default {
  test: {
    globals: true,
    // A loaded machine must not time a test out and leave the records empty.
    testTimeout: 60_000,
    setupFiles: ['./setup.ts'],
  },
};
