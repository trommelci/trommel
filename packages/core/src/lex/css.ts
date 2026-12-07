// What a stylesheet loads (DECISIONS 48): the import forms of CSS, Sass, Less, CSS modules and
// Tailwind, read by a small scanner of its own. It never parses a stylesheet: it skips comments and
// strings, finds the rules and functions that name another file, and reports each specifier, or null
// for one it cannot read (interpolation, a variable, an expression). The caller resolves them, and
// makes the stylesheet uncertain for a null and for a diagnostic, so nothing it cannot read is dropped.
//
// Recognised: `@import` (a string or `url()`, a comma list in Sass, Less's option group, media
// queries after it skipped), Sass's `@use`, `@forward` and `meta.load-css()`, CSS modules'
// `composes: … from` and `@value … from`, Less's `@plugin`, Tailwind's `@config`, `@plugin` and
// `@reference`, and `url()` anywhere else. An at-keyword followed by `:` is a Less variable.

export type StyleDialect = 'css' | 'scss' | 'sass' | 'less';

/** What a record is: an import of a stylesheet, of a module (`plugin`, `config`), or an asset (`url`). */
export type StyleRuleKind = 'import' | 'use' | 'forward' | 'load-css' | 'reference' | 'composes' | 'value' | 'plugin' | 'config' | 'url';

export interface StyleRecord {
  readonly kind: StyleRuleKind;
  /** The specifier with escapes decoded, or null when it is not a literal. */
  readonly specifier: string | null;
  /** 1-based line of the specifier, or of the rule when there is none. */
  readonly line: number;
}

export interface StyleDiagnostic {
  readonly code: 'unterminated-comment' | 'unterminated-string' | 'unterminated-url';
  readonly line: number;
}

export interface StyleScan {
  readonly records: readonly StyleRecord[];
  readonly diagnostics: readonly StyleDiagnostic[];
}

const DIALECTS: Readonly<Record<string, StyleDialect>> = { css: 'css', pcss: 'css', postcss: 'css', scss: 'scss', sass: 'sass', less: 'less' };

/** The dialect a stylesheet is scanned in, by extension; null for anything else, Stylus included. */
export function styleDialectOf(path: string): StyleDialect | null {
  const match = /\.([a-z]+)$/i.exec(path.slice(path.lastIndexOf('/') + 1));
  return match === null ? null : (DIALECTS[match[1]!.toLowerCase()] ?? null);
}

/** A stylesheet the graph builder scans when an import loads it. */
export function isStylesheet(path: string): boolean {
  return styleDialectOf(path) !== null;
}

const RULES: Readonly<Record<string, StyleRuleKind>> = {
  import: 'import',
  use: 'use',
  forward: 'forward',
  reference: 'reference',
  plugin: 'plugin',
  config: 'config',
  value: 'value',
};

type Token =
  | { readonly t: 'str'; readonly value: string | null; readonly line: number }
  | { readonly t: 'url'; readonly value: string | null; readonly line: number }
  | { readonly t: 'ident'; readonly text: string; readonly line: number }
  | { readonly t: 'at'; readonly name: string; readonly line: number }
  | { readonly t: 'punct'; readonly ch: string; readonly line: number };

const isIdentStart = (ch: string | undefined): boolean => ch !== undefined && (/[A-Za-z_-]/.test(ch) || ch.charCodeAt(0) >= 0x80);
const isIdentChar = (ch: string | undefined): boolean => ch !== undefined && (/[\w-]/.test(ch) || ch.charCodeAt(0) >= 0x80);
const isHex = (ch: string | undefined): boolean => ch !== undefined && /[0-9a-fA-F]/.test(ch);
const isSpace = (ch: string | undefined): boolean => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

class Tokenizer {
  readonly tokens: Token[] = [];
  readonly diagnostics: StyleDiagnostic[] = [];
  private i = 0;
  private line = 1;
  private readonly text: string;
  private readonly dialect: StyleDialect;

  constructor(text: string, dialect: StyleDialect) {
    this.text = text;
    this.dialect = dialect;
  }

  run(): void {
    const { text } = this;
    while (this.i < text.length) {
      const ch = text[this.i]!;
      const next = text[this.i + 1];
      if (ch === '\n') {
        this.line++;
        this.i++;
      } else if (isSpace(ch)) {
        this.i++;
      } else if (ch === '/' && next === '*') {
        const end = text.indexOf('*/', this.i + 2);
        if (end < 0) {
          this.diagnostics.push({ code: 'unterminated-comment', line: this.line });
          return;
        }
        this.advanceTo(end + 2);
      } else if (ch === '/' && next === '/' && this.dialect !== 'css') {
        const end = text.indexOf('\n', this.i);
        this.i = end < 0 ? text.length : end;
      } else if (ch === '"' || ch === "'") {
        this.tokens.push(this.string());
      } else if (ch === '@' && isIdentStart(next)) {
        const line = this.line;
        this.i++;
        this.tokens.push({ t: 'at', name: this.ident().toLowerCase(), line });
      } else if (isIdentStart(ch)) {
        const line = this.line;
        const name = this.ident();
        this.tokens.push(name.toLowerCase() === 'url' && text[this.i] === '(' ? this.url(line) : { t: 'ident', text: name, line });
      } else {
        this.tokens.push({ t: 'punct', ch, line: this.line });
        this.i++;
      }
    }
  }

  private advanceTo(end: number): void {
    for (; this.i < end; this.i++) {
      if (this.text[this.i] === '\n') {
        this.line++;
      }
    }
  }

  private ident(): string {
    const start = this.i;
    while (isIdentChar(this.text[this.i])) {
      this.i++;
    }
    return this.text.slice(start, this.i);
  }

  /** A quoted string at `i`; its value is null when it interpolates or does not end on its line. */
  private string(): Token {
    const { text } = this;
    const quote = text[this.i]!;
    const line = this.line;
    let value = '';
    let literal = true;
    this.i++;
    while (this.i < text.length) {
      const ch = text[this.i]!;
      if (ch === quote) {
        this.i++;
        return { t: 'str', value: literal ? value : null, line };
      }
      if (ch === '\n') {
        break;
      }
      if (ch === '\\') {
        value += this.escape();
        continue;
      }
      if (text[this.i + 1] === '{' && ((ch === '#' && (this.dialect === 'scss' || this.dialect === 'sass')) || (ch === '@' && this.dialect === 'less'))) {
        literal = false;
      }
      value += ch;
      this.i++;
    }
    this.diagnostics.push({ code: 'unterminated-string', line });
    return { t: 'str', value: null, line };
  }

  /** A backslash escape at `i`: a line continuation, a hex code point, or the next character itself. */
  private escape(): string {
    const { text } = this;
    const next = text[this.i + 1];
    if (next === undefined) {
      this.i++;
      return '';
    }
    if (next === '\n' || next === '\r' || next === '\f') {
      this.i += next === '\r' && text[this.i + 2] === '\n' ? 3 : 2;
      this.line++;
      return '';
    }
    if (isHex(next)) {
      let end = this.i + 1;
      while (end < this.i + 7 && isHex(text[end])) {
        end++;
      }
      const code = Number.parseInt(text.slice(this.i + 1, end), 16);
      this.i = end;
      if (text[this.i] === '\r' && text[this.i + 1] === '\n') {
        this.i += 2;
        this.line++;
      } else if (isSpace(text[this.i])) {
        this.advanceTo(this.i + 1);
      }
      return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '�' : String.fromCodePoint(code);
    }
    this.i += 2;
    return next;
  }

  /** `url(` at `i` after the name: a quoted or bare argument; null for anything else. */
  private url(line: number): Token {
    const { text } = this;
    this.i++; // (
    this.skipSpace();
    if (text[this.i] === '"' || text[this.i] === "'") {
      const string = this.string();
      this.skipSpace();
      if (text[this.i] === ')') {
        this.i++;
        return { t: 'url', value: string.t === 'str' ? string.value : null, line };
      }
      return this.skipArgument(line);
    }
    let value = '';
    while (this.i < text.length) {
      const ch = text[this.i]!;
      if (ch === ')') {
        this.i++;
        return { t: 'url', value: value.trimEnd(), line };
      }
      if (ch === '(' || ch === '"' || ch === "'" || ch === '$' || ch === '\n' || (ch === '#' && text[this.i + 1] === '{') || (ch === '@' && this.dialect === 'less')) {
        return this.skipArgument(line);
      }
      if (ch === '\\') {
        value += this.escape();
        continue;
      }
      value += ch;
      this.i++;
    }
    this.diagnostics.push({ code: 'unterminated-url', line });
    return { t: 'url', value: null, line };
  }

  /** Skips the rest of a `url(` argument it cannot read, to the bracket that closes it. */
  private skipArgument(line: number): Token {
    const { text } = this;
    let depth = 1;
    while (this.i < text.length) {
      const ch = text[this.i]!;
      if (ch === '"' || ch === "'") {
        this.string();
        continue;
      }
      if (ch === '(') {
        depth++;
      } else if (ch === ')' && --depth === 0) {
        this.i++;
        return { t: 'url', value: null, line };
      } else if (ch === '\n') {
        this.line++;
      }
      this.i++;
    }
    this.diagnostics.push({ code: 'unterminated-url', line });
    return { t: 'url', value: null, line };
  }

  private skipSpace(): void {
    while (isSpace(this.text[this.i])) {
      this.advanceTo(this.i + 1);
    }
  }
}

const isPunct = (token: Token | undefined, ch: string): boolean => token !== undefined && token.t === 'punct' && token.ch === ch;
const isIdent = (token: Token | undefined, text: string): boolean => token !== undefined && token.t === 'ident' && token.text === text;

/** The specifier a token gives: a string's or a `url()`'s value; null for any other token. */
function specifierOf(token: Token | undefined): string | null {
  return token !== undefined && (token.t === 'str' || token.t === 'url') ? token.value : null;
}

export function scanStylesheet(text: string, dialect: StyleDialect): StyleScan {
  const tokenizer = new Tokenizer(text, dialect);
  tokenizer.run();
  const { tokens } = tokenizer;
  const records: StyleRecord[] = [];
  const record = (kind: StyleRuleKind, token: Token | undefined, fallback: number): void => {
    records.push({ kind, specifier: specifierOf(token), line: token?.line ?? fallback });
  };

  /** The end of a rule's prelude or a declaration's value: `;`, `{` or `}` outside brackets, or a line end in the indented syntax. */
  const endOf = (from: number, stops: string): number => {
    let depth = 0;
    for (let j = from; j < tokens.length; j++) {
      const token = tokens[j]!;
      if (token.t === 'punct') {
        if (token.ch === '(' || token.ch === '[') {
          depth++;
        } else if ((token.ch === ')' || token.ch === ']') && depth > 0) {
          depth--;
        } else if (depth === 0 && stops.includes(token.ch)) {
          return j;
        }
      }
      if (dialect === 'sass' && depth === 0 && j > 0 && token.line > tokens[j - 1]!.line) {
        return j;
      }
    }
    return tokens.length;
  };

  /** Splits tokens at commas outside brackets. */
  const parts = (list: readonly Token[]): Token[][] => {
    const out: Token[][] = [[]];
    let depth = 0;
    for (const token of list) {
      if (isPunct(token, '(') || isPunct(token, '[')) {
        depth++;
      } else if ((isPunct(token, ')') || isPunct(token, ']')) && depth > 0) {
        depth--;
      } else if (depth === 0 && isPunct(token, ',')) {
        out.push([]);
        continue;
      }
      out[out.length - 1]!.push(token);
    }
    return out;
  };

  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k]!;
    if (token.t === 'at') {
      const kind = RULES[token.name];
      if (kind === undefined || isPunct(tokens[k + 1], ':')) {
        continue; // another rule, or a Less variable named like one
      }
      const end = endOf(k + 1, ';{}');
      const prelude = tokens.slice(k + 1, end);
      if (kind === 'import') {
        parts(prelude).forEach((part, index) => {
          let first = 0;
          if (isPunct(part[0], '(')) {
            // Less's option group, `(reference, optional)`
            while (first < part.length && !isPunct(part[first], ')')) {
              first++;
            }
            first++;
          }
          const head = part[first];
          if (head !== undefined && (head.t === 'str' || head.t === 'url')) {
            record(kind, head, token.line);
          } else if (index === 0) {
            record(kind, undefined, token.line);
          }
          // a later part that starts with anything else continues a media query list
        });
      } else if (kind === 'value') {
        const from = prelude.findIndex((item) => isIdent(item, 'from'));
        if (from >= 0) {
          const source = prelude[from + 1];
          record(kind, source?.t === 'str' ? source : undefined, prelude[from]!.line);
        }
      } else {
        record(kind, prelude[0]?.t === 'str' ? prelude[0] : undefined, token.line);
      }
      k = end - 1;
    } else if (token.t === 'ident' && token.text.toLowerCase() === 'composes' && isPunct(tokens[k + 1], ':')) {
      const end = endOf(k + 2, ';}');
      for (let j = k + 2; j < end; j++) {
        if (isIdent(tokens[j], 'from')) {
          const source = tokens[j + 1];
          if (!isIdent(source, 'global')) {
            record('composes', source?.t === 'str' ? source : undefined, tokens[j]!.line);
          }
        }
      }
      k = end - 1;
    } else if (token.t === 'ident' && token.text.toLowerCase() === 'load-css' && isPunct(tokens[k + 1], '(')) {
      const argument = tokens[k + 2];
      const after = tokens[k + 3];
      record('load-css', argument?.t === 'str' && (isPunct(after, ')') || isPunct(after, ',')) ? argument : undefined, token.line);
    } else if (token.t === 'url') {
      record('url', token, token.line);
    }
  }
  return { records, diagnostics: tokenizer.diagnostics };
}
