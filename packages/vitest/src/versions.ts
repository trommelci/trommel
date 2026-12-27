export interface PoolSettings {
  readonly pool: string;
  readonly isolate: boolean;
  readonly rootPoolIsolate: boolean;
  readonly single: boolean;
  readonly matchGlobs: boolean;
}

export interface MajorSupport {
  readonly isolates: (settings: PoolSettings) => boolean;
  readonly clearing: boolean;
}

function parseMajor(version: string): number {
  const match = /^(\d+)/.exec(version.trim());
  if (match === null) {
    throw new Error(`unsupported Vitest version ${JSON.stringify(version)}`);
  }
  return Number(match[1]);
}

/** Return isolation and cause-clearing rules for a Vitest major (DECISIONS 66 item 1). */
export function supportFor(vitestVersion: string): MajorSupport {
  const major = parseMajor(vitestVersion);
  if (major < 3) {
    throw new Error(`Vitest ${vitestVersion} is not supported; Vitest 3.0 or newer is required`);
  }
  if (major === 3) {
    return {
      clearing: true,
      isolates: (s) =>
        (s.pool === 'forks' || s.pool === 'threads') &&
        s.rootPoolIsolate &&
        !s.single &&
        !s.matchGlobs,
    };
  }
  return {
    clearing: false,
    isolates: (s) => (s.pool === 'forks' || s.pool === 'threads') && s.isolate,
  };
}
