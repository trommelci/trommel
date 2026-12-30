# @trommel/vitest

Records which files each Vitest test file depends on. It has no runtime dependencies, and works with Vitest 3, 4 and 5.

It is not used on its own. [`trommel record`](../cli/src/record.ts) runs a Vitest command with it and writes the records:

```bash
node packages/cli/src/main.ts record -- npx vitest run
```

- **`@trommel/vitest/preload`** loads in every Node process of the run, through `NODE_OPTIONS`. It wraps `fs`, `child_process`, `worker_threads` and a few functions of `process` before other code runs, and notes what is read, listed, written and started.
- **`@trommel/vitest/provider`** is a custom coverage provider. It takes one window per test file: the scripts V8 ran, the files the worker read and the modules it resolved. At the end it adds what the main process did, and the options of each project.

Recording observes: the tests run as they do without it. It takes the coverage provider's place, so a recorded run gives no coverage report. It has recorded the suites of Trommel (Vitest 5.1.0), hono (5.0.1), vuejs/core (4.1.11) and excalidraw (3.0.6), each with the outcomes of its plain run. T7, the cost of recording, is missed: +5% on Trommel, +40% on excalidraw, +54% on vuejs/core and +65% on hono, against a target of 25% (DECISIONS 68). The numbers are in [bench/README.md](../../bench/README.md).

`trommel record` turns this evidence into `trommel-records-1` files. A record that may miss a dependency is flagged, and a flagged record never supports skipping a test. [DECISIONS.md](../../DECISIONS.md) entry 64 lists the flags, and entry 66 the recorder's choices. The known limits are in [HANDOFF.md](../../HANDOFF.md) §11.
