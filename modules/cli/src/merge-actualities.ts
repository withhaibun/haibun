#!/usr/bin/env node
// The git merge driver of an actualities file. Git runs it with the base, the current branch's file and the other branch's file,
// and reads the result from the current branch's file.
import { mergeActualityFiles } from "./adapters/actualities.js";

const [base, current, other] = process.argv.slice(2);
if (base === undefined || current === undefined || other === undefined) {
	console.error(
		"haibun-merge-actualities needs three files as arguments, which git passes: the base, the current and the other file (%O %A %B). Run `npm install` to register the merge driver again.",
	);
	process.exit(2);
}
try {
	mergeActualityFiles(base, current, other);
} catch (err) {
	console.error(`haibun-merge-actualities: ${err instanceof Error ? err.message : String(err)}`);
	process.exit(1);
}
