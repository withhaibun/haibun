#!/usr/bin/env node
/**
 * Writes the haibun namespace's documents as static files, from the types the built steppers declare: `npm run namespace -- <directory>`. With
 * `--check`, it reads the published `@context` instead and exits with a failure where that isn't the one the types declare.
 */
import { join } from "node:path";
import { namespaceFiles, NAMESPACE_FILE } from "@haibun/core/lib/records/pipelines/namespace-files.js";
import { publishedDifference, writeNamespaceFiles } from "@haibun/core/lib/adapters/namespace-publication.js";
import { builtDeclarations, packageSourcesOf } from "@haibun/core/lib/test/built-declarations.js";

const REPOSITORY = join(import.meta.dirname, "..");
const CHECK = "--check";
const [target] = process.argv.slice(2);
if (target === undefined) throw new Error(`State the directory to write the files to, or ${CHECK} to compare the published @context with the declared types.`);

const files = await namespaceFiles(await builtDeclarations([{ repository: REPOSITORY, roots: packageSourcesOf(REPOSITORY, "modules") }]));
if (target === CHECK) {
	const difference = await publishedDifference(files, NAMESPACE_FILE.context);
	if (difference !== undefined) throw new Error(difference);
	console.log("The published @context is the one the types declare.");
} else {
	await writeNamespaceFiles(target, files);
	console.log(`Wrote ${files.size} files to ${target}.`);
}
