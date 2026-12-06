#!/usr/bin/env node

import { parseVCaptureArgs, HELP_EXIT, runContainer } from "./adapters/vcapture.js";

process.on("unhandledRejection", (err: unknown) => {
	console.error("cli Unhandled Rejection:", err);
	if (err instanceof Error && err.stack) {
		console.error(err.stack);
	} else {
		console.error(err);
	}
});

const args = process.argv.slice(2);
const { testToRun, includeDirs, captureOptions } = parseVCaptureArgs(args, printHelp);

runContainer(testToRun, includeDirs, captureOptions);

function printHelp(exitCode: number): never {
	console[exitCode === HELP_EXIT.refused ? "error" : "info"](
		`Usage: ${process.argv[1]} [--feature-filter] [--cli-env=<name=value,...>] [--pass-env=<VAR=FOO>] [--pass-env ...] [--recreate[=boolean]] [--tts[=boolean]] [--no-capture] [--help] [--res=WxH] script features files ...`,
	);
	process.exit(exitCode);
}
