/**
 * The rule of a module's exports: a line other than its declaration names each one, so an export nothing reads is removed. The
 * repositories built on a library read its exports, so a repository reads its own exports and those of each repository it builds on together.
 */
import { join, relative } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import { listedFiles } from "../adapters/listed-files.js";
import type { TFound } from "./baseline.js";
import type { TStepperRoots } from "./built-declarations.js";
import { lineOf, nodesOf, parsedSources, typescriptFiles, type TSources } from "./repository-files.js";

export const UNNAMED_EXPORT = "exports a name that no other line names";
/** A file whose code can name an export. */
const CODE = /\.(?:[cm]?js|tsx?)$/;
/** The root of a repository, whose every file the rule reads for the names it writes. */
const EVERY_FILE = ".";

/** The names a source file declares and exports, each as its declaration writes it, apart from its default, which each import names for itself. */
function exportedNames(source: ts.SourceFile): ts.Identifier[] {
	return source.statements.flatMap((statement): ts.Identifier[] => {
		const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []).map(({ kind }) => kind) : [];
		if (!modifiers.includes(ts.SyntaxKind.ExportKeyword) || modifiers.includes(ts.SyntaxKind.DefaultKeyword)) return [];
		if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.map(({ name }) => name).filter(ts.isIdentifier);
		const name = ts.getNameOfDeclaration(statement as ts.Node as ts.Declaration);
		return name !== undefined && ts.isIdentifier(name) ? [name] : [];
	});
}

/** Each name a file of `declaring` exports that no other line of `sources` names, by its declaration's file and line. */
export function unnamedExportFindings(sources: TSources, declaring: readonly string[]): TFound[] {
	const written = new Map<string, number>();
	for (const source of sources.values()) for (const node of nodesOf(source)) if (ts.isIdentifier(node)) written.set(node.text, (written.get(node.text) ?? 0) + 1);
	return declaring.flatMap((file) => {
		const source = sources.get(file);
		const names = source === undefined ? [] : exportedNames(source);
		return names.filter(({ text }) => written.get(text) === 1).map((name) => ({ file, finding: `${UNNAMED_EXPORT}: ${name.text}`, line: lineOf(name) }));
	});
}

/** The findings of the exports each of `scopes` declares under its roots, read with every file of their repositories, by their paths from `repository`. */
export function unnamedExportsIn(repository: string, scopes: readonly TStepperRoots[]): TFound[] {
	const from = (root: string, files: readonly string[]): string[] => files.map((file) => relative(repository, join(root, file)));
	const naming = scopes.flatMap((scope) =>
		from(
			scope.repository,
			listedFiles(scope.repository, [EVERY_FILE]).filter((file) => CODE.test(file)),
		),
	);
	return unnamedExportFindings(
		parsedSources(repository, naming),
		scopes.flatMap((scope) => from(scope.repository, typescriptFiles(scope.repository, scope.roots))),
	);
}
