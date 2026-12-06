// Removes directories on Windows too, where a directory stays locked for a moment while another
// process still has its working directory or an open file inside it, and rmSync throws EPERM, EBUSY
// or ENOTEMPTY. The retries are ours: on Node 26 `rmSync`'s `maxRetries` does not retry this EPERM
// (it throws after about 2 ms).

import { rmSync } from 'node:fs';

const TRANSIENT = new Set(['EPERM', 'EBUSY', 'ENOTEMPTY']);

export interface Retries {
  /** Tries in all, the first included. */
  readonly attempts: number;
  readonly delayMs: number;
}

/** Runs `action`, and runs it again after `delayMs` while it throws EPERM, EBUSY or ENOTEMPTY. Any
 * other error, or the last one once the attempts run out, is thrown. Sleeps without spinning. */
export function retryTransient(action: () => void, { attempts, delayMs }: Retries = { attempts: 50, delayMs: 100 }): void {
  const sleep = new Int32Array(new SharedArrayBuffer(4));
  for (let attempt = 1; ; attempt++) {
    try {
      action();
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= attempts || code === undefined || !TRANSIENT.has(code)) {
        throw error;
      }
      Atomics.wait(sleep, 0, 0, delayMs);
    }
  }
}

/** Removes `dir` and everything in it, if it exists, waiting up to about 5 s for Windows to let go. */
export function removeDir(dir: string): void {
  retryTransient(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}
