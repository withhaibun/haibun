/**
 * The rule sets a reasoning reads, each an N3 file: the logic module's under `src/rules` by name, and another module's by its URL.
 * Each is read once and parsed by N3.js when first read, so an error in a rule fails as its set loads, naming the set.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Parser } from "n3";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { sourcePathOfFile } from "@haibun/core/lib/adapters/source-files.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TRuleSource } from "../domains/reasoning.js";

/** Returns a rule set's name as a message states it: the source that holds it, or its name or path where no checkout holds its file. */
function ruleSetSaid(set: TRuleSource, file: URL): string {
	const source = sourcePathOfFile(fileURLToPath(file));
	if (source !== undefined) return source;
	return set instanceof URL ? fileURLToPath(set) : set;
}

/** Returns the text of each rule set by its name or its URL, read and parsed on its first request. */
export function ruleLibrary(): (set: TRuleSource) => string {
	const held = new Map<string, string>();
	return (set) => {
		const file = set instanceof URL ? set : pathToFileURL(createRequire(import.meta.url).resolve(`@haibun/logic/rules/${set}.n3`));
		const read = held.get(file.href);
		if (read !== undefined) return read;
		const text = readFileSync(file, "utf-8");
		try {
			new Parser({ format: MEDIA_TYPE.n3 }).parse(text);
		} catch (caught) {
			throw new Error(`the rule set ${ruleSetSaid(set, file)} isn't valid N3, and N3.js couldn't parse it: ${errorDetail(caught)}. Correct its rules.`);
		}
		held.set(file.href, text);
		return text;
	};
}
