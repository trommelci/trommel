// The `@jsxImportSource` pragma (DECISIONS 44). With the JSX automatic runtime, a transformer turns
// JSX into calls it imports from `<source>/jsx-runtime` or `<source>/jsx-dev-runtime`, and a pragma
// in a comment names the source for its file, over any configured one. Where they read it differs:
// TypeScript reads only the file's leading comments, Babel any comment whose line starts with the
// pragma, esbuild, SWC and oxc any comment.
//
// This scanner does not lex. It reads every `@jsxImportSource <source>` in the text, inside a
// comment or not, so it finds more sources than any transformer uses and never fewer. A source it
// reads in a string is an extra edge, or an extra uncertainty when it resolves to nothing. Only a
// pragma that every transformer reads makes the configured source moot: one in the leading
// comments, on a comment line of its own in Babel's form.

export interface JsxImportSource {
  readonly source: string;
  /** 1-based line of the pragma. */
  readonly line: number;
}

export interface JsxImportSources {
  /** Each source a `@jsxImportSource` pragma may name, once, in order of appearance. */
  readonly sources: readonly JsxImportSource[];
  /** True when the leading comments hold a pragma that every transformer reads, so no configured source applies. */
  readonly certain: boolean;
}

/**
 * `@jsxImportSource` and its argument, in any case, the argument even on a later line (Babel's `\s+`
 * spans lines). It ends at whitespace or at a comment's end.
 */
const ANY_PRAGMA = /@jsximportsource\s+((?:(?!\*\/)\S)+)/gi;
/** Babel's test, the strictest: alone on its comment line, after an optional `*`, in exact case. */
const CERTAIN_LINE = /^\s*(?:\*\s*)?@jsxImportSource\s+(?:(?!\*\/)\S)+\s*$/;
const LINE_BREAK = /\r\n?|\n|\u2028|\u2029/g;

export function jsxImportSources(text: string): JsxImportSources {
  const sources: JsxImportSource[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(ANY_PRAGMA)) {
    const source = match[1]!;
    if (!seen.has(source)) {
      seen.add(source);
      sources.push({ source, line: lineAt(text, match.index) });
    }
  }
  return { sources, certain: sources.length > 0 && leadingComments(text).some((body) => body.split(LINE_BREAK).some((line) => CERTAIN_LINE.test(line))) };
}

/** The bodies of the comments before the first token, after a byte-order mark and a hashbang line. */
function leadingComments(text: string): string[] {
  const bodies: string[] = [];
  let at = text.startsWith('\uFEFF') ? 1 : 0;
  if (text.startsWith('#!', at)) {
    const end = text.slice(at).search(LINE_BREAK);
    at = end === -1 ? text.length : at + end;
  }
  for (;;) {
    while (at < text.length && /\s/.test(text[at]!)) {
      at++;
    }
    if (text.startsWith('//', at)) {
      const end = text.slice(at).search(LINE_BREAK);
      const close = end === -1 ? text.length : at + end;
      bodies.push(text.slice(at + 2, close));
      at = close;
    } else if (text.startsWith('/*', at)) {
      const close = text.indexOf('*/', at + 2);
      if (close === -1) {
        return bodies; // unterminated: the lexer's diagnostic makes the file uncertain anyway
      }
      bodies.push(text.slice(at + 2, close));
      at = close + 2;
    } else {
      return bodies;
    }
  }
}

function lineAt(text: string, offset: number): number {
  return (text.slice(0, offset).match(LINE_BREAK)?.length ?? 0) + 1;
}
