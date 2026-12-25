// Run one scenario under installed hooks, in a process of its own, and print what it saw.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { installHooks } from '../../src/hooks.ts';

const [scenario, tmp] = process.argv.slice(2);
if (scenario === undefined || tmp === undefined) {
  throw new Error('usage: native-child.ts <scenario> <tmpDir>');
}

const errorOf = (call: () => void): readonly (string | null)[] => {
  try {
    call();
    return [null, null];
  } catch (error) {
    return [(error as NodeJS.ErrnoException).code ?? null, (error as Error).message];
  }
};

if (scenario === 'load-env-file') {
  const original = process.loadEnvFile;
  const missing = join(tmp, 'missing.env');
  const plain = { name: original.name, length: original.length, missing: errorOf(() => original(missing)), wrong: errorOf(() => original(1 as never)) };
  const state = installHooks({ role: 'worker', allowedChild: () => false });
  process.chdir(tmp);
  process.loadEnvFile();
  process.loadEnvFile('a.env');
  process.loadEnvFile(Buffer.from(join(tmp, 'b.env')) as never);
  process.loadEnvFile(pathToFileURL(join(tmp, 'c.env')));
  const wrapped = {
    name: process.loadEnvFile.name,
    length: process.loadEnvFile.length,
    missing: errorOf(() => process.loadEnvFile(missing)),
    wrong: errorOf(() => process.loadEnvFile(1 as never)),
  };
  const loaded = [process.env['FROM_DEFAULT'], process.env['FROM_A'], process.env['FROM_B'], process.env['FROM_C']];
  process.stdout.write(JSON.stringify({ plain, wrapped, loaded, captured: state.drain() }));
} else {
  throw new Error(`unknown scenario: ${scenario}`);
}
