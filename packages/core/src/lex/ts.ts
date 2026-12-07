// Import extraction for TypeScript and JavaScript (architecture §3.2, ADR-0002). This is a
// lexer, not a parser: it tracks exactly what decides whether text is code — strings, template
// literals (with an interpolation stack), regex versus division, comments and JSX — and a small
// recognizer reads import forms off the token stream. Uncertainty is never silent: a specifier
// that is not a literal yields a record with `specifier: null`, and any state the lexer cannot
// close cleanly (unterminated literal, unbalanced bracket, unparseable import) is a diagnostic
// that marks the whole file uncertain.

export type Dialect = 'ts' | 'tsx' | 'js';

export type ImportKind =
  | 'static'
  | 'side-effect'
  | 'reexport'
  | 'dynamic'
  | 'require'
  | 'require-resolve'
  | 'import-equals'
  | 'glob'
  | 'meta-resolve'
  | 'url'
  | 'mock'
  | 'actual';

export interface ImportRecord {
  readonly kind: ImportKind;
  /** The specifier with escapes decoded, or null when it is not a literal. */
  readonly specifier: string | null;
  /** 1-based line of the statement or call that holds the import. */
  readonly line: number;
  /** UTF-16 offsets of the specifier literal (quotes included), or of the keyword when non-literal. */
  readonly start: number;
  readonly end: number;
  /** `import type` / `export type`: erased in every configuration. */
  readonly typeOnly?: true;
  /** Every named specifier carries `type`; still an edge, because `verbatimModuleSyntax` keeps `import {}`. */
  readonly inlineTypeOnly?: true;
  /** `import.meta.glob` patterns; null when they are not all literals. */
  readonly patterns?: readonly string[] | null;
  readonly query?: string;
  readonly base?: string;
}

export type DiagnosticCode =
  | 'unterminated-string'
  | 'unterminated-template'
  | 'unterminated-comment'
  | 'unterminated-jsx'
  | 'jsx-syntax'
  | 'unbalanced'
  | 'unrecognized-import'
  | 'ambiguous-slash'
  | 'too-deep'
  | 'invalid-utf8';

export interface LexDiagnostic {
  readonly code: DiagnosticCode;
  readonly line: number;
}

export interface LexResult {
  readonly imports: ImportRecord[];
  readonly diagnostics: LexDiagnostic[];
  /** True when any diagnostic was raised: the file's imports may be incomplete. */
  readonly uncertain: boolean;
  /** 1-based line of the first JSX element, if any: the JSX automatic runtime imports for it (DECISIONS 44). */
  readonly jsx?: number;
}

export function dialectOf(path: string): Dialect {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) {
    return 'tsx';
  }
  return /\.[mc]?ts$/.test(lower) ? 'ts' : 'js';
}

export function lexImports(source: string, dialect: Dialect): LexResult {
  const scanner = new Scanner(source, dialect !== 'ts', dialect === 'tsx');
  scanner.scanJs(false);
  const imports = recognize(scanner);
  const diagnostics = scanner.diagnostics.map(({ code, offset }) => ({ code, line: scanner.lineAt(offset) }));
  return { imports, diagnostics, uncertain: diagnostics.length > 0, ...(scanner.firstJsx < 0 ? {} : { jsx: scanner.lineAt(scanner.firstJsx) }) };
}

/** Decodes UTF-8 (a byte-order mark is ignored); bytes that are not valid UTF-8 make the file uncertain. */
export function lexImportsFromBytes(bytes: Uint8Array, dialect: Dialect): LexResult {
  try {
    return lexImports(new TextDecoder('utf-8', { fatal: true }).decode(bytes), dialect);
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
    const result = lexImports(new TextDecoder('utf-8').decode(bytes), dialect);
    const diagnostics = [{ code: 'invalid-utf8' as const, line: 1 }, ...result.diagnostics];
    return { ...result, diagnostics, uncertain: true };
  }
}

// ---------------------------------------------------------------------------------------------
// Scanner

const T_IDENT = 1;
const T_PUNCT = 2;
const T_STRING = 3;
/** A template literal without substitutions: as literal as a string. */
const T_TEMPLATE = 4;
const T_TEMPLATE_SUBST = 5;
const T_REGEX = 6;
const T_NUMBER = 7;
const T_PRIVATE = 8;

const OPEN_PAREN = 1;
const OPEN_CONTROL_PAREN = 2;
const OPEN_BRACKET = 3;
const OPEN_BRACE = 4;

/** Template and JSX nesting beyond this is treated as hostile input rather than recursed into. */
const MAX_DEPTH = 256;

/** After these keywords an expression starts, so `/` begins a regex (unless used as a property name). */
const REGEX_AFTER_KEYWORDS: ReadonlySet<string> = new Set([
  'return', 'typeof', 'instanceof', 'in', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'default',
]);
const CONTROL_KEYWORDS: ReadonlySet<string> = new Set(['if', 'while', 'for', 'with']);

const PUNCTUATORS_3 = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??='];
const PUNCTUATORS_2: ReadonlySet<string> = new Set([
  '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>',
]);

const ID_START = /[\p{ID_Start}$_]/u;
const ID_CONTINUE = /[\p{ID_Continue}$‌‍]/u;

type StmtState =
  | 'start'
  | 'expr'
  | 'type-head'
  | 'type-name'
  | 'import-head'
  | 'export-head'
  | 'export-default'
  | 'declare-head'
  | 'async-head'
  | 'fn-head'
  | 'var-no-init'
  | 'var-typed'
  | 'asi-decl';

const AMBIGUOUS_SLASH_BODY = /['"`]|\b(?:import|require)\b/;
const NO_ASI_END_WORDS: ReadonlySet<string> = new Set([
  'const', 'let', 'var', 'using', 'type', 'interface', 'class', 'function', 'enum', 'import', 'export',
  'extends', 'implements', 'typeof', 'keyof', 'readonly', 'infer', 'as', 'satisfies', 'is', 'in', 'of',
  'new', 'delete', 'void', 'await', 'yield', 'case', 'async', 'static',
]);
const NO_ASI_START_WORDS: ReadonlySet<string> = new Set([
  'extends', 'implements', 'as', 'satisfies', 'is', 'in', 'of', 'instanceof',
]);
const NO_ASI_START_PUNCTS: ReadonlySet<string> = new Set([
  '.', '?.', '=', ':', '?', '|', '&', '&&', '||', '??', '+', '-', '*', '/', '%', '**',
  '<<', '>>', '>>>', '<', '<=', '>', '>=', '==', '!=', '===', '!==', '=>', ',', ';', ')', ']', '}',
]);

class Scanner {
  readonly src: string;
  readonly jsx: boolean;
  readonly tsx: boolean;
  pos = 0;
  /** True where an expression may start: `/` then begins a regex and `<` may begin JSX. */
  regexOk = true;
  newlineBeforeToken = false;
  depth = 0;
  aborted = false;
  controlPending = false;
  /** Offset of the first JSX element, or -1. */
  firstJsx = -1;
  readonly kinds: number[] = [];
  readonly starts: number[] = [];
  readonly ends: number[] = [];
  readonly texts: string[] = [];
  readonly diagnostics: { code: DiagnosticCode; offset: number }[] = [];
  private lineStarts: number[] | null = null;

  constructor(src: string, jsx: boolean, tsx: boolean) {
    this.src = src;
    this.jsx = jsx;
    this.tsx = tsx;
  }

  diag(code: DiagnosticCode, offset: number): void {
    if (!this.aborted) {
      this.diagnostics.push({ code, offset });
    }
  }

  emit(kind: number, start: number, end: number, text: string): number {
    this.kinds.push(kind);
    this.starts.push(start);
    this.ends.push(end);
    this.texts.push(text);
    return this.kinds.length - 1;
  }

  lineAt(offset: number): number {
    if (this.lineStarts === null) {
      const starts = [0];
      const src = this.src;
      for (let i = 0; i < src.length; i++) {
        const c = src.charCodeAt(i);
        if (c === 0x0a || c === 0x2028 || c === 0x2029 || (c === 0x0d && src.charCodeAt(i + 1) !== 0x0a)) {
          starts.push(i + 1);
        }
      }
      this.lineStarts = starts;
    }
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineStarts[mid]! <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo + 1;
  }

  /**
   * Scans code until EOF, or — when `closing` — until the `}` that ends the template
   * interpolation or JSX expression this call was opened for.
   */
  scanJs(closing: boolean): void {
    const src = this.src;
    const open: number[] = [];
    const openAt: number[] = [];
    const stmtStack: { stmt: StmtState; varAngle: number }[] = [];
    let parenDepth = 0;
    let stmt: StmtState = 'start';
    let varAngle = 0;
    let prevCanEndAsi = false;
    const asiMayEnd = (): boolean => this.newlineBeforeToken && parenDepth === 0 && prevCanEndAsi;
    const stmtAfterLiteral = (isString: boolean): StmtState => {
      if (stmt === 'asi-decl' || stmt === 'var-typed') {
        return stmt;
      }
      return isString && (stmt === 'import-head' || stmt === 'declare-head') ? 'asi-decl' : 'expr';
    };

    for (;;) {
      this.skipTrivia();
      if (this.pos >= src.length) {
        if (open.length > 0) {
          this.diag('unbalanced', openAt[0]!);
        }
        return;
      }
      const c = src.charCodeAt(this.pos);
      if (isIdentStartAt(src, this.pos)) {
        const prevLineBreak = asiMayEnd();
        const afterDot = this.scanIdentifier();
        const word = this.texts[this.texts.length - 1]!;
        if (afterDot) {
          if (
            stmt === 'import-head' ||
            stmt === 'type-head' ||
            stmt === 'declare-head' ||
            stmt === 'async-head' ||
            stmt === 'export-default'
          ) {
            stmt = 'expr';
          }
          prevCanEndAsi = true;
        } else {
          if (
            prevLineBreak &&
            !NO_ASI_START_WORDS.has(word) &&
            !(word === 'from' && (stmt === 'asi-decl' || stmt === 'export-head'))
          ) {
            stmt = 'start';
            varAngle = 0;
          }
          stmt = nextStmtOnIdent(stmt, word);
          prevCanEndAsi = !NO_ASI_END_WORDS.has(word);
        }
        continue;
      }
      if (isDigit(c) || (c === 0x2e && isDigit(src.charCodeAt(this.pos + 1)))) {
        if (asiMayEnd()) {
          stmt = 'start';
          varAngle = 0;
        }
        this.scanNumber();
        stmt = stmtAfterLiteral(false);
        prevCanEndAsi = true;
        continue;
      }
      switch (c) {
        case 0x27: // '
        case 0x22: // "
          if (asiMayEnd()) {
            stmt = 'start';
            varAngle = 0;
          }
          this.scanString(c);
          stmt = stmtAfterLiteral(true);
          prevCanEndAsi = true;
          continue;
        case 0x60: // `
          if (asiMayEnd()) {
            stmt = 'start';
            varAngle = 0;
          }
          this.scanTemplate();
          stmt = stmtAfterLiteral(false);
          prevCanEndAsi = true;
          continue;
        case 0x2f: {
          // /
          if (this.regexOk) {
            const last = this.kinds.length - 1;
            const afterBrace = last >= 0 && this.kinds[last] === T_PUNCT && this.texts[last] === '}';
            const isRegex = this.scanRegexAndCheck(afterBrace);
            stmt = stmt === 'start' || isRegex ? 'expr' : stmt;
            prevCanEndAsi = isRegex;
          } else if (
            this.newlineBeforeToken &&
            parenDepth === 0 &&
            (stmt === 'asi-decl' || stmt === 'var-no-init' || stmt === 'var-typed' || stmt === 'fn-head')
          ) {
            const isRegex = this.scanRegexAndCheck(true);
            stmt = 'expr';
            varAngle = 0;
            prevCanEndAsi = isRegex;
          } else {
            this.scanPunctuator();
            if (
              stmt === 'start' ||
              stmt === 'type-head' ||
              stmt === 'import-head' ||
              stmt === 'declare-head' ||
              stmt === 'async-head' ||
              stmt === 'export-default'
            ) {
              stmt = 'expr';
            }
            prevCanEndAsi = false;
          }
          continue;
        }
        case 0x3c: // <
          if (this.jsx && this.regexOk && this.looksLikeJsx()) {
            if (asiMayEnd()) {
              varAngle = 0;
            }
            this.scanJsxElement();
            this.regexOk = false;
            this.controlPending = false;
            stmt = 'expr';
            prevCanEndAsi = true;
          } else {
            const text = this.scanPunctuator();
            ({ stmt, varAngle } = nextStmtOnPunct(stmt, varAngle, text, parenDepth, asiMayEnd()));
            prevCanEndAsi = false;
          }
          continue;
        case 0x7b: {
          // {
          open.push(OPEN_BRACE);
          openAt.push(this.pos);
          const savedStmt: StmtState =
            stmt === 'import-head'
              ? 'asi-decl'
              : stmt === 'type-head'
                ? 'export-head'
                : stmt === 'fn-head'
                  ? 'expr'
                  : stmt;
          stmtStack.push({ stmt: savedStmt, varAngle });
          stmt = 'start';
          varAngle = 0;
          prevCanEndAsi = false;
          this.emitPunct(1);
          this.regexOk = true;
          continue;
        }
        case 0x7d: {
          // }
          if (open.length === 0) {
            if (closing) {
              this.pos++;
              return;
            }
            this.diag('unbalanced', this.pos);
          } else if (open.pop() !== OPEN_BRACE) {
            this.diag('unbalanced', this.pos);
            parenDepth = Math.max(0, parenDepth - 1);
          }
          if (stmtStack.length > 0) {
            const prev = stmtStack.pop()!;
            stmt = prev.stmt;
            varAngle = prev.varAngle;
          } else {
            stmt = 'start';
            varAngle = 0;
          }
          openAt.pop();
          this.emitPunct(1);
          this.regexOk = true;
          prevCanEndAsi = true;
          continue;
        }
        case 0x28: // (
          open.push(this.controlPending ? OPEN_CONTROL_PAREN : OPEN_PAREN);
          openAt.push(this.pos);
          if (stmt === 'import-head' || stmt === 'type-head' || stmt === 'declare-head' || stmt === 'async-head' || stmt === 'export-default') {
            stmt = 'expr';
          }
          stmtStack.push({ stmt, varAngle });
          parenDepth++;
          stmt = 'expr';
          varAngle = 0;
          prevCanEndAsi = false;
          this.emitPunct(1);
          this.regexOk = true;
          continue;
        case 0x29: {
          // )
          const top = open.pop();
          openAt.pop();
          if (top !== OPEN_PAREN && top !== OPEN_CONTROL_PAREN) {
            this.diag('unbalanced', this.pos);
            if (top === OPEN_BRACKET) {
              parenDepth = Math.max(0, parenDepth - 1);
            }
          } else {
            parenDepth = Math.max(0, parenDepth - 1);
          }
          if (stmtStack.length > 0) {
            const prev = stmtStack.pop()!;
            stmt = top === OPEN_CONTROL_PAREN ? 'start' : prev.stmt;
            varAngle = top === OPEN_CONTROL_PAREN ? 0 : prev.varAngle;
          } else {
            stmt = 'start';
            varAngle = 0;
          }
          this.emitPunct(1);
          this.regexOk = top === OPEN_CONTROL_PAREN;
          prevCanEndAsi = true;
          continue;
        }
        case 0x5b: // [
          open.push(OPEN_BRACKET);
          openAt.push(this.pos);
          if (stmt === 'import-head' || stmt === 'type-head' || stmt === 'declare-head' || stmt === 'async-head' || stmt === 'export-default') {
            stmt = 'expr';
          }
          stmtStack.push({ stmt, varAngle });
          parenDepth++;
          stmt = 'expr';
          varAngle = 0;
          prevCanEndAsi = false;
          this.emitPunct(1);
          this.regexOk = true;
          continue;
        case 0x5d: {
          // ]
          const top = open.pop();
          openAt.pop();
          if (top !== OPEN_BRACKET) {
            this.diag('unbalanced', this.pos);
            if (top === OPEN_PAREN || top === OPEN_CONTROL_PAREN) {
              parenDepth = Math.max(0, parenDepth - 1);
            }
          } else {
            parenDepth = Math.max(0, parenDepth - 1);
          }
          if (stmtStack.length > 0) {
            const prev = stmtStack.pop()!;
            stmt = prev.stmt;
            varAngle = prev.varAngle;
          } else {
            stmt = 'start';
            varAngle = 0;
          }
          this.emitPunct(1);
          this.regexOk = false;
          prevCanEndAsi = true;
          continue;
        }
        case 0x23: // #
          if (isIdentStartAt(src, this.pos + 1)) {
            if (asiMayEnd()) {
              varAngle = 0;
            }
            const start = this.pos++;
            this.consumeIdentifierChars();
            this.emit(T_PRIVATE, start, this.pos, src.slice(start, this.pos));
            this.regexOk = false;
            this.controlPending = false;
            stmt = 'expr';
            prevCanEndAsi = true;
            continue;
          }
          {
            const text = this.scanPunctuator();
            ({ stmt, varAngle } = nextStmtOnPunct(stmt, varAngle, text, parenDepth, asiMayEnd()));
            prevCanEndAsi = false;
          }
          continue;
        default: {
          const text = this.scanPunctuator();
          ({ stmt, varAngle } = nextStmtOnPunct(stmt, varAngle, text, parenDepth, asiMayEnd()));
          prevCanEndAsi = text === '++' || text === '--' || (text === '!' && !this.regexOk);
        }
      }
    }
  }

  private skipTrivia(): void {
    const src = this.src;
    let newline = false;
    while (this.pos < src.length) {
      const c = src.charCodeAt(this.pos);
      if (c === 0x20 || (c >= 0x09 && c <= 0x0d) || (c >= 0x80 && isUnicodeSpace(c))) {
        if (isLineTerminator(c)) {
          newline = true;
        }
        this.pos++;
      } else if (c === 0x2f && src.charCodeAt(this.pos + 1) === 0x2f) {
        this.skipToLineEnd();
      } else if (c === 0x2f && src.charCodeAt(this.pos + 1) === 0x2a) {
        const end = src.indexOf('*/', this.pos + 2);
        if (end === -1) {
          this.diag('unterminated-comment', this.pos);
          this.pos = src.length;
        } else {
          if (!newline) {
            for (let i = this.pos + 2; i < end; i++) {
              if (isLineTerminator(src.charCodeAt(i))) {
                newline = true;
                break;
              }
            }
          }
          this.pos = end + 2;
        }
      } else if (c === 0x23 && this.pos === 0 && src.charCodeAt(1) === 0x21) {
        this.skipToLineEnd(); // hashbang
      } else {
        this.newlineBeforeToken = newline;
        return;
      }
    }
    this.newlineBeforeToken = newline;
  }

  private skipToLineEnd(): void {
    const src = this.src;
    while (this.pos < src.length && !isLineTerminator(src.charCodeAt(this.pos))) {
      this.pos++;
    }
  }

  private scanIdentifier(): boolean {
    const start = this.pos;
    this.consumeIdentifierChars();
    const text = this.src.slice(start, this.pos);
    const last = this.kinds.length - 1;
    const afterDot = last >= 0 && this.kinds[last] === T_PUNCT && (this.texts[last] === '.' || this.texts[last] === '?.');
    this.emit(T_IDENT, start, this.pos, text);
    this.regexOk = !afterDot && REGEX_AFTER_KEYWORDS.has(text);
    // `for await (` keeps the control flag alive across `await`.
    this.controlPending = !afterDot && (CONTROL_KEYWORDS.has(text) || (text === 'await' && this.controlPending));
    return afterDot;
  }

  private consumeIdentifierChars(): void {
    const src = this.src;
    while (this.pos < src.length) {
      const c = src.charCodeAt(this.pos);
      if ((c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a) || (c >= 0x30 && c <= 0x39) || c === 0x24 || c === 0x5f) {
        this.pos++;
      } else if (c === 0x5c && src.charCodeAt(this.pos + 1) === 0x75) {
        // \uXXXX or \u{X...} escape inside an identifier
        this.pos += 2;
        if (src.charCodeAt(this.pos) === 0x7b) {
          const close = src.indexOf('}', this.pos);
          this.pos = close === -1 ? src.length : close + 1;
        } else {
          this.pos += 4;
        }
      } else if (c >= 0x80) {
        const cp = src.codePointAt(this.pos)!;
        if (!ID_CONTINUE.test(String.fromCodePoint(cp))) {
          return;
        }
        this.pos += cp > 0xffff ? 2 : 1;
      } else {
        return;
      }
    }
  }

  private scanNumber(): void {
    const src = this.src;
    const start = this.pos;
    const hex = src.charCodeAt(start) === 0x30 && (src.charCodeAt(start + 1) | 0x20) === 0x78;
    while (this.pos < src.length) {
      const c = src.charCodeAt(this.pos);
      const exponentSign =
        (c === 0x2b || c === 0x2d) && !hex && (src.charCodeAt(this.pos - 1) | 0x20) === 0x65 && this.pos - 1 > start;
      if (isDigit(c) || (c | 0x20) >= 0x61 && (c | 0x20) <= 0x7a || c === 0x5f || c === 0x2e || exponentSign) {
        this.pos++;
      } else {
        break;
      }
    }
    this.emit(T_NUMBER, start, this.pos, '');
    this.regexOk = false;
    this.controlPending = false;
  }

  private scanString(quote: number): void {
    const src = this.src;
    const start = this.pos++;
    for (;;) {
      if (this.pos >= src.length) {
        this.diag('unterminated-string', start);
        break;
      }
      const c = src.charCodeAt(this.pos);
      if (c === quote) {
        this.pos++;
        break;
      }
      if (c === 0x5c) {
        // An escaped CR LF is one line continuation.
        this.pos += src.charCodeAt(this.pos + 1) === 0x0d && src.charCodeAt(this.pos + 2) === 0x0a ? 3 : 2;
        continue;
      }
      if (c === 0x0a || c === 0x0d) {
        this.diag('unterminated-string', start);
        break;
      }
      this.pos++;
    }
    this.emit(T_STRING, start, Math.min(this.pos, src.length), '');
    this.regexOk = false;
    this.controlPending = false;
  }

  private scanTemplate(): void {
    const src = this.src;
    const start = this.pos++;
    const token = this.emit(T_TEMPLATE, start, start, '');
    if (++this.depth > MAX_DEPTH) {
      this.tooDeep(start);
      return;
    }
    let substitutions = false;
    for (;;) {
      if (this.pos >= src.length) {
        this.diag('unterminated-template', start);
        break;
      }
      const c = src.charCodeAt(this.pos);
      if (c === 0x5c) {
        this.pos += 2;
      } else if (c === 0x60) {
        this.pos++;
        break;
      } else if (c === 0x24 && src.charCodeAt(this.pos + 1) === 0x7b) {
        substitutions = true;
        this.pos += 2;
        this.regexOk = true;
        this.controlPending = false;
        this.scanJs(true);
      } else {
        this.pos++;
      }
    }
    this.depth--;
    this.kinds[token] = substitutions ? T_TEMPLATE_SUBST : T_TEMPLATE;
    this.ends[token] = Math.min(this.pos, src.length);
    this.regexOk = false;
    this.controlPending = false;
  }

  private scanRegexAndCheck(ambiguous: boolean): boolean {
    const prev = this.kinds.length;
    this.scanRegex();
    if (this.kinds.length > prev && this.kinds[prev] === T_REGEX) {
      if (ambiguous) {
        const start = this.starts[prev]!;
        const closeSlash = this.src.lastIndexOf('/', this.ends[prev]! - 1);
        if (closeSlash > start) {
          const body = this.src.slice(start + 1, closeSlash);
          const after = this.src.charCodeAt(closeSlash + 1);
          if (AMBIGUOUS_SLASH_BODY.test(body) || after === 0x2a) {
            this.diag('ambiguous-slash', start);
          }
        }
      }
      return true;
    }
    return false;
  }

  /** A `/` where an expression may start. If no closing `/` comes before the line ends, it was division after all. */
  private scanRegex(): void {
    const src = this.src;
    const start = this.pos;
    let inClass = false;
    let i = start + 1;
    for (;;) {
      const c = src.charCodeAt(i);
      if (i >= src.length || isLineTerminator(c)) {
        this.scanPunctuator();
        return;
      }
      if (c === 0x5c) {
        if (i + 1 >= src.length || isLineTerminator(src.charCodeAt(i + 1))) {
          this.scanPunctuator();
          return;
        }
        i += 2;
        continue;
      }
      if (c === 0x5b) {
        inClass = true;
      } else if (c === 0x5d) {
        inClass = false;
      } else if (c === 0x2f && !inClass) {
        break;
      }
      i++;
    }
    this.pos = i + 1;
    this.consumeIdentifierChars(); // flags
    this.emit(T_REGEX, start, this.pos, '');
    this.regexOk = false;
    this.controlPending = false;
  }

  private scanPunctuator(): string {
    const src = this.src;
    const start = this.pos;
    let length = 1;
    const four = src.slice(start, start + 4);
    if (four === '>>>=') {
      length = 4;
    } else if (PUNCTUATORS_3.includes(four.slice(0, 3))) {
      length = 3;
    } else if (PUNCTUATORS_2.has(four.slice(0, 2))) {
      // `a?.5:1` is a conditional with `.5`, not optional chaining.
      length = four.startsWith('?.') && isDigit(src.charCodeAt(start + 2)) ? 1 : 2;
    }
    const prevRegexOk = this.regexOk;
    this.emitPunct(length);
    const text = this.texts[this.texts.length - 1]!;
    if (text === '!') {
      // In TS/TSX, postfix `!` follows an expression on the same line (`regexOk` was false)
      // and keeps division or comparison (`a! / 2`, `a! < b`). Line-initial `!` remains prefix.
      const isTs = !this.jsx || this.tsx;
      this.regexOk = !isTs || prevRegexOk || this.newlineBeforeToken;
    } else {
      // `?.` cannot precede a regex or JSX; keeping regexOk true would mis-scan `?.<Foo>()` as JSX.
      this.regexOk = text !== '++' && text !== '--' && text !== '?.';
    }
    return text;
  }

  private emitPunct(length: number): void {
    const start = this.pos;
    this.pos += length;
    this.emit(T_PUNCT, start, this.pos, this.src.slice(start, this.pos));
    this.controlPending = false;
  }

  /** At `<` where an expression may start. In .tsx, `<T,>` and `<T extends …>` are type parameters. */
  private looksLikeJsx(): boolean {
    const src = this.src;
    const next = this.pos + 1;
    if (src.charCodeAt(next) === 0x3e) {
      return true; // fragment
    }
    if (!isIdentStartAt(src, next)) {
      return false;
    }
    if (!this.tsx) {
      return true;
    }
    let i = next;
    while (i < src.length && /[\w$]/.test(src[i]!)) {
      i++;
    }
    while (i < src.length && /\s/.test(src[i]!)) {
      i++;
    }
    if (src[i] === ',') {
      return false;
    }
    return !(src.startsWith('extends', i) && !/[\w$]/.test(src[i + 7] ?? ''));
  }

  private scanJsxElement(): void {
    const src = this.src;
    const start = this.pos++;
    if (this.firstJsx < 0) {
      this.firstJsx = start;
    }
    if (++this.depth > MAX_DEPTH) {
      this.tooDeep(start);
      return;
    }
    if (src.charCodeAt(this.pos) === 0x3e) {
      this.pos++;
      this.scanJsxChildren(start);
      this.depth--;
      return;
    }
    this.consumeJsxName();
    for (;;) {
      this.skipTrivia();
      if (this.pos >= src.length) {
        this.diag('unterminated-jsx', start);
        break;
      }
      const c = src.charCodeAt(this.pos);
      if (c === 0x2f && src.charCodeAt(this.pos + 1) === 0x3e) {
        this.pos += 2;
        break;
      }
      if (c === 0x3e) {
        this.pos++;
        this.scanJsxChildren(start);
        break;
      }
      if (c === 0x7b) {
        this.pos++;
        this.regexOk = true;
        this.scanJs(true);
        continue;
      }
      if (!this.consumeJsxName()) {
        this.diag('jsx-syntax', this.pos);
        this.pos++;
        continue;
      }
      this.skipTrivia();
      if (src.charCodeAt(this.pos) !== 0x3d) {
        continue; // boolean attribute
      }
      this.pos++;
      this.skipTrivia();
      const v = src.charCodeAt(this.pos);
      if (v === 0x22 || v === 0x27) {
        // JSX attribute strings have no escapes and may span lines.
        const close = src.indexOf(String.fromCharCode(v), this.pos + 1);
        if (close === -1) {
          this.diag('unterminated-jsx', start);
          this.pos = src.length;
        } else {
          this.pos = close + 1;
        }
      } else if (v === 0x7b) {
        this.pos++;
        this.regexOk = true;
        this.scanJs(true);
      } else if (v === 0x3c) {
        this.scanJsxElement();
      } else {
        this.diag('jsx-syntax', this.pos);
      }
    }
    this.depth--;
  }

  private scanJsxChildren(elementStart: number): void {
    const src = this.src;
    for (;;) {
      if (this.pos >= src.length) {
        this.diag('unterminated-jsx', elementStart);
        return;
      }
      const c = src.charCodeAt(this.pos);
      if (c === 0x7b) {
        this.pos++;
        this.regexOk = true;
        this.scanJs(true);
      } else if (c === 0x3c) {
        let i = this.pos + 1;
        while (i < src.length && /\s/.test(src[i]!)) {
          i++;
        }
        if (src.charCodeAt(i) === 0x2f) {
          const close = src.indexOf('>', i);
          if (close === -1) {
            this.diag('unterminated-jsx', elementStart);
            this.pos = src.length;
          } else {
            this.pos = close + 1;
          }
          return;
        }
        this.scanJsxElement();
      } else {
        this.pos++; // text: quotes, slashes and apostrophes are just characters here
      }
    }
  }

  /** Tag and attribute names: identifiers with `-`, `.` and `:`. False when none was there. */
  private consumeJsxName(): boolean {
    const src = this.src;
    const start = this.pos;
    while (this.pos < src.length) {
      const c = src.charCodeAt(this.pos);
      if (c === 0x2d || c === 0x2e || c === 0x3a) {
        this.pos++;
      } else if (isIdentStartAt(src, this.pos) || isDigit(c)) {
        this.consumeIdentifierChars();
        if (this.pos === start) {
          this.pos++;
        }
      } else {
        break;
      }
    }
    return this.pos > start;
  }

  private tooDeep(offset: number): void {
    this.diag('too-deep', offset);
    this.aborted = true;
    this.pos = this.src.length;
  }
}

function nextStmtOnIdent(stmt: StmtState, word: string): StmtState {
  switch (stmt) {
    case 'start':
      switch (word) {
        case 'type':
          return 'type-head';
        case 'import':
          return 'import-head';
        case 'export':
          return 'export-head';
        case 'declare':
          return 'declare-head';
        case 'let':
        case 'var':
        case 'const':
          return 'var-no-init';
        case 'async':
          return 'async-head';
        case 'function':
          return 'fn-head';
        case 'break':
        case 'continue':
        case 'debugger':
          return 'asi-decl';
        default:
          return 'expr';
      }
    case 'type-head':
      return 'type-name';
    case 'type-name':
      return 'expr';
    case 'import-head':
    case 'declare-head':
      return 'asi-decl';
    case 'export-head':
      switch (word) {
        case 'type':
          return 'type-head';
        case 'declare':
          return 'declare-head';
        case 'import':
          return 'import-head';
        case 'let':
        case 'var':
        case 'const':
          return 'var-no-init';
        case 'async':
          return 'async-head';
        case 'function':
          return 'fn-head';
        case 'default':
          return 'export-default';
        case 'as':
        case 'from':
          return 'asi-decl';
        default:
          return 'expr';
      }
    case 'export-default':
      if (word === 'function') {
        return 'fn-head';
      }
      return word === 'async' ? 'async-head' : 'expr';
    case 'async-head':
      return word === 'function' ? 'fn-head' : 'expr';
    default:
      return stmt;
  }
}

function nextStmtOnPunct(
  stmt: StmtState,
  varAngle: number,
  text: string,
  parenDepth: number,
  asiBreak: boolean,
): { stmt: StmtState; varAngle: number } {
  if (asiBreak && !NO_ASI_START_PUNCTS.has(text)) {
    stmt = 'start';
    varAngle = 0;
  }
  if (text === ';') {
    return { stmt: 'start', varAngle: 0 };
  }
  if (text === ':' && (stmt === 'start' || stmt === 'expr') && parenDepth === 0) {
    return { stmt: 'start', varAngle: 0 };
  }
  if (text === ':' && stmt === 'var-no-init') {
    return { stmt: 'var-typed', varAngle: 0 };
  }
  if (stmt === 'var-no-init' && text === '=') {
    return { stmt: 'expr', varAngle };
  }
  if (stmt === 'var-typed') {
    if (text === '<') {
      return { stmt, varAngle: varAngle + 1 };
    }
    if (text === '>') {
      return { stmt, varAngle: Math.max(0, varAngle - 1) };
    }
    if (text === '>>') {
      return { stmt, varAngle: Math.max(0, varAngle - 2) };
    }
    if (text === '>>>') {
      return { stmt, varAngle: Math.max(0, varAngle - 3) };
    }
    if (text === '=' && varAngle === 0) {
      return { stmt: 'expr', varAngle };
    }
    return { stmt, varAngle };
  }
  if (stmt === 'type-head') {
    return { stmt: text === '*' ? 'export-head' : 'expr', varAngle };
  }
  if (stmt === 'type-name') {
    return { stmt: text === '=' || text === '<' ? 'asi-decl' : 'expr', varAngle };
  }
  if (stmt === 'import-head' || stmt === 'declare-head' || stmt === 'async-head' || stmt === 'export-default') {
    return { stmt: 'expr', varAngle };
  }
  if (stmt === 'export-head') {
    return { stmt: text === '*' ? 'export-head' : 'expr', varAngle };
  }
  if (stmt === 'fn-head') {
    return { stmt: text === '=' || text === ',' ? 'expr' : stmt, varAngle };
  }
  return { stmt: stmt === 'start' ? 'expr' : stmt, varAngle };
}

function isDigit(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}

function isLineTerminator(c: number): boolean {
  return c === 0x0a || c === 0x0d || c === 0x2028 || c === 0x2029;
}

function isUnicodeSpace(c: number): boolean {
  return c === 0xa0 || c === 0xfeff || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000;
}

function isIdentStartAt(src: string, pos: number): boolean {
  const c = src.charCodeAt(pos);
  if ((c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a) || c === 0x24 || c === 0x5f) {
    return true;
  }
  if (c === 0x5c) {
    return src.charCodeAt(pos + 1) === 0x75;
  }
  if (c < 0x80 || Number.isNaN(c)) {
    return false;
  }
  return ID_START.test(String.fromCodePoint(src.codePointAt(pos)!));
}

// ---------------------------------------------------------------------------------------------
// Recognizer

const MOCK_METHODS: ReadonlySet<string> = new Set([
  'mock', 'doMock', 'unmock', 'doUnmock', 'dontMock', 'deepUnmock', 'unstable_mockModule',
  'importMock', 'requireMock', 'createMockFromModule', 'genMockFromModule', 'setMock',
]);
const ACTUAL_METHODS: ReadonlySet<string> = new Set(['importActual', 'requireActual']);
/** After `import`, these mean the word is a property key, class field or binding, not an import. */
const NOT_AN_IMPORT: ReadonlySet<string> = new Set([':', '=', ';', ')', ',', '}', ']', '?', '!', '<']);
const SAFE_REQUIRE_PROPS: ReadonlySet<string> = new Set(['cache', 'extensions', 'main']);
const REQUIRE_DECL_PREFIXES: ReadonlySet<string> = new Set([
  'const', 'let', 'var', 'using', 'class', 'interface', 'enum', 'as', 'satisfies', 'is', 'break', 'continue',
]);
const OBJECT_PREFIX_WORDS: ReadonlySet<string> = new Set([
  'return', 'throw', 'yield', 'await', 'default', 'typeof', 'void', 'delete', 'in', 'of', 'instanceof',
]);
const CLASS_MODIFIERS: ReadonlySet<string> = new Set([
  'public', 'private', 'protected', 'readonly', 'static', 'abstract', 'override', 'declare', 'async', 'get', 'set', 'accessor',
]);

function recognize(s: Scanner): ImportRecord[] {
  const { kinds, starts, ends, texts, src } = s;
  const n = kinds.length;
  const records: ImportRecord[] = [];
  /** `require` tokens already reported as part of `import x = require(…)`. */
  const consumed = new Set<number>();

  const isPunct = (i: number, text: string): boolean => i < n && kinds[i] === T_PUNCT && texts[i] === text;
  const isDot = (i: number): boolean => i < n && kinds[i] === T_PUNCT && (texts[i] === '.' || texts[i] === '?.');
  const isIdent = (i: number, text?: string): boolean => i < n && kinds[i] === T_IDENT && (text === undefined || texts[i] === text);
  const isLiteral = (i: number): boolean => i < n && (kinds[i] === T_STRING || kinds[i] === T_TEMPLATE);
  const afterDot = (i: number): boolean => i > 0 && isDot(i - 1);
  const value = (i: number): string => decodeLiteral(src.slice(starts[i]! + 1, ends[i]! - 1));
  /** First token after token `i` ends (skips a template's interpolation tokens). */
  const after = (i: number): number => {
    let k = i + 1;
    while (k < n && starts[k]! < ends[i]!) {
      k++;
    }
    return k;
  };
  /** Index of the `)` matching the `(` at `open`, or -1. */
  const matchingParen = (open: number): number => {
    let depth = 0;
    for (let k = open; k < n; k = after(k)) {
      if (kinds[k] === T_PUNCT) {
        const t = texts[k];
        if (t === '(' || t === '[' || t === '{') {
          depth++;
        } else if (t === ')' || t === ']' || t === '}') {
          depth--;
          if (depth === 0) {
            return t === ')' ? k : -1;
          }
        }
      }
    }
    return -1;
  };
  /** If `k` is `<`, skips balanced type arguments (including `>>` / `>>>` closers) and returns the next token index, or -1. */
  const skipTypeArgs = (k: number): number => {
    if (!isPunct(k, '<')) {
      return k;
    }
    let angle = 1;
    let bracketDepth = 0;
    for (let p = k + 1; p < n; p = after(p)) {
      if (kinds[p] !== T_PUNCT) {
        continue;
      }
      const t = texts[p]!;
      if (t === '(' || t === '[' || t === '{') {
        bracketDepth++;
      } else if (t === ')' || t === ']' || t === '}') {
        bracketDepth--;
        if (bracketDepth < 0) {
          return -1;
        }
      } else if (t === ';' && bracketDepth === 0) {
        return -1;
      } else if (bracketDepth === 0) {
        if (t === '<') {
          angle++;
        } else if (t === '>') {
          angle--;
        } else if (t === '>>') {
          angle -= 2;
        } else if (t === '>>>') {
          angle -= 3;
        }
        if (angle === 0) {
          return p + 1;
        }
        if (angle < 0) {
          return -1;
        }
      }
    }
    return -1;
  };
  /** Index of `(` after optional `?.` / `<...>` / `?.` starting at `k`, or -1. */
  const callOpen = (k: number, allowTypeArgs = true): number => {
    let p = isPunct(k, '?.') ? k + 1 : k;
    if (allowTypeArgs && isPunct(p, '<')) {
      p = skipTypeArgs(p);
      if (p === -1) {
        return -1;
      }
      if (isPunct(p, '?.')) {
        p++;
      }
    }
    return isPunct(p, '(') ? p : -1;
  };
  const resolveOpen = (k: number): number => (isDot(k) && isIdent(k + 1, 'resolve') ? callOpen(k + 2) : -1);

  const push = (kind: ImportKind, keyword: number, literal: number | null, extra: Partial<ImportRecord> = {}): void => {
    const at = literal ?? keyword;
    records.push({
      kind,
      specifier: literal === null ? null : value(literal),
      line: s.lineAt(starts[keyword]!),
      start: starts[at]!,
      end: ends[at]!,
      ...extra,
    });
  };

  /** `keyword(` …: a literal first argument, a non-literal one, or nothing for `name() {}` methods. */
  const call = (kind: ImportKind, keyword: number, open: number, literalOk = true): void => {
    const arg = open + 1;
    if (isPunct(arg, ')')) {
      return; // zero arguments: a method definition, or a call that loads nothing
    }
    const close = matchingParen(open);
    if (!isLiteral(arg) && kinds[arg] !== T_TEMPLATE_SUBST && close !== -1 && isPunct(close + 1, '{')) {
      return; // `require(x) { … }` defines a method
    }
    if (isIdent(arg) && (isPunct(arg + 1, ':') || (isPunct(arg + 1, '?') && isPunct(arg + 2, ':')))) {
      return; // `import(id: string): T` is a typed parameter list: a signature, not a call
    }
    let literal = isLiteral(arg) && (isPunct(arg + 1, ')') || isPunct(arg + 1, ','));
    if (literal && kind === 'require-resolve' && isPunct(arg + 1, ',') && arg + 2 < n && !isPunct(arg + 2, ')')) {
      const spec = value(arg);
      if (spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/')) {
        literal = false;
      }
    }
    push(kind, keyword, literal && literalOk ? arg : null);
  };

  const specifierList = (open: number): { close: number; named: number; typed: number } => {
    let named = 0;
    let typed = 0;
    let words: string[] = [];
    const finish = (): void => {
      if (words.length > 0) {
        named++;
        if (words[0] === 'type' && (words.length === 2 || words.length === 4)) {
          typed++;
        }
      }
      words = [];
    };
    let k = open + 1;
    for (; k < n && !isPunct(k, '}'); k++) {
      if (isPunct(k, ',')) {
        finish();
      } else if (kinds[k] === T_IDENT || kinds[k] === T_STRING) {
        words.push(kinds[k] === T_IDENT ? texts[k]! : '"');
      } else {
        return { close: -1, named, typed };
      }
    }
    finish();
    return { close: k < n ? k : -1, named, typed };
  };

  const importStatement = (keyword: number): void => {
    let j = keyword + 1;
    let typeOnly = false;
    if (isIdent(j, 'type')) {
      const t = j + 1;
      const bindingNamedType = (isIdent(t, 'from') && kinds[t + 1] === T_STRING) || isPunct(t, ',') || isPunct(t, '=');
      if (!bindingNamedType) {
        typeOnly = true;
        j = t;
      }
    }
    const flags = typeOnly ? { typeOnly: true as const } : {};
    if (isIdent(j) && isPunct(j + 1, '=')) {
      if (isIdent(j + 2, 'require') && isPunct(j + 3, '(')) {
        const literal = isLiteral(j + 4) && isPunct(j + 5, ')');
        push('import-equals', keyword, literal ? j + 4 : null, flags);
        consumed.add(j + 2);
      }
      return; // otherwise `import A = B.C`, a namespace alias
    }
    let hasBinding = false;
    let named = 0;
    let typed = 0;
    for (let k = j; k < n; k++) {
      if (isIdent(k, 'from') && kinds[k + 1] === T_STRING) {
        const inline = !typeOnly && named > 0 && typed === named && !hasBinding;
        push('static', keyword, k + 1, inline ? { inlineTypeOnly: true } : flags);
        return;
      }
      if (isPunct(k, '{')) {
        const list = specifierList(k);
        if (list.close === -1) {
          break;
        }
        named += list.named;
        typed += list.typed;
        k = list.close;
      } else if (isIdent(k) || isPunct(k, '*')) {
        hasBinding = true;
      } else if (!isPunct(k, ',')) {
        break;
      }
    }
    s.diagnostics.push({ code: 'unrecognized-import', offset: starts[keyword]! });
  };

  const exportStatement = (keyword: number): void => {
    let j = keyword + 1;
    let typeOnly = false;
    if (isIdent(j, 'type') && (isPunct(j + 1, '{') || isPunct(j + 1, '*'))) {
      typeOnly = true;
      j++;
    }
    const flags = typeOnly ? { typeOnly: true as const } : {};
    if (isPunct(j, '*')) {
      for (let k = j + 1; k < n; k++) {
        if (isIdent(k, 'from') && kinds[k + 1] === T_STRING) {
          push('reexport', keyword, k + 1, flags);
          return;
        }
        if (!isIdent(k) && kinds[k] !== T_STRING) {
          break;
        }
      }
      s.diagnostics.push({ code: 'unrecognized-import', offset: starts[keyword]! });
    } else if (isPunct(j, '{')) {
      const list = specifierList(j);
      if (list.close !== -1 && isIdent(list.close + 1, 'from') && kinds[list.close + 2] === T_STRING) {
        const inline = !typeOnly && list.named > 0 && list.typed === list.named;
        push('reexport', keyword, list.close + 2, inline ? { inlineTypeOnly: true } : flags);
      }
    }
  };

  const glob = (keyword: number, open: number): void => {
    let k = open + 1;
    let patterns: string[] | null = [];
    let literalAt: number | null = null;
    if (isLiteral(k)) {
      patterns.push(value(k));
      literalAt = k;
      k++;
    } else if (isPunct(k, '[')) {
      for (k++; k < n && !isPunct(k, ']'); k++) {
        if (isLiteral(k)) {
          patterns.push(value(k));
          literalAt ??= k;
        } else if (!isPunct(k, ',')) {
          patterns = null;
          break;
        }
      }
      k++;
    } else {
      patterns = null;
    }
    const extra: { patterns: string[] | null; query?: string; base?: string } = { patterns };
    let caseSensitive = true;
    if (patterns !== null && isPunct(k, ',') && isPunct(k + 1, '{')) {
      const close = matchingBrace(k + 1);
      if (close === n) {
        extra.patterns = null;
      } else {
        let depth = 0;
        let atKey = true;
        for (let o = k + 2; o < close; o = after(o)) {
          if (isPunct(o, '{') || isPunct(o, '[') || isPunct(o, '(')) {
            depth++;
            atKey = false;
            continue;
          }
          if (isPunct(o, '}') || isPunct(o, ']') || isPunct(o, ')')) {
            depth--;
            atKey = false;
            continue;
          }
          if (depth !== 0) {
            continue;
          }
          if (isPunct(o, ',')) {
            atKey = true;
            continue;
          }
          if (!atKey) {
            continue;
          }
          atKey = false;
          const key = kinds[o] === T_IDENT ? texts[o] : kinds[o] === T_STRING ? value(o) : null;
          if ((key === 'query' || key === 'base') && isPunct(o + 1, ':')) {
            if (isLiteral(o + 2) && (isPunct(o + 3, ',') || o + 3 === close)) {
              extra[key] = value(o + 2);
            } else {
              extra.patterns = null; // a base or query we cannot read changes what the patterns mean
            }
          } else if (key === 'caseSensitive') {
            caseSensitive = isPunct(o + 1, ':') && isIdent(o + 2, 'true') && (isPunct(o + 3, ',') || o + 3 === close);
          }
        }
      }
    }
    if (!caseSensitive && extra.patterns !== null) {
      if (extra.base !== undefined) {
        if (/[*?[\]{}!]/.test(extra.base)) {
          extra.patterns = null;
        } else {
          extra.base = foldAsciiLetters(extra.base);
        }
      }
      if (extra.patterns !== null) {
        const folded: string[] = [];
        for (const pat of extra.patterns) {
          const next = caseInsensitiveGlob(pat);
          if (next === null) {
            extra.patterns = null;
            break;
          }
          folded.push(next);
        }
        if (extra.patterns !== null) {
          extra.patterns = folded;
        }
      }
    }
    push('glob', keyword, null, extra);
    if (literalAt !== null) {
      const last = records[records.length - 1]!;
      records[records.length - 1] = { ...last, start: starts[literalAt]!, end: ends[literalAt]! };
    }
  };

  const matchingBrace = (open: number): number => {
    let depth = 0;
    for (let k = open; k < n; k = after(k)) {
      if (isPunct(k, '{')) {
        depth++;
      } else if (isPunct(k, '}') && --depth === 0) {
        return k;
      }
    }
    return n;
  };

  const isImportMetaUrl = (k: number): boolean =>
    isIdent(k, 'import') && isPunct(k + 1, '.') && isIdent(k + 2, 'meta') && isPunct(k + 3, '.') && isIdent(k + 4, 'url');

  /** `new URL(…, import.meta.url)` whose open paren is `open`: is some top-level argument after a comma exactly `import.meta.url`? */
  const isModuleRelativeUrl = (open: number): boolean => {
    const close = matchingParen(open);
    if (close < 0) {
      return false;
    }
    let depth = 0;
    for (let k = open + 1; k < close; k = after(k)) {
      if (kinds[k] !== T_PUNCT) {
        continue;
      }
      const t = texts[k];
      if (t === '(' || t === '[' || t === '{') {
        depth++;
      } else if (t === ')' || t === ']' || t === '}') {
        depth--;
      } else if (t === ',' && depth === 0) {
        // Not the first comma only: `<A, B>` in a type argument list holds commas the depth count cannot see.
        if (isImportMetaUrl(k + 1) && (k + 6 === close || (isPunct(k + 6, ',') && k + 7 === close))) {
          return true;
        }
      }
    }
    return false;
  };

  /** Index of the first token of `createRequire`'s receiver (`m.createRequire`), or of the word itself. */
  const receiverStart = (i: number): number => (afterDot(i) && isIdent(i - 2) ? i - 2 : i);
  /** The name `X` of `const|let|var X = createRequire(…)`, with `createRequire` at `i`, or -1 (at the name's token). */
  const boundNameOf = (i: number): number => {
    const r = receiverStart(i);
    return r >= 3 && isPunct(r - 1, '=') && isIdent(r - 2) && (isIdent(r - 3, 'const') || isIdent(r - 3, 'let') || isIdent(r - 3, 'var')) ? r - 2 : -1;
  };
  /** Whether `createRequire(…)` at `i` is bound by `export const|let|var X = …`. */
  const isExportedBinding = (i: number): boolean => boundNameOf(i) !== -1 && isIdent(receiverStart(i) - 4, 'export');
  /** Only `import.meta.url`, `import.meta.filename` and `__filename` make `createRequire` resolve against this file. */
  const isOwnBase = (open: number, close: number): boolean =>
    (close === open + 2 && isIdent(open + 1, '__filename')) ||
    (close === open + 6 &&
      isIdent(open + 1, 'import') &&
      isPunct(open + 2, '.') &&
      isIdent(open + 3, 'meta') &&
      isPunct(open + 4, '.') &&
      (isIdent(open + 5, 'url') || isIdent(open + 5, 'filename')));
  /** Whether token `i` sits in the braces of `import { … }`. */
  const inImportList = (i: number): boolean => {
    let k = i - 1;
    while (k >= 0 && !(kinds[k] === T_PUNCT && ['{', '}', ';', '(', ')'].includes(texts[k]!))) {
      k--;
    }
    return k >= 0 && isPunct(k, '{') && (isIdent(k - 1, 'import') || (isIdent(k - 1, 'type') && isIdent(k - 2, 'import')) || (isPunct(k - 1, ',') && isIdent(k - 2) && isIdent(k - 3, 'import')));
  };

  // Names that act as `createRequire`: itself, and `X` of `import { createRequire as X }`. Import specifiers are no references.
  const renamed = new Set<string>();
  const specifiers = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (isIdent(i, 'createRequire') && !afterDot(i) && inImportList(i)) {
      specifiers.add(i);
      if (isIdent(i + 1, 'as') && isIdent(i + 2)) {
        renamed.add(texts[i + 2]!);
        specifiers.add(i + 2);
      }
    }
  }
  const isCreateRequire = (i: number): boolean =>
    kinds[i] === T_IDENT && !specifiers.has(i) && (texts[i] === 'createRequire' || (renamed.has(texts[i]!) && !afterDot(i)));

  // Names bound to a `createRequire` result act as `require`: true when its base is not this file, so calls give no literal.
  // Names are file-wide, with no scope analysis.
  const aliases = new Map<string, boolean>();
  const bindings = new Set<number>();
  let weakRequire = false;
  for (let i = 0; i < n; i++) {
    if (isCreateRequire(i)) {
      const open = callOpen(i + 1);
      if (open !== -1) {
        const close = matchingParen(open);
        const bound = boundNameOf(i);
        const chained = close !== -1 && (callOpen(close + 1) !== -1 || resolveOpen(close + 1) !== -1);
        if (bound !== -1 && !chained) {
          const weak = close === -1 || !isOwnBase(open, close);
          if (texts[bound] === 'require') {
            weakRequire ||= weak;
          } else {
            aliases.set(texts[bound]!, (aliases.get(texts[bound]!) ?? false) || weak);
            bindings.add(bound);
          }
        }
      }
    }
  }

  const isTypeofPrefix = (k: number): boolean => k > 0 && isIdent(k - 1, 'typeof') && !afterDot(k - 1);
  const isFunctionDeclName = (k: number): boolean =>
    k > 0 &&
    ((isIdent(k - 1, 'function') && !afterDot(k - 1)) ||
      (k > 1 && isPunct(k - 1, '*') && isIdent(k - 2, 'function') && !afterDot(k - 2)));

  let nonValueRequires: Set<number> | null = null;
  const getNonValueRequires = (): Set<number> => {
    if (nonValueRequires !== null) {
      return nonValueRequires;
    }
    const nonValues = new Set<number>();
    nonValueRequires = nonValues;

    const match = new Int32Array(n).fill(-1);
    const bracketStack: number[] = [];
    const tmplBrackets: { end: number; base: number }[] = [];
    for (let k = 0; k < n; k++) {
      while (tmplBrackets.length > 0 && starts[k]! >= tmplBrackets[tmplBrackets.length - 1]!.end) {
        bracketStack.length = tmplBrackets.pop()!.base;
      }
      if (kinds[k] === T_TEMPLATE_SUBST) {
        tmplBrackets.push({ end: ends[k]!, base: bracketStack.length });
        continue;
      }
      if (kinds[k] === T_PUNCT) {
        const t = texts[k]!;
        if (t === '(' || t === '[' || t === '{') {
          bracketStack.push(k);
        } else if (t === ')' || t === ']' || t === '}') {
          const want = t === ')' ? '(' : t === ']' ? '[' : '{';
          if (bracketStack.length > 0 && texts[bracketStack[bracketStack.length - 1]!] === want) {
            match[bracketStack.pop()!] = k;
          }
        }
      }
    }

    type FrameKind =
      | 'block'
      | 'paren'
      | 'params'
      | 'catch-params'
      | 'array'
      | 'destructure'
      | 'object'
      | 'enum'
      | 'type-obj'
      | 'class'
      | 'import'
      | 'export-skip'
      | 'export-val';
    interface Frame {
      kind: FrameKind;
      ternary: number;
      inCase: boolean;
      declMode: 'var' | 'type-alias' | 'import' | 'export' | null;
      phase: 'binding' | 'type' | 'init';
      header: 'function' | 'class' | 'interface' | 'enum' | 'for' | 'catch' | 'declare' | null;
      inReturnType: boolean;
      forHeader: boolean;
      ambient: boolean;
    }
    const makeFrame = (kind: FrameKind, forHeader = false, ambient = false): Frame => ({
      kind,
      ternary: 0,
      inCase: false,
      declMode: null,
      phase: 'binding',
      header: null,
      inReturnType: false,
      forHeader,
      ambient,
    });
    const frames: Frame[] = [makeFrame('block')];
    const tmplFrames: { end: number; base: number }[] = [];

    const canEndAsi = (k: number): boolean => {
      const kind = kinds[k]!;
      if (kind === T_PUNCT) {
        const t = texts[k]!;
        return t === ')' || t === ']' || t === '}' || t === '++' || t === '--';
      }
      if (kind === T_IDENT) {
        return !NO_ASI_END_WORDS.has(texts[k]!);
      }
      return true;
    };
    const canStartAsi = (k: number, typeAlias: boolean): boolean => {
      const kind = kinds[k]!;
      if (kind === T_PUNCT) {
        const t = texts[k]!;
        if (typeAlias && t === '(') {
          return true;
        }
        return !NO_ASI_START_PUNCTS.has(t);
      }
      if (kind === T_IDENT) {
        return !NO_ASI_START_WORDS.has(texts[k]!);
      }
      return true;
    };
    const isDestructureBracket = (open: number, close: number, f: Frame): boolean => {
      if (f.kind === 'destructure' && f.phase === 'binding') {
        return true;
      }
      if ((f.declMode === 'var' || f.kind === 'params') && f.phase === 'binding') {
        return true;
      }
      if (f.kind === 'catch-params') {
        return true;
      }
      if (close !== -1 && isPunct(close + 1, '=')) {
        return true;
      }
      if (close !== -1 && (isIdent(close + 1, 'of') || (f.forHeader && isIdent(close + 1, 'in')))) {
        return true;
      }
      return false;
    };
    const isObjectLiteralContext = (open: number, f: Frame): boolean => {
      if (open === 0 || isPunct(open - 1, '=>')) {
        return false;
      }
      if (f.kind === 'class' && f.phase !== 'init') {
        return false;
      }
      if (f.kind === 'object' && isPunct(open - 1, ')')) {
        return false;
      }
      if (f.kind === 'paren' || f.kind === 'array' || f.kind === 'object') {
        return true;
      }
      if (kinds[open - 1] === T_PUNCT) {
        const p = texts[open - 1]!;
        if (p === ':' && f.ternary === 0) {
          return false;
        }
        return p !== ';' && p !== '{' && p !== '}' && p !== ')' && p !== '++' && p !== '--';
      }
      return kinds[open - 1] === T_IDENT && !afterDot(open - 1) && OBJECT_PREFIX_WORDS.has(texts[open - 1]!);
    };
    const isArrowWithReturnType = (open: number, close: number, f: Frame): boolean => {
      if (close === -1 || !isPunct(close + 1, ':') || f.ternary > 0) {
        return false;
      }
      if (open > 0 && kinds[open - 1] === T_IDENT && texts[open - 1] !== 'async' && !afterDot(open - 1)) {
        return false;
      }
      let depth = 0;
      let angle = 0;
      for (let p = close + 2; p < n; p = after(p)) {
        if (kinds[p] !== T_PUNCT) {
          continue;
        }
        const t = texts[p]!;
        if (t === '=>' && depth === 0 && angle === 0) {
          return true;
        }
        if (t === '(' || t === '[' || t === '{') {
          depth++;
        } else if (t === ')' || t === ']' || t === '}') {
          if (depth === 0) {
            return false;
          }
          depth--;
        } else if (depth === 0) {
          if (t === '<') {
            angle++;
          } else if (t === '>') {
            angle = Math.max(0, angle - 1);
          } else if (t === '>>') {
            angle = Math.max(0, angle - 2);
          } else if (t === '>>>') {
            angle = Math.max(0, angle - 3);
          } else if (angle === 0 && (t === ';' || t === ',' || t === '=')) {
            return false;
          }
        }
      }
      return false;
    };
    const isMethodHeaderParen = (open: number, close: number, f: Frame): boolean => {
      if (f.kind === 'type-obj') {
        return true;
      }
      if (f.kind === 'class') {
        return f.phase === 'binding' && close !== -1 && (isPunct(close + 1, '{') || isPunct(close + 1, ':'));
      }
      if (f.kind === 'object' && close !== -1 && isPunct(close + 1, '{')) {
        let p = open - 1;
        if (p >= 0 && isPunct(p, '>')) {
          return true;
        }
        if (p >= 0 && kinds[p] === T_IDENT && !afterDot(p)) {
          p--;
          return (
            p >= 0 &&
            (isPunct(p, '{') ||
              isPunct(p, ',') ||
              isPunct(p, '*') ||
              (kinds[p] === T_IDENT && (texts[p] === 'async' || texts[p] === 'get' || texts[p] === 'set')))
          );
        }
      }
      return false;
    };

    for (let k = 0; k < n; k++) {
      while (tmplFrames.length > 0 && starts[k]! >= tmplFrames[tmplFrames.length - 1]!.end) {
        frames.length = tmplFrames.pop()!.base;
      }
      if (kinds[k] === T_TEMPLATE_SUBST) {
        tmplFrames.push({ end: ends[k]!, base: frames.length });
        continue;
      }
      const f = frames[frames.length - 1]!;
      if (
        tmplFrames.length > 0 &&
        frames.length === tmplFrames[tmplFrames.length - 1]!.base &&
        k > 0 &&
        starts[k - 1]! < tmplFrames[tmplFrames.length - 1]!.end &&
        (f.ternary > 0 || f.header !== null || f.inCase) &&
        src.slice(ends[k - 1], starts[k]).includes('}')
      ) {
        f.ternary = 0;
        f.header = null;
        f.inCase = false;
      }

      if (k > 0 && s.lineAt(starts[k]!) > s.lineAt(Math.max(0, ends[k - 1]! - 1))) {
        if (f.declMode === 'var' && f.phase === 'binding' && kinds[k - 1] === T_IDENT && kinds[k] === T_IDENT && canEndAsi(k - 1) && canStartAsi(k, false)) {
          f.declMode = null;
        } else if (canEndAsi(k - 1) && canStartAsi(k, f.declMode === 'type-alias')) {
          if (f.declMode === 'var' && f.phase !== 'binding') {
            f.declMode = null;
          } else if (f.declMode === 'type-alias' || f.declMode === 'import') {
            f.declMode = null;
          }
          if (f.inReturnType) {
            f.inReturnType = false;
          }
          if (f.kind === 'class' && f.phase !== 'binding') {
            f.phase = 'binding';
          }
        }
      }

      if (kinds[k] === T_PUNCT) {
        const t = texts[k]!;
        if (t === '{') {
          const close = match[k]!;
          let newKind: FrameKind;
          let childAmbient = f.ambient;
          if (f.header === 'enum') {
            newKind = 'enum';
            f.header = null;
          } else if (f.header === 'interface') {
            newKind = 'type-obj';
            f.header = null;
          } else if (f.header === 'class') {
            newKind = 'class';
            f.header = null;
          } else if (f.header === 'function') {
            newKind = 'block';
            f.header = null;
          } else if (f.header === 'declare') {
            newKind = 'block';
            f.header = null;
            childAmbient = true;
          } else if (f.declMode === 'import') {
            newKind = 'import';
          } else if (f.declMode === 'export') {
            const isSkip = (isIdent(k - 1, 'type') && isIdent(k - 2, 'export')) || (close !== -1 && isIdent(close + 1, 'from'));
            newKind = isSkip ? 'export-skip' : 'export-val';
            f.declMode = null;
          } else if (f.declMode === 'type-alias') {
            newKind = 'type-obj';
          } else if ((f.declMode === 'var' || f.kind === 'params' || f.kind === 'class' || f.kind === 'catch-params') && f.phase === 'type') {
            newKind = 'type-obj';
          } else if (f.inReturnType) {
            if (isPunct(k - 1, ':')) {
              newKind = 'type-obj';
            } else {
              f.inReturnType = false;
              newKind = 'block';
            }
          } else if (isDestructureBracket(k, close, f)) {
            newKind = 'destructure';
          } else if (isObjectLiteralContext(k, f)) {
            newKind = 'object';
          } else {
            newKind = 'block';
          }
          frames.push(makeFrame(newKind, false, childAmbient));
          continue;
        }
        if (t === '[') {
          const close = match[k]!;
          let newKind: FrameKind;
          if (isDestructureBracket(k, close, f)) {
            newKind = 'destructure';
          } else if (
            f.declMode === 'type-alias' ||
            f.kind === 'type-obj' ||
            f.inReturnType ||
            ((f.declMode === 'var' || f.kind === 'params' || f.kind === 'class' || f.kind === 'catch-params') && f.phase === 'type')
          ) {
            newKind = 'type-obj';
          } else {
            newKind = 'array';
          }
          frames.push(makeFrame(newKind, false, f.ambient));
          continue;
        }
        if (t === '(') {
          const close = match[k]!;
          const forHdr = f.header === 'for';
          let newKind: FrameKind;
          if (f.header === 'catch') {
            newKind = 'catch-params';
            f.header = null;
          } else if (f.header === 'function') {
            newKind = 'params';
            f.header = null;
          } else if (close !== -1 && isPunct(close + 1, '=>')) {
            newKind = 'params';
            f.header = null;
          } else if (isArrowWithReturnType(k, close, f)) {
            newKind = 'params';
            f.header = null;
          } else if (isMethodHeaderParen(k, close, f)) {
            newKind = 'params';
            f.header = null;
          } else {
            newKind = 'paren';
            if (forHdr) {
              f.header = null;
            }
          }
          frames.push(makeFrame(newKind, forHdr, f.ambient));
          continue;
        }
        if (t === ')' || t === ']' || t === '}') {
          if (frames.length > 1) {
            const closed = frames.pop()!;
            const parent = frames[frames.length - 1]!;
            if (t === ')' && closed.kind === 'params' && isPunct(k + 1, ':')) {
              parent.inReturnType = true;
            }
          }
          continue;
        }
        if (t === ';') {
          f.ternary = 0;
          f.inCase = false;
          f.declMode = null;
          f.header = null;
          f.inReturnType = false;
          if (f.kind === 'class') {
            f.phase = 'binding';
          }
          continue;
        }
        if (t === '=>') {
          f.inReturnType = false;
          f.header = null;
          continue;
        }
        if (t === '?') {
          if (
            !(
              isPunct(k + 1, ':') ||
              isPunct(k + 1, ',') ||
              isPunct(k + 1, ')') ||
              isPunct(k + 1, ']') ||
              isPunct(k + 1, ';') ||
              isPunct(k + 1, '=')
            )
          ) {
            f.ternary++;
          }
          continue;
        }
        if (t === ':') {
          if (f.ternary > 0) {
            f.ternary--;
          } else if (f.inCase) {
            f.inCase = false;
          } else if (
            (f.declMode === 'var' || f.kind === 'params' || f.kind === 'class' || f.kind === 'catch-params') &&
            f.phase === 'binding'
          ) {
            f.phase = 'type';
          }
          continue;
        }
        if (t === '=') {
          if (f.declMode === 'var' || f.kind === 'params' || f.kind === 'destructure' || f.kind === 'class') {
            f.phase = 'init';
          }
          continue;
        }
        if (t === ',') {
          if (f.declMode === 'var' || f.kind === 'params' || f.kind === 'destructure') {
            f.phase = 'binding';
          }
          continue;
        }
        continue;
      }

      if (kinds[k] === T_STRING && f.declMode === 'import' && isIdent(k - 1, 'from')) {
        f.declMode = null;
        continue;
      }
      if (kinds[k] !== T_IDENT) {
        continue;
      }

      const word = texts[k]!;
      if (word === 'require' && !afterDot(k)) {
        const nonValue =
          f.kind === 'import' ||
          f.kind === 'export-skip' ||
          f.kind === 'enum' ||
          f.kind === 'type-obj' ||
          f.ambient ||
          f.inReturnType ||
          f.declMode === 'import' ||
          f.declMode === 'type-alias' ||
          (f.kind === 'export-val' && (isIdent(k - 1, 'type') || isIdent(k - 1, 'as'))) ||
          ((f.kind === 'destructure' || f.kind === 'catch-params') && f.phase !== 'init') ||
          ((f.kind === 'params' || f.kind === 'class') && (f.phase === 'binding' || f.phase === 'type')) ||
          (f.declMode === 'var' && (f.phase === 'binding' || f.phase === 'type')) ||
          (isPunct(k + 1, ':') && f.ternary === 0 && !f.inCase);
        if (nonValue) {
          nonValues.add(k);
        }
        continue;
      }

      if (afterDot(k)) {
        continue;
      }

      if (f.kind === 'block') {
        if (word === 'import' && !isPunct(k + 1, '(') && !(isPunct(k + 1, '.') && isIdent(k + 2, 'meta')) && kinds[k + 1] !== T_STRING) {
          f.declMode = 'import';
          continue;
        }
        if (word === 'export' && (isPunct(k + 1, '{') || (isIdent(k + 1, 'type') && isPunct(k + 2, '{')))) {
          f.declMode = 'export';
          continue;
        }
        if (word === 'type' && f.declMode === null && isIdent(k + 1) && (isPunct(k + 2, '=') || isPunct(k + 2, '<'))) {
          f.declMode = 'type-alias';
          continue;
        }
        if (word === 'declare' && isIdent(k + 1)) {
          f.header = 'declare';
          continue;
        }
        if (word === 'interface' && isIdent(k + 1)) {
          f.header = 'interface';
          continue;
        }
        if (word === 'enum' && isIdent(k + 1)) {
          f.header = 'enum';
          continue;
        }
        if (word === 'for' && (isPunct(k + 1, '(') || (isIdent(k + 1, 'await') && isPunct(k + 2, '(')))) {
          f.header = 'for';
          continue;
        }
        if (word === 'catch' && isPunct(k + 1, '(')) {
          f.header = 'catch';
          continue;
        }
        if (word === 'case' && !isPunct(k + 1, ':')) {
          f.inCase = true;
          continue;
        }
      }

      if ((f.kind === 'block' || (f.kind === 'paren' && f.forHeader)) && (word === 'const' || word === 'let' || word === 'var' || word === 'using')) {
        if (isIdent(k + 1) || isPunct(k + 1, '{') || isPunct(k + 1, '[')) {
          f.declMode = 'var';
          f.phase = 'binding';
        }
        continue;
      }

      if (f.kind === 'class' && f.phase === 'binding' && !CLASS_MODIFIERS.has(word)) {
        // Member name seen; wait for `:`, `=`, `(`, `;`, or newline.
        continue;
      }

      if ((f.kind === 'block' || f.kind === 'paren' || f.kind === 'array' || f.kind === 'object') && !isPunct(k + 1, ':') && !(isPunct(k + 1, '?') && isPunct(k + 2, ':'))) {
        if (word === 'function') {
          f.header = 'function';
        } else if (word === 'class') {
          f.header = 'class';
        }
      }

      if (f.declMode === 'var' && (word === 'of' || word === 'in')) {
        f.declMode = null;
      }
    }

    return nonValues;
  };

  const isBareRequireValue = (i: number): boolean => {
    if (isTypeofPrefix(i)) {
      return false;
    }
    if (isDot(i + 1) && isIdent(i + 2)) {
      const prop = texts[i + 2]!;
      if (SAFE_REQUIRE_PROPS.has(prop)) {
        return false;
      }
      if (prop === 'resolve' && isDot(i + 3) && isIdent(i + 4, 'paths')) {
        return false;
      }
    }
    if (i > 0 && kinds[i - 1] === T_IDENT && !afterDot(i - 1)) {
      const prev = texts[i - 1]!;
      if (REQUIRE_DECL_PREFIXES.has(prev)) {
        return false;
      }
      if (prev === 'type' && (isPunct(i + 1, '=') || isPunct(i + 1, '<'))) {
        return false;
      }
      if ((prev === 'module' || prev === 'namespace') && (isPunct(i + 1, '{') || (prev === 'module' && i >= 2 && isIdent(i - 2, 'declare')))) {
        return false;
      }
    }
    if (isPunct(i + 1, '=') || isPunct(i + 1, '=>')) {
      return false;
    }
    if (isPunct(i + 1, '?') && (isPunct(i + 2, ':') || isPunct(i + 2, ')') || isPunct(i + 2, ',') || isPunct(i + 2, '='))) {
      return false;
    }
    if (isPunct(i - 1, ':') && (isPunct(i - 2, ')') || isPunct(i + 1, '='))) {
      return false;
    }
    return !getNonValueRequires().has(i);
  };

  for (let i = 0; i < n; i++) {
    if (kinds[i] !== T_IDENT || specifiers.has(i)) {
      continue;
    }
    const word = texts[i];
    if (isCreateRequire(i)) {
      const open = callOpen(i + 1);
      if (open !== -1) {
        const close = matchingParen(open);
        const literal = close !== -1 && isOwnBase(open, close);
        const directOpen = close === -1 ? -1 : callOpen(close + 1);
        const resOpen = close === -1 ? -1 : resolveOpen(close + 1);
        if (directOpen !== -1) {
          call('require', i, directOpen, literal);
        } else if (resOpen !== -1) {
          call('require-resolve', i, resOpen, literal);
        } else if (boundNameOf(i) === -1 || isExportedBinding(i)) {
          push('require', i, null); // the function escapes: `module.exports = createRequire(…)`, `export const load = …`
        }
      } else {
        push('require', i, null); // `const cr = createRequire;`, `use(createRequire)`: it may be called anywhere
      }
      continue;
    }
    if (aliases.has(word!) && !afterDot(i) && !bindings.has(i)) {
      const literal = !aliases.get(word!);
      const directOpen = callOpen(i + 1);
      const resOpen = resolveOpen(i + 1);
      if (directOpen !== -1) {
        call('require', i, directOpen, literal);
      } else if (resOpen !== -1) {
        call('require-resolve', i, resOpen, literal);
      } else {
        push('require', i, null); // the function escapes: it may load anything
      }
      continue;
    }
    if (word === 'require') {
      if (consumed.has(i)) {
        continue;
      }
      if (afterDot(i)) {
        const isModuleRequire = isIdent(i - 2, 'module') && !afterDot(i - 2);
        const isMainRequire =
          i >= 4 && isIdent(i - 2, 'main') && isDot(i - 3) && isIdent(i - 4, 'require') && !afterDot(i - 4);
        if (!isModuleRequire && !isMainRequire) {
          continue; // `obj.require(…)` is just a method or property
        }
        const directOpen = callOpen(i + 1);
        const resOpen = resolveOpen(i + 1);
        const literalOk = isModuleRequire ? !weakRequire : false;
        if (directOpen !== -1) {
          call('require', i, directOpen, literalOk);
        } else if (resOpen !== -1) {
          call('require-resolve', i, resOpen, literalOk);
        } else if (!isTypeofPrefix(isModuleRequire ? i - 2 : i - 4)) {
          push('require', i, null);
        }
        continue;
      }
      if (isFunctionDeclName(i)) {
        continue;
      }
      const directOpen = callOpen(i + 1);
      const resOpen = resolveOpen(i + 1);
      if (directOpen !== -1) {
        call('require', i, directOpen, !weakRequire);
      } else if (resOpen !== -1) {
        call('require-resolve', i, resOpen, !weakRequire);
      } else if (isBareRequireValue(i)) {
        push('require', i, null);
      }
      continue;
    }
    if (afterDot(i)) {
      continue;
    }
    switch (word) {
      case 'import':
        if (isPunct(i + 1, '(')) {
          call('dynamic', i, i + 1);
        } else if (isPunct(i + 1, '.') && isIdent(i + 2, 'meta')) {
          if (isDot(i + 3) && isIdent(i + 4)) {
            const open = callOpen(i + 5);
            if (open !== -1) {
              const prop = texts[i + 4];
              if (prop === 'glob' || prop === 'globEager') {
                glob(i, open);
              } else if (prop === 'resolve') {
                call('meta-resolve', i, open);
              }
            }
          }
        } else if (kinds[i + 1] === T_STRING) {
          push('side-effect', i, i + 1);
        } else if (i + 1 < n && !(kinds[i + 1] === T_PUNCT && NOT_AN_IMPORT.has(texts[i + 1]!))) {
          importStatement(i);
        }
        break;
      case 'export':
        exportStatement(i);
        break;
      case 'vi':
      case 'vitest':
      case 'jest':
        if (isDot(i + 1) && isIdent(i + 2)) {
          const open = callOpen(i + 3);
          if (open !== -1) {
            const method = texts[i + 2]!;
            const kind = ACTUAL_METHODS.has(method) ? 'actual' : MOCK_METHODS.has(method) ? 'mock' : null;
            const arg = open + 1;
            if (kind === null || isPunct(arg, ')')) {
              break;
            }
            if (isLiteral(arg) && (isPunct(arg + 1, ')') || isPunct(arg + 1, ','))) {
              push(kind, i, arg);
            } else if (isIdent(arg, 'import') && isPunct(arg + 1, '(') && isLiteral(arg + 2) && isPunct(arg + 3, ')')) {
              push(kind, i, arg + 2); // vi.mock(import('./x'), …)
            } else {
              push(kind, i, null);
            }
          }
        }
        break;
      case 'new':
        if (isIdent(i + 1, 'URL') && isPunct(i + 2, '(')) {
          const arg = i + 3;
          const next = after(arg);
          if (arg < n && (kinds[arg] === T_STRING || kinds[arg] === T_TEMPLATE || kinds[arg] === T_TEMPLATE_SUBST) && isPunct(next, ',') && isImportMetaUrl(next + 1)) {
            push('url', i, kinds[arg] === T_TEMPLATE_SUBST ? null : arg);
          } else if (isModuleRelativeUrl(i + 2)) {
            push('url', i, null); // a computed path: it may load any file
          }
        }
        break;
      default:
    }
  }
  return records;
}

/** Rewrites a glob pattern into case-insensitive form compatible with `globToRegExp`, or null when unsafe. */
function caseInsensitiveGlob(pattern: string): string | null {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '[') {
      const close = pattern.indexOf(']', i + 1);
      if (close === -1) {
        return null;
      }
      const cls = expandCaseClass(pattern.slice(i + 1, close));
      if (cls === null) {
        return null;
      }
      out += cls;
      i = close;
    } else if (ch === '{') {
      const close = pattern.indexOf('}', i + 1);
      if (close === -1) {
        return null;
      }
      const brace = expandCaseBrace(pattern.slice(i + 1, close));
      if (brace === null) {
        return null;
      }
      out += brace;
      i = close;
    } else {
      out += foldChar(ch, pattern.charCodeAt(i));
    }
  }
  return out;
}

function isAsciiLower(c: number): boolean {
  return c >= 0x61 && c <= 0x7a;
}

function isAsciiUpper(c: number): boolean {
  return c >= 0x41 && c <= 0x5a;
}

function isAsciiLetter(c: number): boolean {
  return isAsciiLower(c) || isAsciiUpper(c);
}

function foldChar(ch: string, code: number): string {
  return isAsciiLetter(code) ? `[${ch.toLowerCase()}${ch.toUpperCase()}]` : ch;
}

function foldAsciiLetters(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    out += foldChar(text[i]!, text.charCodeAt(i));
  }
  return out;
}

function expandCaseClass(body: string): string | null {
  if (body.length === 0) {
    return null;
  }
  let out = '[';
  let j = 0;
  if (body.startsWith('!') || body.startsWith('^')) {
    out += body[0]!;
    j = 1;
    if (j >= body.length) {
      return null;
    }
  }
  while (j < body.length) {
    const c1 = body[j]!;
    const code1 = body.charCodeAt(j);
    if (j + 2 < body.length && body[j + 1] === '-') {
      const c2 = body[j + 2]!;
      const code2 = body.charCodeAt(j + 2);
      if (isAsciiLower(code1) && isAsciiLower(code2)) {
        if (code1 > code2) {
          return null;
        }
        out += `${c1}-${c2}${c1.toUpperCase()}-${c2.toUpperCase()}`;
      } else if (isAsciiUpper(code1) && isAsciiUpper(code2)) {
        if (code1 > code2) {
          return null;
        }
        out += `${c1.toLowerCase()}-${c2.toLowerCase()}${c1}-${c2}`;
      } else if (isAsciiLetter(code1) || isAsciiLetter(code2)) {
        return null;
      } else {
        out += `${c1}-${c2}`;
      }
      j += 3;
      continue;
    }
    out += isAsciiLetter(code1) ? `${c1.toLowerCase()}${c1.toUpperCase()}` : c1;
    j++;
  }
  return `${out}]`;
}

function expandCaseBrace(inner: string): string | null {
  if (/[{[*?]/.test(inner)) {
    return null;
  }
  const alternatives = inner.split(',');
  let total = 0;
  for (const alt of alternatives) {
    let letters = 0;
    for (let j = 0; j < alt.length; j++) {
      if (isAsciiLetter(alt.charCodeAt(j))) {
        letters++;
      }
    }
    if (letters > 6) {
      return null;
    }
    total += 1 << letters;
    if (total > 64) {
      return null;
    }
  }
  const expanded: string[] = [];
  for (const alt of alternatives) {
    let acc = [''];
    for (let j = alt.length - 1; j >= 0; j--) {
      const ch = alt[j]!;
      if (isAsciiLetter(alt.charCodeAt(j))) {
        const lo = ch.toLowerCase();
        const hi = ch.toUpperCase();
        acc = [...acc.map((s) => lo + s), ...acc.map((s) => hi + s)];
      } else {
        acc = acc.map((s) => ch + s);
      }
    }
    expanded.push(...acc);
  }
  return `{${expanded.join(',')}}`;
}

/** Cooks a string or template body: escapes and line continuations, as the runtime would. */
function decodeLiteral(raw: string): string {
  if (!raw.includes('\\')) {
    return raw;
  }
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c !== '\\') {
      out += c;
      continue;
    }
    const e = raw[++i];
    switch (e) {
      case 'n':
        out += '\n';
        break;
      case 't':
        out += '\t';
        break;
      case 'r':
        out += '\r';
        break;
      case 'b':
        out += '\b';
        break;
      case 'f':
        out += '\f';
        break;
      case 'v':
        out += '\v';
        break;
      case '0':
        out += '\0';
        break;
      case 'x':
        out += String.fromCharCode(Number.parseInt(raw.slice(i + 1, i + 3), 16));
        i += 2;
        break;
      case 'u':
        if (raw[i + 1] === '{') {
          const close = raw.indexOf('}', i);
          out += String.fromCodePoint(Number.parseInt(raw.slice(i + 2, close), 16));
          i = close;
        } else {
          out += String.fromCharCode(Number.parseInt(raw.slice(i + 1, i + 5), 16));
          i += 4;
        }
        break;
      case '\r':
        if (raw[i + 1] === '\n') {
          i++;
        }
        break;
      case '\n':
      case ' ':
      case ' ':
        break;
      default:
        out += e ?? '';
    }
  }
  return out;
}
