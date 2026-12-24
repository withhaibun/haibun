import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitEnv } from "../adapters/listed-files.js";
import {
	anyDeclarations,
	DECLARES_ANY,
	EMITS_FAILED_COMPILE,
	failedCompileConfigs,
	NAMES_UNRESOLVED,
	NAMES_UNTYPED,
	REASON_UNSTATED,
	unreadDeclarationModules,
} from "./declaration-rules.js";

const REASON = "a stored row's shape is read by its own schema";

describe("the declarations a repository's build writes", () => {
	let repository = "";
	const written = (files: Record<string, string>) => {
		for (const [file, text] of Object.entries(files)) {
			mkdirSync(dirname(join(repository, file)), { recursive: true });
			writeFileSync(join(repository, file), text);
		}
		execFileSync("git", ["add", "."], { cwd: repository, env: gitEnv() });
	};
	beforeEach(() => {
		repository = mkdtempSync(join(tmpdir(), "haibun-declaration-rules-"));
		execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnv() });
	});
	afterEach(() => rmSync(repository, { recursive: true, force: true }));

	it("refuse a composite config that emits without noEmitOnError, through the config it extends", () => {
		written({
			"tsconfig.base.json": JSON.stringify({ compilerOptions: { composite: true } }),
			"tsconfig.build.json": JSON.stringify({ extends: "./tsconfig.base.json", files: [] }),
			"guarded/tsconfig.json": JSON.stringify({ extends: "../tsconfig.base.json", compilerOptions: { noEmitOnError: true }, files: [] }),
			"checked/tsconfig.json": JSON.stringify({ extends: "../tsconfig.base.json", compilerOptions: { noEmit: true }, files: [] }),
		});
		expect(failedCompileConfigs(repository)).toEqual([
			{ file: "tsconfig.base.json", finding: EMITS_FAILED_COMPILE },
			{ file: "tsconfig.build.json", finding: EMITS_FAILED_COMPILE },
		]);
	});

	it("refuse an exported schema whose declaration types a field any, and admit an enum's value named any", () => {
		written({
			"build/a.d.ts": [
				'import { z } from "zod";',
				"export declare const Lost: z.ZodObject<{",
				"    [x: string]: any;",
				"}, z.core.$strip>;",
				"export declare const Scope: z.ZodEnum<{",
				'    any: "any";',
				"}>;",
				"declare const Inner: z.ZodObject<{ a: any }>;",
			].join("\n"),
		});
		expect(anyDeclarations(repository, ["build"], {})).toEqual([{ file: "build/a.d.ts", finding: `Lost ${DECLARES_ANY}`, line: 2 }]);
	});

	it("admit an allowed file's any where the declaration's comment states the allowance's reason, and refuse it where it doesn't", () => {
		const lost = (comment: string) => `import { z } from "zod";\n/** ${comment} */\nexport declare const Row: z.ZodRecord<z.ZodString, z.ZodType<any>>;\n`;
		written({ "build/stated.d.ts": lost(`Any field: ${REASON}.`), "build/unstated.d.ts": lost("A row.") });
		const allowed = { "build/stated.d.ts": REASON, "build/unstated.d.ts": REASON };
		expect(anyDeclarations(repository, ["build"], allowed)).toEqual([{ file: "build/unstated.d.ts", finding: `Row ${REASON_UNSTATED}`, line: 3 }]);
	});

	it("name only modules that resolve from them, by the exports of the package each names", () => {
		const typed = (module: string) => `export declare const held: import("${module}").THeld;\n`;
		written({
			"node_modules/held/package.json": JSON.stringify({ name: "held", type: "module", exports: { "./*": "./build/*" } }),
			"node_modules/held/build/held.js": "export {};\n",
			"node_modules/held/build/held.d.ts": "export type THeld = string;\n",
			"build/by-exports.d.ts": typed("held/held.js"),
			"build/by-path.d.ts": `import type { Buffer } from "node:buffer";\n${typed("held/build/held.js")}`,
		});
		expect(unreadDeclarationModules(repository, ["build"], {})).toEqual([{ file: "build/by-path.d.ts", finding: `held/build/held.js ${NAMES_UNRESOLVED}`, line: 2 }]);
	});

	it("name no library without types, apart from those the repository names with their reason", () => {
		const library = (name: string) => ({
			[`node_modules/${name}/package.json`]: JSON.stringify({ name, main: "index.js" }),
			[`node_modules/${name}/index.js`]: "module.exports = {};\n",
		});
		written({
			...library("untyped"),
			...library("allowed"),
			"build/made.d.ts": 'import type { TMade } from "untyped";\nimport type { TDrawn } from "allowed";\nexport type TBoth = TMade | TDrawn;\n',
		});
		expect(unreadDeclarationModules(repository, ["build"], { allowed: "only this repository draws with it" })).toEqual([
			{ file: "build/made.d.ts", finding: `untyped ${NAMES_UNTYPED}`, line: 1 },
		]);
	});
});
