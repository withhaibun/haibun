/**
 * Structural duplication rules read over a repository's parsed TypeScript sources:
 * - repeated code blocks of at least eight non-trivial lines across or within files;
 * - exported `*Schema` constants sharing one name across two or more source files.
 */
import ts from "typescript";
import type { TFound } from "./baseline.js";
import { lineOf, type TSources } from "./repository-files.js";

export const DUPLICATES_BLOCK = "duplicates a code block";
export const DUPLICATES_SCHEMA_NAME = "exports a schema name already exported elsewhere";
export const DUPLICATE_BLOCK_LINES = 8;
export const DUPLICATE_BLOCK_MIN_CHARS = 260;

const COMMENT_OR_DOC_PREFIXES = ["//", "/*", "*"];
const MODULE_BOUNDARY_PREFIXES = ["import ", "export {", "export type {"];
const DELIMITER_ONLY = /^[{}()[\],;]+$/;
const SCHEMA_DECLARATION = /^[A-Z][A-Za-z0-9_]*Schema$/;

type TCodeLine = { readonly line: number; readonly text: string };
type TOccurrence = { readonly file: string; readonly line: number };

/** Normalized code lines of `source`, skipping blanks, comments, module imports/re-exports, and delimiter-only lines. */
function codeLinesOf(source: ts.SourceFile): TCodeLine[] {
	const lines = source.text.split("\n");
	const result: TCodeLine[] = [];
	for (let index = 0; index < lines.length; index++) {
		const raw = lines[index];
		if (raw === undefined) continue;
		const text = raw.trim();
		if (text.length === 0) continue;
		if (COMMENT_OR_DOC_PREFIXES.some((prefix) => text.startsWith(prefix))) continue;
		if (MODULE_BOUNDARY_PREFIXES.some((prefix) => text.startsWith(prefix))) continue;
		if (DELIMITER_ONLY.test(text)) continue;
		result.push({ line: index + 1, text });
	}
	return result;
}

/** Each duplicated block of `DUPLICATE_BLOCK_LINES` or more code lines (at least `DUPLICATE_BLOCK_MIN_CHARS` chars) across or within files. */
export function duplicateBlockFindings(sources: TSources): TFound[] {
	const firstSeen = new Map<string, TOccurrence>();
	const found: TFound[] = [];
	const ordered = [...sources.entries()].sort(([a], [b]) => a.localeCompare(b));
	for (const [file, source] of ordered) {
		const code = codeLinesOf(source);
		let previousMatchedFile: string | undefined;
		for (let index = 0; index + DUPLICATE_BLOCK_LINES <= code.length; index++) {
			const firstLine = code[index];
			if (firstLine === undefined) continue;
			const chunk = code
				.slice(index, index + DUPLICATE_BLOCK_LINES)
				.map((entry) => entry.text)
				.join("\n");
			if (chunk.length < DUPLICATE_BLOCK_MIN_CHARS) {
				previousMatchedFile = undefined;
				continue;
			}
			const prior = firstSeen.get(chunk);
			if (prior === undefined) {
				firstSeen.set(chunk, { file, line: firstLine.line });
				previousMatchedFile = undefined;
				continue;
			}
			if (prior.file === file && firstLine.line - prior.line < DUPLICATE_BLOCK_LINES) {
				previousMatchedFile = undefined;
				continue;
			}
			if (previousMatchedFile !== prior.file) {
				found.push({ file, finding: `${DUPLICATES_BLOCK} also in ${prior.file}:${prior.line}`, line: firstLine.line });
			}
			previousMatchedFile = prior.file;
		}
	}
	return found;
}

/** Returns top-level exported `*Schema` constant declarations in `source`. */
function exportedSchemaNames(source: ts.SourceFile): { name: string; line: number }[] {
	const found: { name: string; line: number }[] = [];
	for (const statement of source.statements) {
		if (!ts.isVariableStatement(statement)) continue;
		const isExported = statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
		if (!isExported) continue;
		for (const declaration of statement.declarationList.declarations) {
			if (ts.isIdentifier(declaration.name) && SCHEMA_DECLARATION.test(declaration.name.text)) {
				found.push({ name: declaration.name.text, line: lineOf(declaration) });
			}
		}
	}
	return found;
}

/** Each exported `*Schema` declaration whose name is exported by more than one source file. */
export function duplicateSchemaNameFindings(sources: TSources): TFound[] {
	const byName = new Map<string, TOccurrence[]>();
	const ordered = [...sources.entries()].sort(([a], [b]) => a.localeCompare(b));
	for (const [file, source] of ordered) {
		for (const { name, line } of exportedSchemaNames(source)) {
			const list = byName.get(name);
			const occurrence = { file, line };
			if (list === undefined) byName.set(name, [occurrence]);
			else list.push(occurrence);
		}
	}
	const found: TFound[] = [];
	for (const [name, occurrences] of byName) {
		const distinctFiles = new Set(occurrences.map((entry) => entry.file));
		if (distinctFiles.size < 2) continue;
		const [first, ...duplicates] = occurrences;
		if (first === undefined) continue;
		for (const duplicate of duplicates) {
			found.push({ file: duplicate.file, finding: `${DUPLICATES_SCHEMA_NAME}: ${name} (also in ${first.file}:${first.line})`, line: duplicate.line });
		}
	}
	return found;
}
