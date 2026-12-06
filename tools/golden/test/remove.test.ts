import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { removeDir, retryTransient } from '../src/remove.ts';

/** An error with a Node errno code, as `rmSync` throws. */
const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

describe('retryTransient', () => {
  it('retries EPERM, EBUSY and ENOTEMPTY until the action succeeds', () => {
    const thrown = ['EPERM', 'EBUSY', 'ENOTEMPTY'];
    let calls = 0;
    retryTransient(
      () => {
        calls++;
        const code = thrown[calls - 1];
        if (code !== undefined) {
          throw errno(code);
        }
      },
      { attempts: 5, delayMs: 1 },
    );
    expect(calls).toBe(4);
  });

  it('throws any other error at once', () => {
    for (const error of [errno('EACCES'), errno('ENOTDIR'), new Error('no code')]) {
      let calls = 0;
      expect(() => {
        retryTransient(
          () => {
            calls++;
            throw error;
          },
          { attempts: 5, delayMs: 1 },
        );
      }).toThrow(error);
      expect(calls).toBe(1);
    }
  });

  it('throws the last transient error once the attempts run out', () => {
    const errors: Error[] = [];
    let caught: unknown;
    try {
      retryTransient(
        () => {
          const error = errno(errors.length % 2 === 0 ? 'EPERM' : 'EBUSY');
          errors.push(error);
          throw error;
        },
        { attempts: 3, delayMs: 1 },
      );
    } catch (error) {
      caught = error;
    }
    expect(errors).toHaveLength(3);
    expect(caught).toBe(errors[2]);
  });
});

describe('removeDir', () => {
  it('removes a directory tree, and a missing one is no error', () => {
    const root = mkdtempSync(join(tmpdir(), 'golden-remove-'));
    mkdirSync(join(root, 'a', 'b'), { recursive: true });
    writeFileSync(join(root, 'a', 'b', 'file.txt'), 'x');
    removeDir(root);
    expect(existsSync(root)).toBe(false);
    removeDir(root);
    expect(existsSync(root)).toBe(false);
  });
});
