/** Runs a module of a test in a process of its own, which the module's own code kills. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { findPackageJSON } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { expect } from "vitest";

/** Bundles the module `entry` from source, runs it with `args`, and waits for its kill. The bundle is made in the package that holds `entry`, so it resolves each package as `entry` does. */
export async function runUntilKilled(entry: string, args: readonly string[]): Promise<void> {
	const holding = findPackageJSON(pathToFileURL(entry));
	if (holding === undefined) throw new Error(`${entry} isn't in a package`);
	const directory = await mkdtemp(join(dirname(holding), "node_modules", ".killed-"));
	try {
		const outfile = join(directory, "killed.mjs");
		await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", packages: "external", outfile, logLevel: "silent" });
		const running = spawn(process.execPath, [outfile, ...args], { stdio: ["ignore", "ignore", "inherit"] });
		await once(running, "exit");
		expect(running.signalCode, "the process ended by its kill").toBe("SIGKILL");
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}
