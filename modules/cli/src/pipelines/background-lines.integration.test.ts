// Tests the digest of the lines a config's backgrounds expand to, which a verification takes from the repository's store while the backgrounds' sources hold as they were.
import nodeFS from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_LINES_FIELD } from "@haibun/core/lib/actuality/domains/trace-records.js";
import { BACKGROUND_LINES } from "@haibun/core/lib/domains/digest.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { PORT_OFFSET, STATUS } from "@haibun/core/lib/domains/protocol.js";
import { BACKGROUND_LINES_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { evidenceAgainst, type TVerification } from "../adapters/actualities.js";
import { cliPorts } from "../root.js";
import { aCheckout, conditionsOf, inStoreOf, recordRun } from "../test/recorded-runs.js";
import { verifiedWithEvidence } from "./group-evidence.js";
import { planOf } from "./plan-features.js";

const FEATURE = "/features/a.feature";
const [BACKGROUND, WORDS] = ["backgrounds/common.feature.ts", "backgrounds/words.ts"];
/** The source of a module a background imports, which states the word the background's line holds. */
const wordsOf = (word: string, comment = ""): string => `${comment}export const word = "${word}";\n`;

/** A checkout of a config with one feature and one background, whose line holds a word the source it imports states, and the reads of
 *  its verification: each counts the workers that loaded the backgrounds. */
function aCheckoutWithBackground() {
	const { dir, config } = aCheckout([`.${FEATURE}`]);
	nodeFS.mkdirSync(path.join(dir, path.dirname(BACKGROUND)));
	nodeFS.writeFileSync(path.join(dir, WORDS), wordsOf("ready"));
	nodeFS.writeFileSync(path.join(dir, BACKGROUND), 'import { word } from "./words.ts";\nexport const backgrounds = { Common: ["set state to " + JSON.stringify(word)] };\n');
	const ports = cliPorts();
	let loads = 0;
	const counted = {
		...ports,
		actualities: {
			...ports.actualities,
			expandedBackgroundsOf: (read: Parameters<typeof ports.actualities.expandedBackgroundsOf>[0]) => {
				loads += 1;
				return ports.actualities.expandedBackgroundsOf(read);
			},
		},
	};
	const verified = async (readOnly: boolean, more: Parameters<typeof conditionsOf>[2] = {}): Promise<TVerification> => {
		const v = await verifiedWithEvidence(counted, readOnly, conditionsOf(dir, config, more));
		if (v === undefined) throw new Error(`${dir} doesn't have a readable state`);
		return v;
	};
	const edit = (source: string) => nodeFS.writeFileSync(path.join(dir, WORDS), source);
	/** Records a passed run of the feature against a first verification, so the checkout holds a store, and returns the verification read after it. */
	const recorded = async (): Promise<TVerification> => {
		await recordRun(await verified(false), config, STATUS.completed, [{ path: FEATURE, status: STATUS.completed }]);
		return await verified(false);
	};
	return { dir, config, verified, edit, recorded, loads: () => loads };
}

/** The records of the backgrounds' lines the store `v` names holds. */
const heldLines = (v: TVerification) => inStoreOf(v, true, (store) => readUpTo(store, { label: BACKGROUND_LINES_LABEL, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS));

/** The features that run again against `v`, or undefined where its store holds no evidence of it. */
const rerunsOf = (v: TVerification): string[] | undefined => {
	const evidence = evidenceAgainst(v);
	return evidence === undefined ? undefined : planOf(evidence).map(({ path: at }) => at);
};

describe("the lines a config's backgrounds expand to", () => {
	it("are read from the store while the backgrounds' sources hold as they were, without loading the backgrounds", async () => {
		const { verified, recorded, loads } = aCheckoutWithBackground();
		const first = await recorded();
		const after = loads();
		const second = await verified(false);
		expect(loads(), "the second check loads no background").toBe(after);
		expect(second.digest).toEqual(first.digest);
		expect(second.digest[BACKGROUND_LINES]).toMatch(/^[0-9a-f]{64}$/);
		expect(await heldLines(second)).toHaveLength(1);
	});

	it("keep their digest where an edit to a source a background imports leaves the lines as they were, so no feature runs again", async () => {
		const { config, verified, edit, recorded, loads } = aCheckoutWithBackground();
		const first = await recorded();
		await recordRun(first, config, STATUS.completed, [{ path: FEATURE, status: STATUS.completed }]);
		const after = loads();
		edit(wordsOf("ready", "// The word a page shows once it has loaded.\n"));
		const edited = await verified(false);
		expect(loads(), "the edit loads the backgrounds once").toBe(after + 1);
		expect(edited.digest).toEqual(first.digest);
		expect(rerunsOf(edited)).toEqual([]);
		await verified(false);
		expect(loads(), "the check after it reads the store").toBe(after + 1);
		expect(await heldLines(edited), "the store holds one record of the config and its options").toHaveLength(1);
	});

	it("change their digest where an edit changes a background's line, so every feature runs again", async () => {
		const { config, verified, edit, recorded } = aCheckoutWithBackground();
		const first = await recorded();
		await recordRun(first, config, STATUS.completed, [{ path: FEATURE, status: STATUS.completed }]);
		edit(wordsOf("loaded"));
		const edited = await verified(false);
		expect(edited.digest[BACKGROUND_LINES]).not.toBe(first.digest[BACKGROUND_LINES]);
		expect(Object.keys(edited.digest).filter((key) => edited.digest[key] !== first.digest[key])).toEqual([BACKGROUND_LINES]);
		expect(rerunsOf(edited)).toEqual([FEATURE]);
	});

	it("are read by a rehearsal without a write, in a checkout with a store and in one without", async () => {
		const { verified, edit, recorded, loads } = aCheckoutWithBackground();
		const bare = await verified(true);
		expect(bare.digest[BACKGROUND_LINES]).toMatch(/^[0-9a-f]{64}$/);
		expect(nodeFS.existsSync(bare.store), "a rehearsal creates no store").toBe(false);
		const first = await recorded();
		edit(wordsOf("loaded"));
		const after = loads();
		const rehearsed = await verified(true);
		expect(loads(), "a rehearsal whose store holds other sources' lines loads the backgrounds").toBe(after + 1);
		expect(rehearsed.digest[BACKGROUND_LINES]).not.toBe(first.digest[BACKGROUND_LINES]);
		const held = await heldLines(rehearsed);
		expect(
			held.map((record) => record[BACKGROUND_LINES_FIELD.digest]),
			"the store holds the lines the last run's check read",
		).toEqual([first.digest[BACKGROUND_LINES]]);
	});

	it("are one record for a config's options whatever its port offset and its filter, and another for other module options", async () => {
		const { verified, recorded, loads } = aCheckoutWithBackground();
		const first = await recorded();
		const after = loads();
		const moved = await verified(false, { options: { [PORT_OFFSET]: 100 }, filter: ["a"] });
		expect(loads(), "a run that moves its ports reads the lines a run that doesn't read").toBe(after);
		expect(moved.digest[BACKGROUND_LINES]).toBe(first.digest[BACKGROUND_LINES]);
		await verified(false, { moduleOptions: { HAIBUN_O_WEBSERVERSTEPPER_PORT: "8123" } });
		expect(loads()).toBe(after + 1);
		expect(await heldLines(first)).toHaveLength(2);
	});
});
