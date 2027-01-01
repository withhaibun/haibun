/**
 * What is announced is what was stored.
 *
 * A reader is told a fact by actuality announcing it and reads it back from the graph, so an announcement without a write
 * behind it is a fact that exists until the page reloads and then does not. This fails the build when a new emitter
 * announces a graph observation from somewhere that does not write one, which is how the two drifted apart before.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceDirectoryOf, sourceFiles, workspacePackages } from "./test/repository-files.js";

const REPOSITORY = fileURLToPath(new URL("../../../../", import.meta.url));

describe("a graph observation is announced by what writes it", () => {
	// The one place that defines the announcement, and the one that writes a variable's quad and announces that same
	// quad. A declaration announces the record the store derives from it. A store announces its own writes, which is the store's to declare (topology.announceWrites).
	const ANNOUNCE = [
		"modules/core/src/lib/actuality/pipelines/declared-types.ts",
		"modules/core/src/lib/actuality/pipelines/feature-variables.ts",
		"modules/core/src/lib/steps/domains/quad-types.ts",
	];

	it("is announced only where the same fact is written", () => {
		const sources = sourceFiles(REPOSITORY, Object.values(workspacePackages(REPOSITORY, "modules")).map(sourceDirectoryOf));
		const emitters = sources.filter((file) => /\bquadObservations?\(/.test(readFileSync(join(REPOSITORY, file), "utf8")));
		expect(emitters.sort(), "the scan reads the modules that announce").toEqual(expect.arrayContaining(ANNOUNCE));
		const unexpected = emitters.filter((f) => !ANNOUNCE.includes(f));
		expect(
			unexpected,
			`${unexpected.join(", ")} announces a graph observation. An announcement states a fact reached the graph, so it is made where that fact is written; a reader reloading doesn't find a fact behind an announcement made anywhere else.`,
		).toEqual([]);
	});
});
