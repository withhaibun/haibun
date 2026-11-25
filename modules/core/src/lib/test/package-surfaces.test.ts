import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
	bareFetchFindings,
	IMPORTS_OUTSIDE_IMPORTERS,
	IMPORTS_OUTSIDE_VALUES,
	IMPORTS_THE_NAMESPACE,
	LOADS_AT_RUN_TIME,
	NAMES_A_REFUSED_MEMBER,
	packageSurfaceFindings,
	RE_EXPORTS,
	type TPackageSurfaces,
	WRITES_A_REFUSED_OPTION,
} from "./package-surfaces.js";

const ADAPTER = "src/area/adapters/client.ts";
const PIPELINE = "src/area/pipelines/send.ts";
const OTHER = "src/other/pipelines/read.ts";
const CLIENT = "@example/client";
/** A surface of a package with its own HTTP client: the area's adapters import `serve` and `sign`, and don't call `fetchAll` or state `trustEveryAddress`. */
const SURFACES: TPackageSurfaces = {
	[CLIENT]: {
		importers: /^src\/area\/adapters\//,
		values: ["serve", "sign"],
		members: { fetchAll: "which opens the package's own client" },
		options: { trustEveryAddress: "which turns off the address check" },
	},
	"@example/scope/": { importers: /^src\/area\//, values: ["Note"], members: {}, options: {} },
};

/** The findings of one file of `source` at `path`, each as its finding's text. */
const findingsOf = (path: string, source: string): string[] =>
	packageSurfaceFindings(new Map([[path, ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)]]), SURFACES).map(({ finding }) => finding);

describe("a closed package's surface", () => {
	it("holds an importer to the values its surface lists, and allows a type from any file", () => {
		expect(findingsOf(ADAPTER, `import { serve, sign } from "${CLIENT}";\n`)).toEqual([]);
		expect(findingsOf(OTHER, `import type { TClient } from "${CLIENT}";\n`), "a type isn't a value at run time").toEqual([]);
		expect(findingsOf(ADAPTER, `import { serve, fetchOnce } from "${CLIENT}";\n`)).toEqual([`${IMPORTS_OUTSIDE_VALUES}: fetchOnce of ${CLIENT}`]);
		expect(findingsOf(ADAPTER, `import { serve as listen } from "${CLIENT}";\n`), "an alias reads as the value it names").toEqual([]);
	});

	it("refuses a value import outside the importers, a namespace, a default, and a subpath of the package", () => {
		expect(findingsOf(OTHER, `import { serve } from "${CLIENT}";\n`)).toEqual([`${IMPORTS_OUTSIDE_IMPORTERS}: ${CLIENT}`]);
		expect(findingsOf(ADAPTER, `import * as client from "${CLIENT}";\n`)).toEqual([`${IMPORTS_THE_NAMESPACE}: ${CLIENT}`]);
		expect(findingsOf(ADAPTER, `import client from "${CLIENT}";\n`)).toEqual([`${IMPORTS_THE_NAMESPACE}: ${CLIENT}`]);
		expect(findingsOf(ADAPTER, `import { fetchOnce } from "${CLIENT}/raw";\n`)).toEqual([`${IMPORTS_OUTSIDE_VALUES}: fetchOnce of ${CLIENT}`]);
	});

	it("refuses a closed package loaded at run time from any file, and a re-export of it, which a list of imports doesn't hold", () => {
		expect(findingsOf(ADAPTER, `export const load = () => import("${CLIENT}");\n`)).toEqual([`${LOADS_AT_RUN_TIME}: ${CLIENT}`]);
		expect(findingsOf(OTHER, `export const load = () => require("${CLIENT}");\n`)).toEqual([`${LOADS_AT_RUN_TIME}: ${CLIENT}`]);
		expect(findingsOf(ADAPTER, `export { serve } from "${CLIENT}";\n`)).toEqual([`${RE_EXPORTS}: ${CLIENT}`]);
		expect(findingsOf(ADAPTER, `export type { TClient } from "${CLIENT}";\n`), "a type re-export hands over a type alone").toEqual([]);
	});

	it("matches each package of a scope that the surfaces name by its scope", () => {
		expect(findingsOf(PIPELINE, `import { Note, Group } from "@example/scope/vocab";\n`)).toEqual([`${IMPORTS_OUTSIDE_VALUES}: Group of @example/scope/`]);
	});

	it("refuses a refused member on any value and a refused option in each file the importers name", () => {
		const source = `import { serve } from "${CLIENT}";\nexport const run = (ctx: { fetchAll(): void }) => { ctx.fetchAll(); ctx["fetchAll"](); return serve({ trustEveryAddress: true }); };\n`;
		expect(findingsOf(ADAPTER, source)).toEqual([
			`${NAMES_A_REFUSED_MEMBER}: fetchAll, which opens the package's own client`,
			`${NAMES_A_REFUSED_MEMBER}: fetchAll, which opens the package's own client`,
			`${WRITES_A_REFUSED_OPTION}: trustEveryAddress, which turns off the address check`,
		]);
		const trustEveryAddress = "const trustEveryAddress = true;";
		expect(findingsOf(ADAPTER, `${trustEveryAddress}\nexport const options = { trustEveryAddress };\n`), "a shorthand key writes the option too").toEqual([
			`${WRITES_A_REFUSED_OPTION}: trustEveryAddress, which turns off the address check`,
		]);
		expect(findingsOf(OTHER, "export const read = (ctx: { fetchAll(): void }) => ctx.fetchAll();\n"), "a file outside the importers reads its own names").toEqual([]);
	});
});

describe("a bare fetch", () => {
	/** The lines of each bare fetch in the files `texts` holds, outside the adapter `ADAPTER`, as `file:line`. */
	const bareIn = (texts: Record<string, string>): string[] =>
		bareFetchFindings(new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)])), [ADAPTER]).map(
			({ file, line }) => `${file}:${line}`,
		);

	it("is found in a source file outside the configured adapters, as fetch or through a global host", () => {
		expect(bareIn({ [PIPELINE]: "await fetch(url);\nawait globalThis.fetch(url);\nawait window.fetch(url);\n" })).toEqual([`${PIPELINE}:1`, `${PIPELINE}:2`, `${PIPELINE}:3`]);
	});

	it("isn't found in a configured adapter, outside src/, or as a fetch another value holds", () => {
		expect(bareIn({ [ADAPTER]: "await fetch(url);\n", "test/fetching.ts": "await fetch(url);\n", [OTHER]: "await client.fetch(url);\nawait ports.fetch(url);\n" })).toEqual([]);
	});
});
