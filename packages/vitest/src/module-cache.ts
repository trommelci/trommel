// Vitest's persistent module cache, off from the command line while recording (DECISIONS 66 item 1).
// Vitest loads a custom reporter, and the coverage provider, before the provider's `initialize`, and
// a module from the cache is not transformed. `disableModuleCache` still covers a project that sets
// the option for itself.
import fs from 'node:fs';
import { dirname, join } from 'node:path';

interface CacheOption {
  /** The argument that turns the cache off. */
  readonly off: string;
  /** Every spelling of the same option. Vitest refuses a command that gives it twice. */
  readonly spelled: RegExp;
}

// Vitest 5 camel-cases `--fs-module-cache`; Vitest 4 reads no other spelling of a dotted name.
const VITEST_5: CacheOption = {
  off: '--fsModuleCache=false',
  spelled: /^--(?:no-)?fs-?[mM]odule-?[cC]ache(?:=.*)?$/,
};
const VITEST_4: CacheOption = {
  off: '--experimental.fsModuleCache=false',
  spelled: /^--(?:no-)?experimental\.fsModuleCache(?:=.*)?$/,
};

/**
 * The option for a Vitest version, or null. Vitest 3 has no persistent module cache, and neither
 * does 4.0 before 4.0.11, which would refuse the option as unknown. A version above 5 takes 5's.
 */
function optionFor(version: string): CacheOption | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match === null) {
    return null;
  }
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (major >= 5) {
    return VITEST_5;
  }
  return major === 4 && (minor > 0 || patch >= 11) ? VITEST_4 : null;
}

/** The version in the package.json beside Vitest's entry script, or null when it cannot be read. */
export function versionBeside(entry: string): string | null {
  try {
    const path = join(dirname(fs.realpathSync.native(entry)), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(path, 'utf8')) as { name?: unknown; version?: unknown };
    return pkg.name === 'vitest' && typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * Edit the main process's arguments, before Vitest parses them, so that the cache is off. The option
 * goes in front of `trommel record`'s coverage flags, which stand before the user's filters and `--`,
 * and the user's own spellings of it are taken out. A command without those flags is left alone.
 */
export function turnOffModuleCache(argv: string[], version: string | null): void {
  const option = version === null ? null : optionFor(version);
  const at = argv.indexOf('--coverage.enabled=true');
  if (option === null || at === -1) {
    return;
  }
  for (let i = argv.length - 1; i > at; i--) {
    const end = argv.indexOf('--');
    if ((end !== -1 && i > end) || !option.spelled.test(argv[i]!)) {
      continue;
    }
    // `--flag false` gives the value as an argument of its own.
    const value = argv[i + 1];
    argv.splice(i, !argv[i]!.includes('=') && (value === 'true' || value === 'false') ? 2 : 1);
  }
  argv.splice(at, 0, option.off);
}
