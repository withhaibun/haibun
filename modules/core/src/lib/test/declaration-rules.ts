/**
 * The declarations a repository's build writes, which another project's check reads in place of its source: each config that
 * writes them refuses to write them from a compile that failed, each exported schema's declaration states its fields' types, and each
 * module a declaration names is one its reader resolves.
 * A compile that fails still writes each declaration where its config lacks `noEmitOnError`, with `any` in place of each type
 * that didn't resolve, so a check that reads it passes a value of the wrong type.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, posix } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import type { TFound } from "./baseline.js";
import { trackedFiles } from "./group-rules.js";
import { lineOf } from "./repository-files.js";

export const EMITS_FAILED_COMPILE = "writes declarations from a compile that failed, since it lacks noEmitOnError";
export const DECLARES_ANY = "declares an exported schema with a field of type any";
export const NAMES_UNRESOLVED = "names a module that doesn't resolve, whose types a reader of the declaration reads as any";
export const NAMES_UNTYPED = "names a module without types, which a reader of the declaration reads as any";
export const REASON_UNSTATED = "is allowed to declare any, and its declaration's comment doesn't state the reason the allowance gives";

/** A config's file name. */
const CONFIG = ":(glob)**/tsconfig*.json";
/** A declaration's file name. */
const DECLARATION = /\.d\.ts$/;
/** The name through which a declaration types a zod schema. */
const ZOD = "z";

/** Each tracked config that writes declarations for another project to read, a composite config that emits, and lacks `noEmitOnError`. */
export function failedCompileConfigs(repository: string): TFound[] {
	return trackedFiles(repository, CONFIG)
		.filter((file) => {
			const { options } = ts.projectConfigOf(join(repository, file));
			return options.composite === true && options.noEmit !== true && options.noEmitOnError !== true;
		})
		.map((file) => ({ file, finding: EMITS_FAILED_COMPILE }));
}

/** The declaration files under `root`, each by its path from the repository root. */
function declarationsUnder(repository: string, root: string): string[] {
	return readdirSync(join(repository, root)).flatMap((entry) => {
		const path = posix.join(root, entry);
		if (statSync(join(repository, path)).isDirectory()) return declarationsUnder(repository, path);
		return DECLARATION.test(entry) ? [path] : [];
	});
}

/** Whether a type node names a zod type, as a schema's declaration states it: `z.ZodObject<…>`. */
const namesZod = (type: ts.TypeNode): boolean =>
	ts.isTypeReferenceNode(type) && ts.isQualifiedName(type.typeName) && ts.isIdentifier(type.typeName.left) && type.typeName.left.text === ZOD;

/** Whether a type node holds the type `any` anywhere within it. */
function holdsAny(node: ts.Node): boolean {
	return node.kind === ts.SyntaxKind.AnyKeyword || (ts.forEachChild(node, (child) => (holdsAny(child) ? true : undefined)) ?? false);
}

/** The comment a declaration states above it. */
const commentOf = (statement: ts.Statement, text: string): string => (ts.getLeadingCommentRanges(text, statement.pos) ?? []).map(({ pos, end }) => text.slice(pos, end)).join("\n");

/**
 * Each exported schema declared under `roots` whose type holds `any`. A file `allowed` names, with the reason it declares `any`, is
 * admitted where the declaration's comment states the reason, so the reason is read where the declaration is.
 */
export function anyDeclarations(repository: string, roots: readonly string[], allowed: Readonly<Record<string, string>>): TFound[] {
	return roots.flatMap((root) =>
		declarationsUnder(repository, root).flatMap((file) => {
			const text = readFileSync(join(repository, file), "utf-8");
			const source = ts.parseSource(file, text);
			return source.statements.flatMap((statement): TFound[] => {
				if (!ts.isVariableStatement(statement) || !statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) return [];
				return statement.declarationList.declarations.flatMap((declaration) => {
					const { type } = declaration;
					if (type === undefined || !namesZod(type) || !holdsAny(type)) return [];
					const reason = allowed[file];
					const line = lineOf(declaration);
					if (reason === undefined) return [{ file, finding: `${declaration.name.getText()} ${DECLARES_ANY}`, line }];
					return commentOf(statement, text).includes(reason) ? [] : [{ file, finding: `${declaration.name.getText()} ${REASON_UNSTATED}`, line }];
				});
			});
		}),
	);
}

/** The extensions of a module's file that states no types. */
const UNTYPED: ReadonlySet<string> = new Set([".js", ".jsx", ".mjs", ".cjs"]);

/** Each module a declaration under `roots` names whose types its reader doesn't read, since the module doesn't resolve from the declaration, as
 *  the compiler writes one for an inferred type of a package whose `exports` doesn't state the path, or resolves to a file without types and
 *  isn't one that `untyped` names with its reason. The check of a project that skips its libraries' declarations reports neither. */
export function unreadDeclarationModules(repository: string, roots: readonly string[], untyped: Readonly<Record<string, string>>): TFound[] {
	const resolve = ts.nodeModuleResolver();
	return roots.flatMap((root) =>
		declarationsUnder(repository, root).flatMap((file) => {
			const source = ts.parseSource(file, readFileSync(join(repository, file), "utf-8"));
			const directory = dirname(join(repository, file));
			return [...source.imports, ...source.moduleAugmentations].filter(ts.isStringLiteralLike).flatMap((named): TFound[] => {
				if (isBuiltin(named.text) || named.text in untyped) return [];
				const resolved = resolve(named.text, directory);
				if (resolved !== undefined && !UNTYPED.has(resolved.extension)) return [];
				return [{ file, finding: `${named.text} ${resolved === undefined ? NAMES_UNRESOLVED : NAMES_UNTYPED}`, line: lineOf(named) }];
			});
		}),
	);
}
