// The oracle's import sites: every place TypeScript's parser finds a module loaded at run time.
// It shares nothing with Trommel's lexer. The call lists below come from the Vitest and Jest API
// documentation. Every site returned is a runtime site, except in ambient code: `declare namespace`,
// `declare global` and `declare const … = require()` still give sites, which are extras only.

import ts from 'typescript';
import type { ImportKind } from '@trommel/core';

export interface Site {
  readonly kind: ImportKind;
  readonly specifier: string | null;
  readonly line: number;
  readonly patterns?: readonly string[] | null;
  readonly viaCreateRequire?: true;
}

export interface SiteScan {
  readonly sites: readonly Site[];
  readonly parseErrors: number;
}

export const VITEST_MOCK: readonly string[] = ['mock', 'doMock', 'unmock', 'doUnmock', 'importMock'];
export const VITEST_ACTUAL: readonly string[] = ['importActual'];
export const JEST_MOCK: readonly string[] = [
  'mock', 'doMock', 'unmock', 'deepUnmock', 'dontMock', 'setMock', 'requireMock', 'createMockFromModule', 'genMockFromModule', 'unstable_mockModule',
];
export const JEST_ACTUAL: readonly string[] = ['requireActual'];

const scriptKindOf = (path: string): ts.ScriptKind => {
  const dot = path.lastIndexOf('.');
  switch (dot < 0 ? '' : path.slice(dot).toLowerCase()) {
    case '.tsx': return ts.ScriptKind.TSX;
    case '.jsx': return ts.ScriptKind.JSX;
    case '.ts': case '.mts': case '.cts': return ts.ScriptKind.TS;
    default: return ts.ScriptKind.JS;
  }
};

// TypeScript keeps its parse diagnostics off the public type; this is the one place that reaches for them.
const parseErrorCount = (sf: ts.SourceFile): number =>
  (sf as unknown as { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length;

const literalOf = (node: ts.Node | undefined): string | null =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;

const isImportMeta = (node: ts.Node): boolean =>
  ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword && node.name.text === 'meta';

const isImportMetaUrl = (node: ts.Node): boolean =>
  ts.isPropertyAccessExpression(node) && node.name.text === 'url' && isImportMeta(node.expression);

const isDynamicImport = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;

const globPatterns = (arg: ts.Expression | undefined): readonly string[] | null => {
  const one = literalOf(arg);
  if (one !== null) return [one];
  if (arg === undefined || !ts.isArrayLiteralExpression(arg)) return null;
  const all: string[] = [];
  for (const element of arg.elements) {
    const text = literalOf(element);
    if (text === null) return null;
    all.push(text);
  }
  return all;
};

// Parentheses and casts (`as`, `satisfies`, `!`, `<T>x`) do not change what runs.
const unwrap = (node: ts.Node): ts.Node => {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) || ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
};

// `a.b` or `a['b']` with a literal key.
const memberOf = (node: ts.Node): { readonly receiver: ts.Expression; readonly name: string } | null => {
  if (ts.isPropertyAccessExpression(node)) return { receiver: node.expression, name: node.name.text };
  if (ts.isElementAccessExpression(node)) {
    const key = literalOf(node.argumentExpression);
    return key === null ? null : { receiver: node.expression, name: key };
  }
  return null;
};

const isRequireIdent = (node: ts.Node | undefined): boolean => node !== undefined && ts.isIdentifier(node) && node.text === 'require';

export const importSites = (path: string, text: string): SiteScan => {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKindOf(path));
  const sites: Site[] = [];
  const createRequireNames = new Set<string>(['createRequire']);
  const boundNames = new Set<string>();

  const add = (node: ts.Node, kind: ImportKind, specifier: string | null, extra: Partial<Site> = {}): void => {
    sites.push({ kind, specifier, line: ts.getLineAndCharacterOfPosition(sf, node.getStart(sf)).line + 1, ...extra });
  };

  const isCreateRequireCall = (node: ts.Node): boolean => {
    const call = unwrap(node);
    return (
      ts.isCallExpression(call) &&
      ((ts.isIdentifier(call.expression) && createRequireNames.has(call.expression.text)) ||
        (ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'createRequire'))
    );
  };

  const isBoundRequire = (callee: ts.Node): boolean =>
    (ts.isIdentifier(callee) && boundNames.has(callee.text)) || isCreateRequireCall(callee);

  const runnerOf = (receiver: ts.Node): 'vitest' | 'jest' | null => {
    if (ts.isIdentifier(receiver)) return receiver.text === 'vi' || receiver.text === 'vitest' ? 'vitest' : receiver.text === 'jest' ? 'jest' : null;
    return ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'jest' && isImportMeta(receiver.expression) ? 'jest' : null;
  };

  const readCall = (node: ts.CallExpression): void => {
    // With no argument nothing is loaded: require() and its kin throw, import() is a syntax error, and
    // import.meta.resolve() resolves no repository file, since Node looks up the bare name "undefined".
    // A spread counts as an argument, so require(...names) is still a non-literal load. The walk still
    // descends into the call, so require('x').config() keeps its inner site.
    if (node.arguments.length === 0) return;
    const callee = node.expression;
    const first = node.arguments[0];
    if (callee.kind === ts.SyntaxKind.ImportKeyword) { add(node, 'dynamic', literalOf(first)); return; }
    if (isBoundRequire(callee)) { add(node, 'require', literalOf(first), { viaCreateRequire: true }); return; }
    if (ts.isIdentifier(callee) && callee.text === 'require') { add(node, 'require', literalOf(first)); return; }
    const access = memberOf(callee);
    if (access === null) return;
    const { receiver, name } = access;
    if (name === 'resolve' && isBoundRequire(receiver)) {
      add(node, 'require-resolve', literalOf(first), { viaCreateRequire: true }); return;
    }
    if (name === 'resolve' && ts.isIdentifier(receiver) && receiver.text === 'require') {
      add(node, 'require-resolve', literalOf(first)); return;
    }
    if (name === 'require' && ts.isIdentifier(receiver) && receiver.text === 'module') {
      add(node, 'require', literalOf(first)); return;
    }
    // require.main.require resolves from the main module; like createRequire, the base is not judged here.
    if (name === 'require' && memberOf(receiver)?.name === 'main' && isRequireIdent(memberOf(receiver)?.receiver)) {
      add(node, 'require', literalOf(first)); return;
    }
    if (isImportMeta(receiver)) {
      if (name === 'resolve') { add(node, 'meta-resolve', literalOf(first)); return; }
      if (name === 'glob' || name === 'globEager') { add(node, 'glob', null, { patterns: globPatterns(first) }); return; }
      return;
    }
    const runner = runnerOf(receiver);
    if (runner === null) return;
    const target = first !== undefined && isDynamicImport(first) ? literalOf(first.arguments[0]) : literalOf(first);
    const [mocks, actuals] = runner === 'vitest' ? [VITEST_MOCK, VITEST_ACTUAL] : [JEST_MOCK, JEST_ACTUAL];
    if (mocks.includes(name)) add(node, 'mock', target);
    else if (actuals.includes(name)) add(node, 'actual', target);
  };

  // `require('module')`, `await import('node:module')`: where a destructured createRequire comes from.
  const isModuleLoad = (node: ts.Node): boolean => {
    let inner = unwrap(node);
    if (ts.isAwaitExpression(inner)) inner = unwrap(inner.expression);
    if (!ts.isCallExpression(inner)) return false;
    const callee = inner.expression;
    const loads = callee.kind === ts.SyntaxKind.ImportKeyword || isRequireIdent(callee);
    const from = literalOf(inner.arguments[0]);
    return loads && (from === 'module' || from === 'node:module');
  };

  // Whole-file pre-pass, so a use above its binding is still seen. Names first (they feed the bindings).
  const collect = (node: ts.Node, pass: 1 | 2): void => {
    if (pass === 1) {
      if (ts.isImportDeclaration(node)) {
        const from = literalOf(node.moduleSpecifier);
        const bindings = node.importClause?.namedBindings;
        if ((from === 'module' || from === 'node:module') && bindings !== undefined && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) {
            if ((element.propertyName ?? element.name).text === 'createRequire') createRequireNames.add(element.name.text);
          }
        }
      } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer !== undefined && isModuleLoad(node.initializer)) {
        for (const element of node.name.elements) {
          const key = element.propertyName ?? element.name;
          if (ts.isIdentifier(key) && key.text === 'createRequire' && ts.isIdentifier(element.name)) createRequireNames.add(element.name.text);
        }
      }
    } else if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name) && node.initializer !== undefined && isCreateRequireCall(node.initializer)) boundNames.add(node.name.text);
    } else if (
      ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) && isCreateRequireCall(node.right)
    ) {
      boundNames.add(node.left.text);
    }
    ts.forEachChild(node, (child) => { collect(child, pass); });
  };

  const walk = (node: ts.Node): void => {
    // ExpressionWithTypeArguments is a type node, but its expression runs (`extends require('x').B<T>`).
    if (ts.isExpressionWithTypeArguments(node)) { walk(node.expression); return; }
    if (ts.isTypeNode(node)) return;
    if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) return;
    if (ts.isImportDeclaration(node)) {
      if (node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword) return;
      add(node, node.importClause === undefined ? 'side-effect' : 'static', literalOf(node.moduleSpecifier));
      return;
    }
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier !== undefined && !node.isTypeOnly) add(node, 'reexport', literalOf(node.moduleSpecifier));
      return;
    }
    if (ts.isImportEqualsDeclaration(node)) {
      if (!node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
        add(node, 'import-equals', literalOf(node.moduleReference.expression));
      }
      return;
    }
    if (ts.isCallExpression(node)) readCall(node);
    else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL') {
      const args = node.arguments ?? [];
      if (args[1] !== undefined && isImportMetaUrl(args[1])) add(node, 'url', literalOf(args[0]));
    }
    ts.forEachChild(node, walk);
  };

  collect(sf, 1);
  collect(sf, 2);
  walk(sf);
  return { sites, parseErrors: parseErrorCount(sf) };
};
