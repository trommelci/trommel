// Repository-relative POSIX path normalization across POSIX paths, Windows paths, and file: URLs.
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const WINDOWS_DRIVE = /^([a-zA-Z]):(\/.*)?$/;
const WINDOWS_ROOT = /^(?:[a-zA-Z]:(?:[/\\]|$)|\\\\|\/\/)/;
const FILE_SCHEME = /^file:/i;

function isWindowsForm(path: string): boolean {
  return WINDOWS_ROOT.test(path);
}

function normalizeAbsolute(raw: string, windows: boolean): string | null {
  const slash = windows ? raw.replaceAll('\\', '/') : raw;
  if (windows) {
    if (slash.startsWith('//')) {
      const normalized = posix.normalize(slash.slice(2));
      if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
        return null;
      }
      const trimmed = normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
      return `//${trimmed}`;
    }
    const drive = WINDOWS_DRIVE.exec(slash);
    if (drive === null) {
      return null;
    }
    const rest = drive[2];
    if (rest === undefined) {
      return null;
    }
    const normalized = posix.normalize(rest);
    const trimmed = normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
    return `${drive[1]!.toUpperCase()}:${trimmed}`;
  }
  if (!slash.startsWith('/')) {
    return null;
  }
  const normalized = posix.normalize(slash);
  return normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

/**
 * Turn an absolute POSIX path, Windows path, or `file:` URL into a repository-relative POSIX path
 * under `root` (`''` for the root itself), or `null` if it lies outside `root`.
 */
export function toRepoPath(root: string, location: string): string | null {
  const windows = isWindowsForm(root);
  const base = normalizeAbsolute(root, windows);
  if (base === null) {
    return null;
  }
  let target = location;
  if (FILE_SCHEME.test(location)) {
    try {
      target = fileURLToPath(location, { windows });
    } catch {
      return null;
    }
  }
  const normTarget = normalizeAbsolute(target, windows);
  if (normTarget === null) {
    return null;
  }
  if (normTarget === base) {
    return '';
  }
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return normTarget.startsWith(prefix) ? normTarget.slice(prefix.length) : null;
}
