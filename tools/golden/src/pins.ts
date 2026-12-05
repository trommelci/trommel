// repos.json: the six corpus repositories the golden graphs are built from. Parsed with JSON.parse and
// checked by hand, as packages/cli/src/config.ts does. A pin names a commit and its tree, so a moved
// branch or a rewritten history is caught, never followed.

export interface Pin {
  readonly name: string;
  readonly url: string;
  readonly commit: string;
  readonly tree: string;
  readonly objectFormat: 'sha1' | 'sha256';
}

export class PinError extends Error {
  override readonly name = 'PinError';
}

const FIELDS = ['name', 'url', 'commit', 'tree', 'objectFormat'];
const NAME = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const HEX_LENGTH = { sha1: 40, sha256: 64 } as const;

/** `'honojs/hono'` becomes `'honojs__hono'`: one flat directory per repository. */
export function dirName(pin: Pin): string {
  return pin.name.replace('/', '__');
}

export function parsePins(text: string): Pin[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new PinError(`repos.json is not valid JSON (${(error as Error).message})`);
  }
  if (!isRecord(value) || !Array.isArray(value['repos']) || value['repos'].length === 0) {
    throw new PinError('repos.json must be an object with a non-empty "repos" array');
  }
  const pins: Pin[] = [];
  const seen = new Set<string>();
  value['repos'].forEach((entry: unknown, index: number) => {
    const pin = parsePin(entry, index);
    if (seen.has(pin.name)) {
      throw new PinError(`${pin.name} is listed twice`);
    }
    seen.add(pin.name);
    pins.push(pin);
  });
  return pins;
}

function parsePin(entry: unknown, index: number): Pin {
  if (!isRecord(entry)) {
    throw new PinError(`repos[${index}] must be an object`);
  }
  const label = typeof entry['name'] === 'string' ? entry['name'] : `repos[${index}]`;
  const fail = (field: string, what: string): never => {
    throw new PinError(`${label}: ${field} ${what}`);
  };
  for (const key of Object.keys(entry)) {
    if (!FIELDS.includes(key)) {
      fail(key, 'is an extra field');
    }
  }
  for (const field of FIELDS) {
    if (typeof entry[field] !== 'string') {
      fail(field, 'must be a string');
    }
  }
  const { name, url, commit, tree, objectFormat } = entry as unknown as Record<keyof Pin, string>;
  if (!NAME.test(name)) {
    fail('name', 'must be <owner>/<repo>');
  }
  if (url !== `https://github.com/${name}.git`) {
    fail('url', `must be https://github.com/${name}.git`);
  }
  if (objectFormat !== 'sha1' && objectFormat !== 'sha256') {
    return fail('objectFormat', 'must be sha1 or sha256');
  }
  const length = HEX_LENGTH[objectFormat];
  const hex = new RegExp(`^[0-9a-f]{${length}}$`);
  for (const [field, hash] of [['commit', commit], ['tree', tree]] as const) {
    if (!hex.test(hash)) {
      fail(field, `must be ${length} lowercase hex characters for ${objectFormat}`);
    }
  }
  return { name, url, commit, tree, objectFormat };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
