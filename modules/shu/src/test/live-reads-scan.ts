/**
 * The reads a change of the event stream starts at once. What a view reads again as the stream reports a change takes its turn among the page's
 * live reads (`page/adapters/live-reads.ts`), so the pages that follow a site don't slow the steps that write to it. The scan reads each function
 * a subscription to the stream is given, and each function of the same file it calls, for a call that reads.
 */
import ts from "typescript";
import type { TFound } from "@haibun/core/lib/test/baseline.js";
import { lineOf, parsedSource } from "@haibun/core/lib/test/repository-files.js";

/** The calls and constructions that subscribe to the stream, each given the functions a change calls. */
const SUBSCRIBES = new Set(["subscribeBatchedEvents", "batchedEvents", "batched", "TypeChangesController", "followReportedTurns"]);
/** The calls that read at once: a load's, a view's, and the page's reads of the site. */
const READS = new Set([
	"run",
	"refresh",
	"settled",
	"executeQuery",
	"refetchSnapshot",
	"refetchVisible",
	"readSnapshot",
	"openRecord",
	"callStep",
	"followCall",
	"queryGraph",
	"densityOf",
	"recordReadAt",
]);

/** The name a call or a construction names: its function's, or its method's. */
const calledName = ({ expression }: ts.CallExpression | ts.NewExpression): string | undefined =>
	ts.isIdentifier(expression) ? expression.text : ts.isPropertyAccessExpression(expression) ? expression.name.text : undefined;

const isFunction = (node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression =>
	node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** The functions a file names: its declarations, its methods, and the consts and properties that hold a function. */
function namedFunctions(source: ts.SourceFile): ReadonlyMap<string, ts.Node> {
	const named = new Map<string, ts.Node>();
	const visit = (node: ts.Node): void => {
		if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name !== undefined) named.set(node.name.getText(), node);
		else if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && isFunction(node.initializer)) named.set(node.name.getText(), node.initializer);
		ts.forEachChild(node, visit);
	};
	visit(source);
	return named;
}

/** Each call in `files` that a change of the stream makes at once and that reads, at its line. */
export function readsAtOnce(repository: string, files: readonly string[]): TFound[] {
	return files.flatMap((file) => {
		const source = parsedSource(repository, file);
		const named = namedFunctions(source);
		const found = new Map<number, TFound>();
		const followed = new Set<ts.Node>();
		/** Finds the reads in `node`, a function a change calls or a part of one, and in the functions of the file it calls or passes on. */
		const reads = (node: ts.Node): void => {
			if (followed.has(node)) return;
			followed.add(node);
			if (ts.isCallExpression(node)) {
				const name = calledName(node);
				if (name !== undefined && READS.has(name)) found.set(node.pos, { file, finding: `calls ${name} as the stream reports a change`, line: lineOf(node) });
			}
			const function_ = ts.isIdentifier(node) || ts.isPrivateIdentifier(node) ? named.get(node.text) : undefined;
			if (function_ !== undefined) reads(function_);
			ts.forEachChild(node, reads);
		};
		const visit = (node: ts.Node): void => {
			if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && SUBSCRIBES.has(calledName(node) ?? "")) node.arguments?.forEach(reads);
			ts.forEachChild(node, visit);
		};
		visit(source);
		return [...found.values()];
	});
}
