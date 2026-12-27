import fs from 'node:fs';
import type { Session } from 'node:inspector/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { installHooks, recorderState } from '../../src/hooks.ts';
import { openSession, startCoverage, stopCoverage, takeCoverage } from '../../src/worker.ts';

const scenario = process.argv[2];
const tmp = process.argv[3];

if (scenario === undefined || tmp === undefined) {
  throw new Error('usage: worker-child.ts <scenario> <tmpDir>');
}

switch (scenario) {
  case 'two-windows': {
    await startCoverage();
    const aMod = (await import(pathToFileURL(join(tmp, 'a.mjs')).href)) as { run(): void };
    aMod.run();
    const w1 = await takeCoverage();
    const w2 = await takeCoverage();
    process.stdout.write(JSON.stringify({ w1, w2 }));
    break;
  }

  case 'stop-keeps-session': {
    await startCoverage();
    const aMod = (await import(pathToFileURL(join(tmp, 'a.mjs')).href)) as { run(): void };
    aMod.run();
    const w1 = await takeCoverage();
    await stopCoverage();
    await startCoverage();
    const cMod = (await import(pathToFileURL(join(tmp, 'c.mjs')).href)) as { runC(): void };
    cMod.runC();
    const w2 = await takeCoverage();
    process.stdout.write(JSON.stringify({ w1, w2 }));
    break;
  }

  case 'before-start': {
    installHooks({ role: 'worker', allowedChild: () => false });
    await openSession();
    const preMod = (await import(pathToFileURL(join(tmp, 'pre.mjs')).href)) as { runPre(): void };
    preMod.runPre();
    await startCoverage();
    const w1 = await takeCoverage();
    process.stdout.write(JSON.stringify(w1));
    break;
  }

  case 'with-read': {
    await startCoverage();
    fs.readFileSync(join(tmp, 'data.txt'), 'utf8');
    const w1 = await takeCoverage();
    process.stdout.write(JSON.stringify(w1));
    break;
  }

  case 'debugger-statement': {
    // openSession listens for scripts only in a tinypool worker.
    process.argv[1] = join(tmp, 'node_modules', 'tinypool', 'dist', 'entry', 'process.js');
    installHooks({ role: 'worker', allowedChild: () => false });
    await openSession();
    let pauses = 0;
    (recorderState()!.session as Session).on('Debugger.paused', () => {
      pauses++;
    });
    // As a user's preload may, between Debugger.enable and Debugger.disable.
    // eslint-disable-next-line no-debugger -- the statement under test
    debugger;
    await startCoverage();
    process.stdout.write(JSON.stringify({ pauses }));
    break;
  }

  case 'user-new-function': {
    await startCoverage();
    const dynamicFn = Reflect.construct(Function, ['return 1']) as () => number;
    dynamicFn();
    const w1 = await takeCoverage();
    process.stdout.write(JSON.stringify(w1));
    break;
  }

  default:
    throw new Error(`unknown scenario: ${scenario}`);
}
