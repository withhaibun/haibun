/**
 * An instance installed as an image installs it, on a host without a git executable: it starts under its permissions, completes the RPC handshake, and lists its steps and
 * domains with the source link of each, in a folder that no checkout holds and in a checkout. Git lists no file there, so the instance returns the text of no file by a listing.
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { constants, cpSync, existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { SourceFileSchema, SourceLinkSchema } from "@haibun/core/lib/domains/source-link.js";
import { sourceNotLinkedRefusal } from "@haibun/core/steps/haibun-stepper.js";
import { SHOW_SOURCE_METHOD, SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { RpcClient } from "@haibun/core/lib/transport/adapters/rpc-client.js";
import { freePort } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";

const REPOSITORY = join(import.meta.dirname, "..");
const SCOPE = "@haibun";
/** The packages the instance runs from. */
const PACKAGES = ["cli", "core", "logic", "web-server-hono"];
const START_TIMEOUT_MS = 90_000;

/** Links each package that the directory of node_modules `from` holds into `to`, other than the workspace's own. */
function linkInstalled(from: string, to: string): void {
	if (!existsSync(from)) return;
	mkdirSync(to, { recursive: true });
	for (const name of readdirSync(from).filter((name) => !name.startsWith(".") && name !== SCOPE)) symlinkSync(join(from, name), join(to, name));
}

/** Installs the packages and one feature that serves RPC in a folder that no checkout holds, and returns the folder of its config. */
function installed(port: number): string {
	const top = testTempDir("without-git-");
	cpSync(join(REPOSITORY, "package.json"), join(top, "package.json"));
	linkInstalled(join(REPOSITORY, "node_modules"), join(top, "node_modules"));
	mkdirSync(join(top, "node_modules", SCOPE));
	for (const name of PACKAGES) {
		const [from, to] = [join(REPOSITORY, "modules", name), join(top, "modules", name)];
		cpSync(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE, filter: (at) => !["node_modules", "capture"].some((left) => at.startsWith(join(from, left))) });
		linkInstalled(join(from, "node_modules"), join(to, "node_modules"));
		symlinkSync(to, join(top, "node_modules", SCOPE, name));
	}
	const instance = join(top, "instance");
	mkdirSync(join(instance, "features"), { recursive: true });
	const moduleOptions = { HAIBUN_O_WEBSERVERSTEPPER_RPC: "true", HAIBUN_O_WEBSERVERSTEPPER_PORT: String(port) };
	const steppers = ["web-server-stepper", "test/every-caller-stepper"].map((stepper) => `${SCOPE}/web-server-hono/${stepper}`);
	writeFileSync(join(instance, "config.json"), JSON.stringify({ extends: `${SCOPE}/cli/config.base.json`, steppers, moduleOptions }));
	writeFileSync(
		join(instance, "features", "serves.feature"),
		["Feature: Serves its steps", everyCallerMay(readAction(Access.confidential)), 'webserver is listening for "an instance without git"', ""].join("\n"),
	);
	return instance;
}

/** What a listing states of a definition's source. */
const LinkedSchema = z.object({ _links: z.object({ source: SourceLinkSchema.optional() }).optional() });
const ListedSchema = z.object({ steps: z.array(LinkedSchema.extend({ method: z.string() })), domains: z.record(z.string(), LinkedSchema) });

/** Starts the instance with a PATH that holds no executable, and runs `use` with a client of it, whose first call handshakes. */
async function started(instance: string, port: number, use: (client: RpcClient) => Promise<void>): Promise<void> {
	const env = { PATH: join(instance, "features"), HOME: instance, TMPDIR: testTempDir("without-git-scratch-"), HAIBUN_STAY: "always" };
	const child = spawn(process.execPath, [join(instance, "..", "modules", "cli", "build", "cli.js"), "."], { cwd: instance, env });
	let output = "";
	for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => (output += String(chunk)));
	const exited = once(child, "exit");
	const ended = exited.then(([code]) => Promise.reject(new Error(`the instance ended with ${String(code)}: ${output.slice(-3000)}`)));
	const timing = { timeoutMs: 10_000, maxAttempts: 100, baseDelayMs: 100 };
	try {
		await Promise.race([use(new RpcClient({ baseUrl: `http://localhost:${port}`, timing, fetchImpl: fetch })), ended]);
	} finally {
		child.kill();
		await exited;
	}
}

describe("an instance on a host without git", () => {
	it.each([
		{ place: "a folder that no checkout holds", checkout: false },
		{ place: "a checkout", checkout: true },
	])("starts from $place, lists its steps and domains with their source links, and serves no file by a listing", { timeout: START_TIMEOUT_MS }, async ({ checkout }) => {
		const port = await freePort();
		const instance = installed(port);
		const top = dirname(instance);
		if (checkout) execFileSync("git", ["init", "-q"], { cwd: top, env: gitEnv() });
		await started(instance, port, async (client) => {
			const { steps, domains } = await client.call(SHOW_STEP_DEFINITIONS_METHOD, {}, ListedSchema, undefined);
			const step = steps.find(({ method }) => method === SHOW_SOURCE_METHOD)?._links?.source;
			expect(steps.filter(({ _links }) => _links?.source === undefined).map(({ method }) => method)).toEqual([]);
			const linked = [...steps, ...Object.values(domains)].flatMap(({ _links }) => _links?.source ?? []);
			expect(Object.values(domains).some(({ _links }) => _links?.source !== undefined)).toBe(true);
			expect(
				linked.filter(({ path }) => !existsSync(join(REPOSITORY, path))).map(({ path }) => path),
				"each path names a file of the repository",
			).toEqual([]);
			expect(step).toMatchObject({ package: "@haibun/core", path: "modules/core/src/steps/haibun-stepper.ts" });
			const refused = async (path: string) => {
				const error = await client.call(SHOW_SOURCE_METHOD, { package: "@haibun/core", path }, z.unknown(), undefined).catch((e: unknown) => e);
				expect(error, path).toMatchObject({ refusal: { refused: fieldRefusal("path", sourceNotLinkedRefusal(path, "@haibun/core")).refused } });
			};
			await refused("modules/core/src/lib/adapters/listed-files.ts");
			// A declaration's own source is served from a checkout, as a process that may not start git serves it.
			if (checkout) await client.call(SHOW_SOURCE_METHOD, { package: "@haibun/core", path: String(step?.path) }, SourceFileSchema, undefined);
			else await refused(String(step?.path));
		});
	});
});
