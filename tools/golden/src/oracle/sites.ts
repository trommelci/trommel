// The oracle's import sites: every place TypeScript's parser finds a module loaded at run time.
// It shares nothing with Trommel's lexer. The call lists below come from the Vitest and Jest API
// documentation. Every site returned is a runtime site by construction.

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
  'mock', 'doMock', 'unmock', 'deepUnmock', 'dontMock', 'setMock', 'requireMock', 'createMockFromModule', 'genMockFromModule',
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

export const importSites = (path: string, text: string): SiteScan => {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKindOf(path));
  const sites: Site[] = [];
  const createRequireNames = new Set<string>(['createRequire']);
  const boundNames = new Set<string>();

  const add = (node: ts.Node, kind: ImportKind, specifier: string | null, extra: Partial<Site> = {}): void => {
    sites.push({ kind, specifier, line: ts.getLineAndCharacterOfPosition(sf, node.getStart(sf)).line + 1, ...extra });
  };

  const isCreateRequireCall = (node: ts.Node): boolean =>
    ts.isCallExpression(node) &&
    ((ts.isIdentifier(node.expression) && createRequireNames.has(node.expression.text)) ||
      (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'createRequire'));

  const isBoundRequire = (callee: ts.Node): boolean =>
    (ts.isIdentifier(callee) && boundNames.has(callee.text)) || isCreateRequireCall(callee);

  const readCall = (node: ts.CallExpression): void => {
    const callee = node.expression;
    const first = node.arguments[0];
    if (callee.kind === ts.SyntaxKind.ImportKeyword) { add(node, 'dynamic', literalOf(first)); return; }
    if (isBoundRequire(callee)) { add(node, 'require', literalOf(first), { viaCreateRequire: true }); return; }
    if (ts.isIdentifier(callee) && callee.text === 'require') { add(node, 'require', literalOf(first)); return; }
    if (!ts.isPropertyAccessExpression(callee)) return;
    const receiver = callee.expression;
    const name = callee.name.text;
    if (name === 'resolve' && isBoundRequire(receiver)) {
      add(node, 'require-resolve', literalOf(first), { viaCreateRequire: true }); return;
    }
    if (name === 'resolve' && ts.isIdentifier(receiver) && receiver.text === 'require') {
      add(node, 'require-resolve', literalOf(first)); return;
    }
    if (name === 'require' && ts.isIdentifier(receiver) && receiver.text === 'module') {
      add(node, 'require', literalOf(first)); return;
    }
    if (isImportMeta(receiver)) {
      if (name === 'resolve') { add(node, 'meta-resolve', literalOf(first)); return; }
      if (name === 'glob' || name === 'globEager') { add(node, 'glob', null, { patterns: globPatterns(first) }); return; }
      return;
    }
    if (!ts.isIdentifier(receiver)) return;
    const target = first !== undefined && isDynamicImport(first) ? literalOf(first.arguments[0]) : literalOf(first);
    const [mocks, actuals] =
      receiver.text === 'vi' ? [VITEST_MOCK, VITEST_ACTUAL] : receiver.text === 'jest' ? [JEST_MOCK, JEST_ACTUAL] : [[], []];
    if (mocks.includes(name)) add(node, 'mock', target);
    else if (actuals.includes(name)) add(node, 'actual', target);
  };

  const noteBinding = (node: ts.VariableDeclaration): void => {
    if (ts.isIdentifier(node.name) && node.initializer !== undefined && isCreateRequireCall(node.initializer)) {
      boundNames.add(node.name.text);
    }
  };

  const noteImportedCreateRequire = (node: ts.ImportDeclaration): void => {
    const from = literalOf(node.moduleSpecifier);
    const bindings = node.importClause?.namedBindings;
    if ((from !== 'module' && from !== 'node:module') || bindings === undefined || !ts.isNamedImports(bindings)) return;
    for (const element of bindings.elements) {
      if ((element.propertyName ?? element.name).text === 'createRequire') createRequireNames.add(element.name.text);
    }
  };

  const walk = (node: ts.Node): void => {
    if (ts.isExpressionWithTypeArguments(node)) { walk(node.expression); return; }
    if (ts.isTypeNode(node)) return;
    if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) return;
    if (ts.isImportDeclaration(node)) {
      if (node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword) return;
      noteImportedCreateRequire(node);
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
    if (ts.isVariableDeclaration(node)) noteBinding(node);
    if (ts.isCallExpression(node)) readCall(node);
    else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL') {
      const args = node.arguments ?? [];
      if (args[1] !== undefined && isImportMetaUrl(args[1])) add(node, 'url', literalOf(args[0]));
    }
    ts.forEachChild(node, walk);
  };

  walk(sf);
  return { sites, parseErrors: parseErrorCount(sf) };
};
