#!/usr/bin/env node

import { homedir } from "node:os";
import { enableCompileCacheIn } from "./adapters/compile-cache.js";
import { compileCacheDir } from "./domains/compile-cache.js";

// V8 caches each module it compiles, keyed by the module's content, so a later process reads the compiled code in place of compiling
// it again. The cache is the user's own directory, since compiled code another user wrote would run as this process. A static import
// runs before this module's body, so the modules of the CLI load after the cache is enabled.
enableCompileCacheIn(compileCacheDir(process.env, homedir()));
const [{ default: sourceMapSupport }, { runCli }, { cliPorts }] = await Promise.all([import("source-map-support"), import("./pipelines/run-cli.js"), import("./root.js")]);

sourceMapSupport.install();

process.on("unhandledRejection", (err) => {
	console.error("cli Unhandled Rejection:", err);
	console.error(err instanceof Error ? err.stack : err);
	process.exitCode = 1;
});

// The CLI exits once, with the status its run returns, so a run's open servers and timers don't hold the process after it ends.
runCli(process.argv.slice(2), process.env, cliPorts()).then(
	(status) => process.exit(status),
	(err: unknown) => {
		console.error("cli Error:", err);
		console.error(err instanceof Error ? err.stack : err);
		process.exit(1);
	},
);
