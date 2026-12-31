/**
 * An actuality given a plan executes the planned features, in the planned order, plans again after each, and leaves the rest unrun; one without a plan executes
 * every feature as listed. Here one feature writes a text, a second reads it and a third reads what the second wrote.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getDefaultWorld, testWithWorld, warmPipeline } from "../../test/lib.js";
import { WRITE_VERB } from "../../records/domains/unit.js";
import { AStepper, declareSteps } from "../../steps/domains/stepper.js";
import { actionNotOK } from "../../domains/util.js";
import { OK, STATUS } from "../../domains/protocol.js";
import { DOMAIN_STRING } from "../../domains/domains.js";
import { featuresToRun } from "../derivations/feature-currency.js";
import { CAUSE, type TFeatureTrace } from "../domains/feature-trace.js";
import TestSteps from "../../test/TestSteps.js";
import { NO_TYPES } from "../../test/reached-types.js";

/** Its steps state to the feature's trace what a store's write and read state. */
class Notes extends AStepper {
	description = "Writes and reads notes.";
	steps = declareSteps({
		writes: {
			gwta: `write note {text: ${DOMAIN_STRING}}`,
			description: "Writes a note.",
			action: ({ text }: { text: string }) => {
				held += 1;
				this.getWorld().runtime.featureEffects?.wrote({ verb: WRITE_VERB.merge, parts: [{ label: "Note", id: "n1", ...{ fields: { text } } }] });
				return OK;
			},
		},
		finds: {
			gwta: `find {count: ${DOMAIN_STRING}} notes`,
			description: "Reads the notes, and fails where the features wrote another count of them.",
			action: ({ count }: { count: string }) => {
				const effects = this.getWorld().runtime.featureEffects;
				effects?.read("Note");
				return Number(count) === held ? OK : actionNotOK(`${held} notes`);
			},
		},
		reads: { exact: "read notes", description: "Reads the notes.", action: () => (this.getWorld().runtime.featureEffects?.read("Note"), OK) },
	});
}

/** The notes that features wrote in the actuality in progress. */
let held = 0;

const [WRITER, READER, OTHER] = ["/features/writer.feature", "/features/reader.feature", "/features/other.feature"];
const featuresOf = (text: string, other: string) => [
	{ path: WRITER, content: `write note "${text}"` },
	{ path: READER, content: "read notes" },
	{ path: OTHER, content: other },
];
const LISTED = [WRITER, READER, OTHER];

/** Runs the features where the writer writes `text`, and the last run's `traces`, where stated, plan them for the sources `changed` states. */
async function ran(text: string, traces?: readonly TFeatureTrace[], changed: readonly string[] = [], other = "passes") {
	held = 0;
	const world = getDefaultWorld();
	world.runtime.digest = {};
	if (traces !== undefined) {
		const sources = Object.fromEntries(LISTED.map((path) => [path, changed.includes(path) ? "changed" : "source"]));
		world.runtime.featuresToRun = (ended) => featuresToRun(LISTED, traces, { sources, fingerprints: {} }, 0, ended);
		world.runtime.featureTraces = traces;
		world.runtime.featureCauses = Object.fromEntries(LISTED.map((path) => [path, { kind: CAUSE.unchanged, age: 0 }]));
	}
	const [starts, ends]: [string[], string[]] = [[], []];
	world.eventLogger.subscribe((event) => {
		if (event.kind !== "lifecycle" || event.type !== "feature") return;
		if (event.stage === "start") starts.push(String(event.featurePath));
		else ends.push(String(event.status));
	});
	const { featureResults, ok, failure } = await testWithWorld(world, featuresOf(text, other), [TestSteps, Notes]);
	const left = featureResults.map(
		({ path, ok, trace, untested }): TFeatureTrace => ({
			path,
			passed: ok,
			source: "source",
			sources: {},
			used: trace?.used ?? {},
			generated: trace?.generated ?? {},
			types: NO_TYPES,
			untested,
		}),
	);
	const latest = LISTED.flatMap((path) => left.find((one) => one.path === path) ?? traces?.find((one) => one.path === path) ?? []);
	return {
		starts,
		ends,
		ok,
		failure: failure?.error.message,
		results: featureResults.map(({ path, ok }) => [path, ok]),
		paths: featureResults.map(({ path }) => path),
		left: latest,
		causes: world.runtime.featureCauses,
	};
}

beforeAll(warmPipeline);

describe("the features an actuality executes", () => {
	it("executes every feature as listed where the plan is unset", async () => {
		expect((await ran("a")).paths).toEqual(LISTED);
	});

	it("executes the planned features and leaves the rest unrun", async () => {
		const { left } = await ran("a");
		expect((await ran("a", left)).paths).toEqual([]);
		expect((await ran("a", left, [OTHER])).paths).toEqual([OTHER]);
	});

	it("leaves a feature unrun whose writer ran again and wrote the same content, and states its cause as unchanged", async () => {
		const { left } = await ran("a");
		const again = await ran("a", left, [WRITER]);
		expect(again.paths).toEqual([WRITER]);
		expect(again.causes?.[READER]).toEqual({ kind: CAUSE.unchanged, age: 0 });
	});

	it("leaves every feature current after a run of some of them", async () => {
		const { left } = await ran("a");
		const again = await ran("a", left, [READER]);
		expect(again.paths, "the writer runs too, to provide what the reader reads").toEqual([WRITER, READER]);
		expect((await ran("a", again.left)).paths).toEqual([]);
	});

	it("runs a feature whose writer ran again and wrote other content", async () => {
		const { left } = await ran("a");
		const again = await ran("b", left, [WRITER]);
		expect(again.paths).toEqual([WRITER, READER]);
		expect(again.causes?.[READER]).toMatchObject({ kind: CAUSE.informed, of: WRITER });
	});

	it("runs a feature that wrote a note of its own before it read the notes, where an earlier writer wrote other content", async () => {
		const both = `write note "its own"\nread notes`;
		const { left } = await ran("a", undefined, [], both);
		expect((await ran("a", left, [WRITER], both)).paths).toEqual([WRITER]);
		expect((await ran("b", left, [WRITER], both)).paths).toEqual([WRITER, READER, OTHER]);
	});

	it("ends a changed feature untested that reads for the first time what an unrun feature writes, and the next plan runs that one before it", async () => {
		const { left } = await ran("a");
		for (const finds of ['find "0" notes', 'find "1" notes']) {
			const again = await ran("a", left, [OTHER], finds);
			expect(again.starts, "the writer stayed unrun").toEqual([OTHER]);
			expect(again.ends, "it states neither a pass nor a failure, whichever its lines gave").toEqual([STATUS.untested]);
			expect(again.ok).toBe(false);
			expect(again.failure).toBe(
				`${OTHER} at \`${finds}\`: it read Note for the first time, which ${WRITER} writes, and ${WRITER} hasn't run. Run the same command again, which runs ${WRITER} first`,
			);
			const next = await ran("a", again.left, [], 'find "1" notes');
			expect(next.results).toEqual([
				[WRITER, true],
				[OTHER, true],
			]);
			expect((await ran("a", next.left)).paths).toEqual([]);
		}
	});

	it("runs a changed feature once where its reads need nothing that stayed unrun", async () => {
		const { left } = await ran("a");
		expect((await ran("a", left, [OTHER], 'write note "b"')).starts).toEqual([OTHER]);
	});
});
