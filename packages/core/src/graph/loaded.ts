// Files that an import loads and the engine does not lex (DECISIONS 48; the foundation review's M6,
// probe 3). The graph builder asks two things of each such target, once per file however many
// importers it has:
// - What kind it is. Data (JSON, images, fonts, other assets) cannot name another file, so its
//   bytes are the whole dependency. A stylesheet is scanned. Anything else may run code whose
//   imports the engine cannot see: a `.vue`, `.svelte`, `.astro`, `.mdx`, `.md` or `.html` file a
//   bundler compiles, or a file of any other or no extension, which Node's CommonJS loader runs as
//   JavaScript. Such a file is uncertain, and its importers reach its `u:` node.
// - For a stylesheet, what it loads (lex/css.ts), each specifier resolved to every candidate a
//   preprocessor may pick. A candidate that is not there is a ⊥ node, so it is seen if it appears.
import { scanStylesheet, styleDialectOf, type StyleDialect, type StyleRecord, type StyleRuleKind } from '../lex/css.ts';
import type { ImportRecord } from '../lex/ts.ts';
import { dirname, joinPath, type Resolution, type Resolver, type Vfs } from '../resolve/resolver.ts';

/**
 * Data that no runner loads as code and that cannot name another file: JSON and other parsed data,
 * native addons, and the asset types Vite serves as URLs (images, media, fonts, PDF, text).
 * WebAssembly is not here: under the ES module integration its imports are module specifiers.
 */
const DATA =
  /\.(?:json|json5|jsonc|webmanifest|map|ya?ml|toml|csv|tsv|txt|node|pdf|a?png|jpe?g|jfif|pjpeg|pjp|gif|bmp|ico|cur|webp|avif|jxl|tiff?|heic|heif|svg|woff2?|ttf|otf|eot|mp3|mp4|m4a|m4v|webm|ogg|oga|ogv|wav|flac|aac|opus|mov|avi|vtt)$/i;

export type LoadedKind = 'stylesheet' | 'data' | 'code';

/** The kind of a loaded file that is no JavaScript or TypeScript module. */
export function loadedKind(path: string): LoadedKind {
  if (styleDialectOf(path) !== null) {
    return 'stylesheet';
  }
  return DATA.test(path.slice(path.lastIndexOf('/') + 1)) ? 'data' : 'code';
}

/** Why a loaded file whose imports are not read is uncertain. */
export function unlexedCause(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const what = dot > 0 ? `${name.slice(dot)} file` : 'file with no extension';
  return `a ${what} that is imported is not lexed, so its own imports are unknown`;
}

export interface StylesheetImport {
  /** The record as `addResolution` reads it: kind, specifier and line. */
  readonly record: ImportRecord;
  readonly resolution: Resolution;
  /** Whether the targets are loaded as stylesheets or modules, and so followed in turn; a `url()` names an asset. */
  readonly loads: boolean;
}

/** A cause for the stylesheet's `u:` node. */
export interface StylesheetCause {
  readonly cause: string;
}

const LABELS: Readonly<Record<StyleRuleKind, string>> = {
  import: '@import',
  use: '@use',
  forward: '@forward',
  'load-css': 'load-css()',
  reference: '@reference',
  composes: 'composes',
  value: '@value',
  plugin: '@plugin',
  config: '@config',
  url: 'url()',
};

/** What a loaded stylesheet loads: each record resolved, or a cause that makes the stylesheet uncertain. */
export function stylesheetImports(path: string, bytes: Uint8Array, resolver: Resolver, vfs: Vfs): (StylesheetImport | StylesheetCause)[] {
  const dialect = styleDialectOf(path)!;
  const out: (StylesheetImport | StylesheetCause)[] = [];
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('utf-8').decode(bytes);
    out.push({ cause: 'line 1: stylesheet invalid-utf8' });
  }
  const scan = scanStylesheet(text, dialect);
  for (const diagnostic of scan.diagnostics) {
    out.push({ cause: `line ${diagnostic.line}: stylesheet ${diagnostic.code}` });
  }
  for (const record of scan.records) {
    const item = resolveRecord(path, dialect, record, resolver, vfs);
    if (item !== null) {
      out.push(item);
    }
  }
  return out;
}

const SCHEME = /^[a-z][\w+.-]*:/i;
const NO_EVIDENCE = { targets: [], absent: [], dirs: [], configs: [] } as const;

function resolveRecord(from: string, dialect: StyleDialect, record: StyleRecord, resolver: Resolver, vfs: Vfs): StylesheetImport | StylesheetCause | null {
  const { kind, specifier, line } = record;
  const where = `line ${line}`;
  if (specifier === null) {
    return { cause: `${where}: a stylesheet ${LABELS[kind]} with a non-literal specifier` };
  }
  const as = (importKind: 'static' | 'url', resolution: Resolution, loads: boolean): StylesheetImport => ({
    record: { kind: importKind, specifier, line, start: 0, end: 0 },
    resolution,
    loads,
  });
  if (kind === 'url') {
    // An asset next to the stylesheet, as a module-relative URL is (DECISIONS 26). A data URI, a
    // fragment, a URL with a scheme and a root-relative or `~` path name no file beside it: the
    // bundler serves them as they are, or they are data, and data loads nothing.
    if (specifier === '' || SCHEME.test(specifier) || /^[/#~]/.test(specifier)) {
      return null;
    }
    return as('url', resolver.resolve({ from, specifier, kind: 'url' }), false);
  }
  if (specifier.startsWith('sass:')) {
    return null; // Sass's built-in modules
  }
  // Every runner tries a stylesheet specifier relative to the stylesheet first (Sass, Less,
  // postcss-import, and Vite with `preferRelative`); one that is not `./` or `../` may then name a
  // package. `~` and Sass's `pkg:` name only a package.
  let bare: string | null = null;
  let relative = true;
  if (specifier.startsWith('pkg:') || specifier.startsWith('~')) {
    bare = specifier.slice(specifier.startsWith('~') ? 1 : 4);
    relative = false;
    if (bare.startsWith('/') || bare === '') {
      return { cause: `${where}: ${specifier} is unresolved (an alias)` };
    }
  } else if (SCHEME.test(specifier) || specifier.startsWith('//')) {
    return { cause: `${where}: ${specifier} is unresolved (not a repository path)` };
  } else if (specifier.startsWith('/')) {
    return { cause: `${where}: ${specifier} is unresolved (root-relative)` };
  } else if (!/^\.\.?(?:\/|$)/.test(specifier)) {
    bare = specifier;
  }

  if (kind === 'plugin' || kind === 'config') {
    // A JavaScript module: a Less or Tailwind plugin, or Tailwind's config.
    const resolutions: Resolution[] = [];
    if (relative) {
      resolutions.push(resolver.resolve({ from, specifier: bare === null ? specifier : `./${specifier}`, kind: 'static' }));
    }
    if (bare !== null) {
      resolutions.push(resolver.resolve({ from, specifier: bare, kind: 'static' }));
    }
    return as('static', merge(resolutions), true);
  }

  const targets: string[] = [];
  const absent: string[] = [];
  if (relative) {
    const base = joinPath(dirname(from), specifier);
    if (base === null) {
      return { cause: `${where}: ${specifier} is unresolved (outside repository)` };
    }
    for (const candidate of candidatesOf(base, dialect, kind)) {
      if (belowSymlink(vfs, candidate)) {
        return { cause: `${where}: ${specifier} is unresolved (symlinked directory)` };
      }
      const entry = vfs.kind(candidate);
      if (entry === 'symlink' || entry === 'submodule') {
        return { cause: `${where}: ${specifier} is unresolved (${entry})` };
      }
      (entry === 'file' ? targets : absent).push(candidate);
    }
    if (targets.some((target) => target.endsWith('/package.json'))) {
      // postcss-import reads a package directory's `style` field, which nothing here reads.
      return { cause: `${where}: ${specifier} is unresolved (package directory)` };
    }
  }
  if (targets.length > 0 || bare === null) {
    const kindOf = targets.length > 0 ? 'file' : 'unresolved';
    return as(
      'static',
      {
        kind: kindOf,
        targets,
        absent,
        dirs: [],
        configs: [],
        globs: [],
        hubs: [],
        direct: { ...NO_EVIDENCE, targets, absent },
        ...(kindOf === 'unresolved' ? { reason: 'not found' } : {}),
      },
      true,
    );
  }
  const found = resolver.resolve({ from, specifier: bare, kind: 'static' });
  if (found.targets.length > 0) {
    // A workspace package or a path alias: a stylesheet resolver reads `style` and `sass` fields
    // and conditions that the module resolver does not.
    return { cause: `${where}: ${specifier} is unresolved (a package stylesheet entry)` };
  }
  return as('static', { ...found, absent: union(found.absent, absent), direct: { ...found.direct, absent: union(found.direct.absent, absent) } }, true);
}

/**
 * Every file a preprocessor may load for `base`: the path itself; for Sass the partial `_name`,
 * each extension, import-only files and index files; for Less and plain CSS the extension; for
 * plain CSS (postcss-import) an index file and a package directory's package.json.
 */
function candidatesOf(base: string, dialect: StyleDialect, kind: StyleRuleKind): string[] {
  const list = [base];
  if (kind === 'composes' || kind === 'value') {
    return list;
  }
  const slash = base.lastIndexOf('/');
  const dir = base.slice(0, slash + 1);
  const name = base.slice(slash + 1);
  if (dialect === 'scss' || dialect === 'sass') {
    if (/\.(?:scss|sass|css)$/i.test(name)) {
      list.push(`${dir}_${name}`);
      return list;
    }
    const extensions = [...(kind === 'import' ? ['.import.scss', '.import.sass'] : []), '.scss', '.sass', '.css'];
    for (const extension of extensions) {
      list.push(`${base}${extension}`, `${dir}_${name}${extension}`);
    }
    for (const extension of extensions) {
      list.push(`${base}/_index${extension}`, `${base}/index${extension}`);
    }
    return list;
  }
  if (dialect === 'less') {
    if (!/\.(?:less|css)$/i.test(name)) {
      list.push(`${base}.less`);
    }
    return list;
  }
  if (!/\.css$/i.test(name)) {
    list.push(`${base}.css`, `${base}/index.css`, `${base}/package.json`);
  }
  return list;
}

function belowSymlink(vfs: Vfs, path: string): boolean {
  for (let dir = dirname(path); dir !== ''; dir = dirname(dir)) {
    if (vfs.kind(dir) === 'symlink') {
      return true;
    }
  }
  return false;
}

/** Several resolutions of one specifier as one: what any of them recorded, a file if any found one. */
function merge(resolutions: readonly Resolution[]): Resolution {
  const all = <T>(pick: (resolution: Resolution) => readonly T[]): T[] => [...new Set(resolutions.flatMap(pick))];
  const targets = all((resolution) => resolution.targets).sort(compareStrings);
  const packageName = resolutions.find((resolution) => resolution.packageName !== undefined)?.packageName;
  const kind = targets.length > 0 ? 'file' : packageName !== undefined ? 'external' : 'unresolved';
  const reason = resolutions.find((resolution) => resolution.reason !== undefined)?.reason ?? 'not found';
  return {
    kind,
    targets,
    absent: all((resolution) => resolution.absent).sort(compareStrings),
    dirs: all((resolution) => resolution.dirs).sort(compareStrings),
    configs: all((resolution) => resolution.configs).sort(compareStrings),
    globs: [...new Map(resolutions.flatMap((resolution) => resolution.globs).map((glob) => [glob.key, glob])).values()],
    hubs: all((resolution) => resolution.hubs).sort(compareStrings),
    direct: {
      targets: all((resolution) => resolution.direct.targets).sort(compareStrings),
      absent: all((resolution) => resolution.direct.absent).sort(compareStrings),
      dirs: all((resolution) => resolution.direct.dirs).sort(compareStrings),
      configs: all((resolution) => resolution.direct.configs).sort(compareStrings),
    },
    ...(packageName === undefined ? {} : { packageName }),
    ...(kind === 'unresolved' ? { reason } : {}),
    ...(resolutions.some((resolution) => resolution.uncertain === true) ? { uncertain: true as const } : {}),
  };
}

function union(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort(compareStrings);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
