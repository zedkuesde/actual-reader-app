import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, test } from 'vitest';

const readOnlyExports = new Set([
  'downloadBudget',
  'getAccounts',
  'getAccountBalance',
  'getCategories',
  'getCategoryGroups',
  'getPayees',
  'getTransactions',
  'init',
  'runBankSync',
  'shutdown',
  'sync',
]);

const sourcePatterns = [
  'server/src/**/*.{ts,tsx,js,mjs,cjs}',
  'shared/src/**/*.{ts,tsx,js,mjs,cjs}',
  'fixtures/**/*.{ts,tsx,js,mjs,cjs}',
  'web/src/**/*.{ts,tsx,js,mjs,cjs}',
];

function isActualModule(node?: ts.Node): node is ts.StringLiteralLike {
  return (
    !!node &&
    ts.isStringLiteralLike(node) &&
    /^@actual-app\/(?:api|core)(?:\/|$)/.test(node.text)
  );
}

function findForbiddenImports(file: ts.SourceFile): string[] {
  const violations: string[] = [];
  function report(node: ts.Node) {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    violations.push(`${file.fileName}:${line + 1}`);
  }

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && isActualModule(node.moduleSpecifier)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      if (
        node.moduleSpecifier.text !== '@actual-app/api' ||
        clause?.name ||
        !bindings ||
        !ts.isNamedImports(bindings) ||
        bindings.elements.some(
          ({ propertyName, name }) =>
            !readOnlyExports.has((propertyName ?? name).text),
        )
      ) {
        report(node);
      }
    } else if (
      (ts.isExportDeclaration(node) && isActualModule(node.moduleSpecifier)) ||
      (ts.isExternalModuleReference(node) && isActualModule(node.expression)) ||
      (ts.isCallExpression(node) &&
        isActualModule(node.arguments[0]) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === 'require')))
    ) {
      report(node);
    }

    ts.forEachChild(node, visit);
  }

  visit(file);
  return violations;
}

test('application sources only import approved read methods from the Actual SDK', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const files = globSync(sourcePatterns, { cwd: root });
  expect(files).toContain('server/src/actual/sdk-client.ts');
  const violations = files.flatMap((file) => {
    const contents = readFileSync(resolve(root, file), 'utf8');
    const source = ts.createSourceFile(
      file,
      contents,
      ts.ScriptTarget.Latest,
      true,
    );
    return findForbiddenImports(source);
  });
  expect(violations).toEqual([]);
});
