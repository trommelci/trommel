// The check's own glob matcher, which matches letter case exactly on every OS. Node's
// path.matchesGlob ignores case in wildcard segments on Windows and macOS, and the check must give
// the same answer on every OS. It shares no code with Trommel's matcher.
//
// It reads the syntax that import.meta.glob and workspace patterns use:
// - `*` within one segment, `?` for one character, and `[...]` classes, negated by `!` or `^`;
// - `**` as a whole segment, for any number of segments, none included;
// - `{a,b}` alternation, nested or across segments.
// As in those tools by default, a wildcard never matches the leading `.` of a name. Any other
// syntax (escapes, extglobs, POSIX classes, brace ranges) throws, so the check fails instead of
// guessing.

export class GlobError extends Error {
  override readonly name = 'GlobError';
}

function fail(pattern: string, what: string): never {
  throw new GlobError(`unsupported glob syntax in ${JSON.stringify(pattern)}: ${what}`);
}

const UNSUPPORTED: readonly (readonly [RegExp, string])[] = [
  [/\\/, 'a backslash'],
  [/[@+!?*]\(/, 'an extglob'],
  [/\[:/, 'a POSIX class'],
];

/** The plain patterns that `{a,b}` alternation stands for. */
const expand = (pattern: string, whole: string): string[] => {
  const open = pattern.indexOf('{');
  if (open < 0) {
    if (pattern.includes('}')) fail(whole, 'an unmatched }');
    return [pattern];
  }
  const cuts = [open];
  let depth = 0;
  for (let i = open; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '{') {
      depth++;
    } else if (c === ',' && depth === 1) {
      cuts.push(i);
    } else if (c === '}' && --depth === 0) {
      if (cuts.length === 1) fail(whole, 'a brace group without a comma');
      cuts.push(i);
      const head = pattern.slice(0, open);
      const tail = pattern.slice(i + 1);
      return cuts.slice(1).flatMap((cut, k) => expand(head + pattern.slice(cuts[k]! + 1, cut) + tail, whole));
    }
  }
  return fail(whole, 'an unclosed {');
};

type Segment = RegExp | '**';

const segmentOf = (text: string, whole: string): Segment => {
  if (text === '**') return '**';
  let source = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '*') {
      while (text[i + 1] === '*') i++;
      source += '[^/]*';
    } else if (c === '?') {
      source += '[^/]';
    } else if (c === '[') {
      const close = text.indexOf(']', i + 2);
      if (close < 0) fail(whole, 'an unclosed [');
      const body = text.slice(i + 1, close);
      const negated = body.startsWith('!') || body.startsWith('^');
      const members = negated ? body.slice(1) : body;
      if (members === '') fail(whole, 'an empty class');
      source += `[${negated ? '^' : ''}${members.replace(/[\]^[]/g, '\\$&')}]`;
      i = close;
    } else {
      source += c.replace(/[.*+?^${}()|[\]/]/g, '\\$&');
    }
  }
  try {
    // A wildcard never matches a name's leading dot; only a literal dot does.
    return new RegExp(`^${text.startsWith('.') ? '' : '(?!\\.)'}${source}$`);
  } catch {
    return fail(whole, `the segment ${JSON.stringify(text)}`);
  }
};

const matchFrom = (segments: readonly Segment[], parts: readonly string[], s: number, p: number): boolean => {
  if (s === segments.length) return p === parts.length;
  const segment = segments[s]!;
  if (segment === '**') {
    for (let q = p; ; q++) {
      if (matchFrom(segments, parts, s + 1, q)) return true;
      if (q === parts.length || parts[q]!.startsWith('.')) return false;
    }
  }
  return p < parts.length && segment.test(parts[p]!) && matchFrom(segments, parts, s + 1, p + 1);
};

/** A test of repository paths against `pattern`. Throws a GlobError on syntax it does not read. */
export function globMatcher(pattern: string): (path: string) => boolean {
  for (const [syntax, what] of UNSUPPORTED) {
    if (syntax.test(pattern)) fail(pattern, what);
  }
  const alternatives = expand(pattern, pattern).map((plain) => plain.split('/').map((text) => segmentOf(text, pattern)));
  return (path) => {
    const parts = path.split('/');
    return alternatives.some((segments) => matchFrom(segments, parts, 0, 0));
  };
}
