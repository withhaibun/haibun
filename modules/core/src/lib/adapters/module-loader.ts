/**
 * Node-only module loader. Resolves package paths and imports stepper classes.
 */
import nodeFS from "fs";
import path from "path";
import { itemAt } from "../domains/item-at.js";

type TClass = { new <T>(...args: unknown[]): T };

/**
 * Resolve and import a stepper module.
 * Supports:
 * - Package names: @haibun/monitor-tui → resolves main from package.json
 * - Explicit paths: @haibun/monitor-tui/build/index → imports directly
 * - Relative paths: ./build-local/test-server → imports from cwd
 * - A file named with its extension: ../updates/update-stepper.ts → imports it as named, as Node runs TypeScript source
 */
export async function use(module: string): Promise<TClass> {
	try {
		const resolvedPath = resolveModulePath(module);
		const re: object = (await import(resolvedPath)).default;
		checkModuleIsClass(re, module);
		return re;
	} catch (e) {
		console.error("couldn't import the module", module);
		throw e;
	}
}

function resolveModulePath(module: string): string {
	// Check if this is a directory with package.json (package reference)
	if (nodeFS.existsSync(module)) {
		if (nodeFS.statSync(module).isFile()) return module;
		const pkgPath = path.join(module, "package.json");
		if (nodeFS.existsSync(pkgPath)) {
			const pkg = JSON.parse(nodeFS.readFileSync(pkgPath, "utf-8"));
			// X-DECISION: a package.json without `main` resolves to index.js, as Node's module resolution states for a package
			// directory; the value is that external contract's default, not a precondition of haibun's.
			const main = pkg.main || "index.js";
			return path.join(module, main);
		}
		if (nodeFS.existsSync(`${module}.js`)) {
			return `${module}.js`;
		}
		const indexPath = path.join(module, "index.js");
		if (nodeFS.existsSync(indexPath)) {
			return indexPath;
		}
	}
	return `${module}.js`;
}

export function checkModuleIsClass(re: object, module: string): asserts re is TClass {
	const type = itemAt(re.toString().replace(/^ /g, "").split("\n"), 0).replace(/\s.*/, "");
	if (type !== "class") {
		throw Error(`"${module}" is ${type}, not a class`);
	}
}
