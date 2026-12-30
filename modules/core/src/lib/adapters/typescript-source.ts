/**
 * The one reader of TypeScript source and configs: it parses through TypeScript's native compiler, which runs as a child
 * process, and exports the compiler's node kinds, guards and scanner, so each check reads source through this module.
 * A process opens one compiler at its first parse, and the compiler's client closes it as the process exits.
 * X-DECISION: the module is an adapter, since it starts a process, and the language server reads kireji lines through it from
 * an adapter of its own: a module actuality runs doesn't import a test module, and a derivation doesn't import an adapter.
 */
import { API, ModuleKind, ModuleResolutionKind } from "typescript/sync";
import type { ParsedCommandLine, ResolvedModule } from "typescript/sync";
import { createScanner, LanguageVariant, SyntaxKind } from "typescript/ast";
import type { ImportClause, Modifier, Node, NodeArray, NoSubstitutionTemplateLiteral, SourceFile, StringLiteral } from "typescript/ast";

export * from "typescript/ast";
export type { ParsedCommandLine, ResolvedModule };

let opened: API | undefined;
const compiler = (): API => (opened ??= new API());

/** A text parsed as the file at `path`, whose extension states its syntax. The source file's `fileName` is `path` as given. */
export function parseSource(path: string, text: string): SourceFile {
	const retained = compiler().createSourceFile(path, text);
	const { sourceFile } = retained;
	// The compiler names a source file by its absolute path, and a check names a file as its caller does.
	Object.defineProperty(sourceFile, "fileName", { value: path, configurable: true });
	retained.dispose();
	return sourceFile;
}

/** Visits each child of a node in source order, until a visit returns a value other than undefined, which is returned. */
export const forEachChild = <T>(node: Node, visit: (child: Node) => T, visitList?: (children: NodeArray<Node>) => T): T | undefined => node.forEachChild(visit, visitList);

/** A node's modifiers, decorators left out. */
export const getModifiers = (node: Node): readonly Modifier[] | undefined => node.getModifiers();

/** Whether an import clause imports only types, as `import type` does. */
export const isTypeOnlyClause = (clause: ImportClause): boolean => clause.phaseModifier === SyntaxKind.TypeKeyword;

/** Whether a node is a string that holds no substitution. */
export const isStringLiteralLike = (node: Node): node is StringLiteral | NoSubstitutionTemplateLiteral =>
	node.kind === SyntaxKind.StringLiteral || node.kind === SyntaxKind.NoSubstitutionTemplateLiteral;

const COMMENTS: ReadonlySet<SyntaxKind> = new Set([SyntaxKind.SingleLineCommentTrivia, SyntaxKind.MultiLineCommentTrivia]);
const CLOSERS: ReadonlySet<SyntaxKind> = new Set([SyntaxKind.CloseBraceToken, SyntaxKind.CloseBracketToken]);

/** A text's tokens, white space and comments among them, as the compiler's scanner reads them. */
function tokensOf(text: string): { kind: SyntaxKind; written: string }[] {
	const scanner = createScanner(false, LanguageVariant.Standard, text);
	const tokens: { kind: SyntaxKind; written: string }[] = [];
	for (let kind = scanner.scan(); kind !== SyntaxKind.EndOfFile; kind = scanner.scan()) tokens.push({ kind, written: scanner.getTokenText() });
	return tokens;
}

/** The value of a JSON text that can hold comments and trailing commas, as a tsconfig can. Throws where it doesn't parse. */
export function jsonOf(file: string, text: string): unknown {
	const tokens = tokensOf(text).map((token) => (COMMENTS.has(token.kind) ? { kind: SyntaxKind.WhitespaceTrivia, written: " " } : token));
	const meant = tokens.filter(({ kind }) => kind !== SyntaxKind.WhitespaceTrivia && kind !== SyntaxKind.NewLineTrivia);
	const trailing = new Set(meant.filter((token, i) => token.kind === SyntaxKind.CommaToken && CLOSERS.has(meant[i + 1]?.kind ?? SyntaxKind.Unknown)));
	try {
		return JSON.parse(tokens.map((token) => (trailing.has(token) ? "" : token.written)).join(""));
	} catch (err) {
		throw new Error(`${file} doesn't parse as JSON: ${err instanceof Error ? err.message : String(err)}. Correct it.`);
	}
}

/** A tsconfig's options, files and references, through each config it extends. Throws where the config can't be read. */
export const projectConfigOf = (path: string): ParsedCommandLine => compiler().parseConfigFile(path);

/** Resolves a module's name from a directory, as a project whose modules resolve as Node resolves them does. */
export function nodeModuleResolver(): (name: string, directory: string) => ResolvedModule | undefined {
	const resolver = compiler().createModuleResolver({ module: ModuleKind.NodeNext, moduleResolution: ModuleResolutionKind.NodeNext });
	return (name, directory) => resolver.resolveModuleName(name, directory, ModuleKind.ESNext).resolvedModule;
}
