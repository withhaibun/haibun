/**
 * Resolves the relative path from a tracked JSON file to its generated JSON schema in `node_modules`. An editor
 * reads `$schema` offline from that relative path without needing network access or repository-specific copies.
 */
import { existsSync } from "node:fs";
import path from "node:path";

/** The JSON property naming the JSON schema of a JSON file. */
export const SCHEMA_KEY = "$schema";

/** The packages whose root directories hold generated JSON schema files. */
export const SCHEMA_PACKAGES = { core: "@haibun/core", cli: "@haibun/cli", logic: "@haibun/logic" } as const;

/** The generated JSON schema files published by `@haibun/core`. */
export const CORE_SCHEMAS = {
	specl: "haibun-core-specl.schema.json",
	baseline: "haibun-core-baseline.schema.json",
	proseAllowed: "haibun-core-prose-allowed.schema.json",
	requiredActions: "haibun-core-required-actions.schema.json",
	grants: "haibun-core-grants.schema.json",
} as const;

/** The generated JSON schema files published by `@haibun/cli`. */
export const CLI_SCHEMAS = { suite: "haibun-cli-suite.schema.json", actualities: "haibun-cli-actualities.schema.json" } as const;

/** The generated JSON schema files published by `@haibun/logic`. */
export const LOGIC_SCHEMAS = { stepGraphBaseline: "haibun-logic-step-graph-baseline.schema.json" } as const;

const NODE_MODULES = "node_modules";
const PARENT_SEGMENT = "..";
const CURRENT_PREFIX = "./";
const POSIX_SEPARATOR = "/";

/**
 * Walks ancestors from the directory containing `filePath` until `node_modules/<pkg>/<schemaFile>` exists, returning
 * its path relative to `filePath`'s directory using forward slashes. Returns undefined where the ancestor tree doesn't
 * hold that schema file, such as isolated temporary test directories.
 */
export function schemaHrefFor(filePath: string, pkg: string, schemaFile: string): string | undefined {
	const fileDir = path.dirname(path.resolve(filePath));
	for (let dir = fileDir; ; ) {
		const candidate = path.join(dir, NODE_MODULES, pkg, schemaFile);
		if (existsSync(candidate)) {
			const rel = path.relative(fileDir, candidate).split(path.sep).join(POSIX_SEPARATOR);
			return rel.startsWith(PARENT_SEGMENT) ? rel : `${CURRENT_PREFIX}${rel}`;
		}
		const parent = path.dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}
