#!/usr/bin/env node

import { enableCompileCache } from "node:module";

// V8 caches each module it compiles, keyed by the module's content, so a later process reads the compiled code in place of compiling
// it again. A static import runs before this module's body, so the modules of the CLI load after the cache is enabled.
enableCompileCache();
const [{ default: sourceMapSupport }, { runCli }, { cliPorts }] = await Promise.all([import("source-map-support"), import("./pipelines/run-cli.js"), import("./root.js")]);

sourceMapSupport.install();

process.on("unhandledRejection", (err) => {
	console.error("cli Unhandled Rejection:", err);
	console.error(err instanceof Error ? err.stack : err);
	process.exitCode = 1;
});

runCli(process.argv.slice(2), process.env, cliPorts()).catch((err) => {
	console.error("cli Error:", err);
	console.error(err instanceof Error ? err.stack : err);
	process.exitCode = 1;
});
