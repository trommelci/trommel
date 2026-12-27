// Causality check of two clocks across processes and threads (DECISIONS 66, S9).
// For each round trip, a child's sample must lie between the parent's samples taken just before the
// ping and just after the reply. A sample outside that interval is a skew between the two processes'
// clocks, measured without Date.now(). `o` is performance.timeOrigin + performance.now(), `h` is
// process.hrtime.bigint() in milliseconds.
// Run: node clock-check.mjs [children, default 20]
import { fork } from 'node:child_process';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const sample = () => ({ o: performance.timeOrigin + performance.now(), h: Number(process.hrtime.bigint()) / 1e6 });
const self = fileURLToPath(import.meta.url);

if (process.argv[2] === 'child') {
  process.on('message', (m) => {
    if (m === 'stop') process.exit(0);
    process.send(sample());
  });
} else if (!isMainThread) {
  parentPort.on('message', (m) => {
    if (m === 'stop') process.exit(0);
    parentPort.postMessage(sample());
  });
} else {
  const N = Number(process.argv[2] ?? 20);
  const K = 20;
  const worst = { proc: { o: 0, h: 0 }, thread: { o: 0, h: 0 }, rtt: 0 };
  const check = (kind, before, got, after) => {
    for (const c of ['o', 'h']) {
      const v = Math.max(0, before[c] - got[c], got[c] - after[c]);
      worst[kind][c] = Math.max(worst[kind][c], v);
    }
    worst.rtt = Math.max(worst.rtt, after.h - before.h);
  };
  const ping = (send, once) =>
    new Promise((resolve) => {
      const before = sample();
      once((got) => resolve([before, got, sample()]));
      send('ping');
    });
  for (let i = 0; i < N; i++) {
    const child = fork(self, ['child'], { stdio: 'ignore' });
    for (let k = 0; k < K; k++) {
      const [b, g, a] = await ping((m) => child.send(m), (f) => child.once('message', f));
      check('proc', b, g, a);
    }
    child.send('stop');
  }
  for (let i = 0; i < Math.min(N, 8); i++) {
    const w = new Worker(self);
    for (let k = 0; k < K; k++) {
      const [b, g, a] = await ping((m) => w.postMessage(m), (f) => w.once('message', f));
      check('thread', b, g, a);
    }
    await w.terminate();
  }
  console.log(JSON.stringify({ node: process.version, platform: process.platform, children: N, worst }));
}
