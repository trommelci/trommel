// Repository-relative POSIX path normalization across POSIX paths, Windows paths, and file: URLs.
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const WINDOWS_DRIVE = /^([a-zA-Z]):(\/.*)?$/;
const WINDOWS_UNC = /^\/\/([^/]+)\/([^/]+)(\/.*)?$/;
const WINDOWS_UNC_DEVICE = /^\/\/\?\/UNC\//i;
const WINDOWS_DEVICE = /^\/\/[?.]\//;
const WINDOWS_ROOT = /^(?:[a-zA-Z]:(?:[/\\]|$)|\\\\|\/\/)/;
const FILE_SCHEME = /^file:\//i;

/** Whether a path has a Windows root: a drive, or a UNC share. */
export function isWindowsForm(path: string): boolean {
  return WINDOWS_ROOT.test(path);
}

function normalizeAbsolute(raw: string, windows: boolean): string | null {
  if (windows) {
    let slash = raw.replaceAll('\\', '/');
    if (WINDOWS_UNC_DEVICE.test(slash)) {
      slash = `//${slash.slice('//?/UNC/'.length)}`;
    } else if (WINDOWS_DEVICE.test(slash)) {
      slash = slash.slice('//?/'.length);
    }
    if (slash.startsWith('//')) {
      const unc = WINDOWS_UNC.exec(slash);
      if (unc === null) {
        return null;
      }
      const normalized = posix.normalize(unc[3] ?? '/');
      const trimmed = normalized === '/' ? '' : normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
      return `//${unc[1]!}/${unc[2]!}${trimmed}`;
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
  if (!raw.startsWith('/')) {
    return null;
  }
  const normalized = posix.normalize(raw);
  return normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

function parseTarget(location: string, windows: boolean): string | null {
  let target = location;
  if (FILE_SCHEME.test(location)) {
    try {
      target = fileURLToPath(location, { windows });
    } catch {
      return null;
    }
  }
  return normalizeAbsolute(target, windows);
}

/** Whether `location` is an absolute path or `file:` URL in `root`'s form (POSIX vs Windows). */
export function isAbsolutePathForRoot(root: string, location: string): boolean {
  const windows = isWindowsForm(root);
  if (normalizeAbsolute(root, windows) === null) {
    return false;
  }
  return parseTarget(location, windows) !== null;
}

// The answers for one root. A run's evidence names the same files for every record.
let known: { readonly root: string; readonly paths: Map<string, string | null> } = { root: '', paths: new Map() };

/**
 * Turn an absolute POSIX path, Windows path, or `file:` URL into a repository-relative POSIX path
 * under `root` (`''` for the root itself), or `null` if it lies outside `root`.
 */
export function toRepoPath(root: string, location: string): string | null {
  if (known.root !== root) {
    known = { root, paths: new Map() };
  }
  let path = known.paths.get(location);
  if (path === undefined) {
    path = repoPathOf(root, location);
    known.paths.set(location, path);
  }
  return path;
}

function repoPathOf(root: string, location: string): string | null {
  const windows = isWindowsForm(root);
  const base = normalizeAbsolute(root, windows);
  if (base === null) {
    return null;
  }
  const normTarget = parseTarget(location, windows);
  if (normTarget === null) {
    return null;
  }
  const equalPrefix = (a: string, b: string): boolean => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (normTarget.length === base.length && equalPrefix(normTarget, base)) {
    return '';
  }
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return normTarget.length >= prefix.length && equalPrefix(normTarget.slice(0, prefix.length), prefix)
    ? normTarget.slice(prefix.length)
    : null;
}
