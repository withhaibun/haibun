import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
	exitFindings,
	EXIT_UNSTATED,
	EXIT_UNUSED,
	IO_PRIMITIVE,
	ioAdaptersIn,
	ioPrimitiveFindings,
	USES_IO_PRIMITIVE,
	RUNS_THROUGH_A_SHELL,
	shellCommandFindings,
	STARTS_WITHOUT_ENV,
	unstatedEnvFindings,
	IMPORTS_OUTSIDE_IMPORTERS,
	IMPORTS_OUTSIDE_VALUES,
	IMPORTS_THE_NAMESPACE,
	LOADS_AT_RUN_TIME,
	NAMES_A_REFUSED_MEMBER,
	ownedNameFindings,
	packageSurfaceFindings,
	privateKeysMadeIn,
	RE_EXPORTS,
	type TPackageSurfaces,
	USES_AN_OWNED_NAME,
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

describe("a name that files own", () => {
	const why = "which makes a private key";
	const usedIn = (path: string, source: string) =>
		ownedNameFindings(new Map([[path, ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)]]), privateKeysMadeIn([ADAPTER], why)).map(({ finding }) => finding);

	it.each([
		"await crypto.subtle.generateKey(P256, true, []);",
		'await crypto.subtle["generateKey"](P256, true, []);',
		"const { generateKey } = crypto.subtle;",
		"const { generateKey: make } = crypto.subtle;",
		'import { generateKey as make } from "node:crypto";',
	])("is used by its owners alone: %s", (source) => {
		expect(usedIn(ADAPTER, source)).toEqual([]);
		expect(usedIn(PIPELINE, source)).toEqual([`${USES_AN_OWNED_NAME}: generateKey, ${why}`]);
	});

	it("may be declared and imported as a type by any file", () => {
		expect(usedIn(PIPELINE, 'import type { generateKey } from "node:crypto";\ninterface IMaker { generateKey(): void }\n')).toEqual([]);
	});
});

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

describe("a file that opens a connection through an exit", () => {
	it("is found where the repository doesn't state what bounds what it sends, as is a statement of a file that opens none", () => {
		const [UNLISTED, RENAMED, TYPED, LISTED, FORMER] = ["src/unlisted.ts", "src/renamed.ts", "src/typed.ts", "src/listed.ts", "src/former.ts"] as const;
		const texts = {
			[UNLISTED]: 'import { egress } from "../../adapters/egress-zone.js";\n',
			[RENAMED]: '\nimport { endpointFetch as leave } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";\n',
			[TYPED]: 'import type { egress } from "@haibun/core/lib/adapters/egress-gate.js";\n',
			[LISTED]: 'import { egress } from "@haibun/core/lib/adapters/egress-gate.js";\n',
			[FORMER]: 'import { withinEgressZone } from "@haibun/core/lib/adapters/egress-gate.js";\n',
		};
		expect(exitFindings(sourcesOf(texts), { [LISTED]: "sends no record", [FORMER]: "sends no record" })).toEqual([
			{ file: UNLISTED, finding: EXIT_UNSTATED, line: 1 },
			{ file: RENAMED, finding: EXIT_UNSTATED, line: 2 },
			{ file: FORMER, finding: EXIT_UNUSED },
		]);
	});
});

/** The sources of `texts`, by file. */
const sourcesOf = (texts: Record<string, string>) => new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));

describe("a use of an I/O primitive", () => {
	/** Each use of an I/O primitive in the files `texts` holds, as `file:line finding`. */
	const usesIn = (texts: Record<string, string>): string[] => ioPrimitiveFindings(sourcesOf(texts)).map(({ file, line, finding }) => `${file}:${line} ${finding}`);

	it("is found as a bare fetch, through a global host or not, and as an import of a Node I/O module, static or dynamic", () => {
		const text =
			'import { spawn } from "child_process";\nimport * as net from "node:net";\nawait fetch(url);\nawait globalThis.fetch(url);\nawait import("node:worker_threads");\n';
		expect(usesIn({ [PIPELINE]: text })).toEqual([
			`${PIPELINE}:1 ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.childProcess}`,
			`${PIPELINE}:2 ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.net}`,
			`${PIPELINE}:3 ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.fetch}`,
			`${PIPELINE}:4 ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.fetch}`,
			`${PIPELINE}:5 ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.workerThreads}`,
		]);
	});

	it("is found where a file passes the global fetch as a value", () => {
		expect(usesIn({ [PIPELINE]: "const client = new RpcClient({ baseUrl, fetchImpl: fetch });\n" })).toEqual([`${PIPELINE}:1 ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.fetch}`]);
	});

	it("isn't found for a type import, another module, a fetch another value holds, or a key, a type or a name of its own", () => {
		const text =
			'import type { Server } from "node:http";\nimport { join } from "node:path";\nawait client.fetch(url);\nconst ports = { fetch: send };\ntype TSend = typeof fetch;\n';
		expect(usesIn({ [OTHER]: text })).toEqual([]);
	});

	it("is found as a read of the page's address or its history, through a global host or not, and as an event that reports a change of it", () => {
		const text =
			'const { hash } = location;\nwindow.history.back();\ndocument.location.reload();\nwindow.addEventListener("hashchange", read);\nconst follow = { popstate: read };\n';
		expect(usesIn({ [PIPELINE]: text })).toEqual([1, 2, 3, 4].map((line) => `${PIPELINE}:${line} ${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.address}`));
	});

	it("isn't found for a name a parameter, a variable or a loop around it declares", () => {
		const text =
			"const at = (location) => location.line;\nfunction trail({ history }) { return () => history.length; }\nfor (const location of places) show(location);\nfunction one() { const history = read(); return history; }\n";
		expect(usesIn({ [OTHER]: text })).toEqual([]);
	});

	it("names the adapters a baseline records for each primitive", () => {
		const recorded = { [ADAPTER]: { [`${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.fetch}`]: 1 }, [OTHER]: { [`${USES_IO_PRIMITIVE} ${IO_PRIMITIVE.fetch}`]: 2, "another finding": 1 } };
		expect(ioAdaptersIn(recorded)).toBe(`${IO_PRIMITIVE.fetch} in ${[ADAPTER, OTHER].sort().join(", ")}`);
	});
});

describe("a program a source starts", () => {
	const startedIn = (text: string): string[] =>
		unstatedEnvFindings(new Map([[PIPELINE, ts.createSourceFile(PIPELINE, text, ts.ScriptTarget.Latest, true)]])).map(({ finding, line }) => `${line}: ${finding}`);

	it("is found where the call that starts it doesn't state its env, by the name the file gives the function", () => {
		const text =
			'import { execFile, execFileSync as run, spawn } from "node:child_process";\nconst git = promisify(execFile);\nrun("npm", ["link"]);\nspawn(file, args, { detached: true });\ngit("git", args, { cwd });\n';
		expect(startedIn(text)).toEqual([`3: ${STARTS_WITHOUT_ENV}: run`, `4: ${STARTS_WITHOUT_ENV}: spawn`, `5: ${STARTS_WITHOUT_ENV}: git`]);
	});

	it("isn't found where the call states its env, or where the function isn't one of child_process", () => {
		const text =
			'import { fork, spawn } from "child_process";\nimport { run } from "./run.js";\nspawn(file, args, { env });\nfork(file, args, { env: shellEnvironment() });\nrun(file, args);\n';
		expect(startedIn(text)).toEqual([]);
	});
});

describe("a command a shell reads", () => {
	const shellIn = (text: string): string[] =>
		shellCommandFindings(new Map([[PIPELINE, ts.createSourceFile(PIPELINE, text, ts.ScriptTarget.Latest, true)]])).map(({ finding, line }) => `${line}: ${finding}`);

	it("is found where a file imports exec or execSync, or states shell: true", () => {
		const text = 'import { exec, execSync as run, spawn } from "node:child_process";\nspawn(command, { shell: true });\n';
		expect(shellIn(text)).toEqual([`1: ${RUNS_THROUGH_A_SHELL}: imports exec`, `1: ${RUNS_THROUGH_A_SHELL}: imports execSync`, `2: ${RUNS_THROUGH_A_SHELL}: states shell: true`]);
	});

	it("isn't found for a command run as an executable and an argument array", () => {
		expect(shellIn('import { execFileSync, spawn } from "child_process";\nexecFileSync("npm", ["link", name]);\nspawn(file, args, { detached: true });\n')).toEqual([]);
	});
});
