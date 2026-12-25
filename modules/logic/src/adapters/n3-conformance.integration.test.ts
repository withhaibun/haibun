/**
 * The engine's readings conform to N3: the proof a line's record holds is read as N3, and EYE derives from it exactly the statements whose records state proved, those
 * its rules conclude as well as those it states as facts. An assertion states the values its statement was proved under.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SEQ_PATH_FIELD, SeqPathSchema, type TSeqPath } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access, AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EARL, LOG, PROOF_TERMS, RDF } from "@haibun/core/lib/domains/vocabularies.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { getDefaultWorld, testWithWorld } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import { workerPool } from "@haibun/core/lib/workers/adapters/piscina-pool.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { quadsOf } from "../derivations/n3.js";
import { premiseIds, proofPartAddress } from "../derivations/proof-n3.js";
import LogicStepper from "../logic-stepper.js";
import { eyeReasoner } from "./eye.js";
import type { TReasoner } from "../ports.js";
import { derivedAsPassed, statesPassed } from "../test/proof-reader-stepper.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, AuthorityStepper, LogicStepper];

/** Runs a feature, and returns the record of its last line that starts with `line`, each record by the address of its result, and the proof of a record as N3. */
async function ran(feature: string, line: string) {
	const { world } = await testWithWorld(getDefaultWorld(), feature, STEPPERS);
	const read = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
	const records = read.map((record) => SeqPathSchema.parse(record));
	const root = records.findLast((record) => record[SEQ_PATH_FIELD.stepText].startsWith(line));
	if (root === undefined) throw new Error(`no record states the line ${line}`);
	const resultOf = (record: TSeqPath) => proofPartAddress(recordAddress(world.runtime.records, SEQ_PATH_LABEL, record[SEQ_PATH_FIELD.id]), "result");
	const n3 = await world.runtime.representations?.of(SEQ_PATH_LABEL)?.text(root[SEQ_PATH_FIELD.id]);
	if (n3 === undefined) throw new Error("no stepper declares the representation of a step's record");
	return { world, root, resultOf, byResult: new Map(records.map((record) => [resultOf(record), record])), n3, quads: quadsOf(n3) };
}

/** A waypoint whose wayfare doesn't make its proof hold, so `ensure It is set` is unknown. */
const UNKNOWN = `${FEATURE_HEADING.wayfare}: Unset\ngiven left as "no"\nwaypoint It is set with variable left is "yes"\n`;
const COUNTED = `${FEATURE_HEADING.wayfare}: Count\ngiven runs as "1"\nwaypoint Counted with variable runs is "1"\n`;
const COUNTS_ON = `given counted as 0\n${FEATURE_HEADING.wayfare}: Count one more\ngiven counted as counted + 1\nwaypoint the count goes on\n`;
const NUMBERS = "given numbers as 1 and 2 and 3\n";

/** What a line reads, the lines before it, the line, and whether a rule of its proof concludes the line's own outcome. */
const PROOFS: [string, string, string, boolean][] = [
	["a call", "", "passes", false],
	["negation of a refuted call", "", "not that fails", true],
	["negation of a proved call", "", "not that passes", false],
	["double negation", "", "not that not that passes", true],
	["implication with a proved condition", "", "if passes then passes", true],
	["implication with a refuted condition", "", "if fails then passes", true],
	["implication with a refuted action", "", "if passes then fails", false],
	["conjunction", "", "passes and passes and not that fails", true],
	["disjunction", "", "fails or passes", true],
	["disjunction of conjunctions", "", "passes and fails or passes and passes", true],
	["existence", NUMBERS, "some n in numbers is variable n is 2", true],
	["universal over proved members", NUMBERS, "every n in numbers is variable n is less than 4", true],
	["universal over a refuted member", NUMBERS, "every n in numbers is variable n is less than 3", false],
	["universal over an empty domain", "given nothing as []\n", "every n in nothing is fails", false],
	["negation of an unknown", UNKNOWN, "not that ensure It is set", false],
	["the unknown of an unknown", UNKNOWN, "unknown whether ensure It is set", false],
	["the refusal of a call its context refuses", "", 'holding only "Read:public", given x as "2" is refused', true],
	["ensure that runs its wayfare", COUNTED, "ensure Counted", true],
	["ensure whose proof holds before its wayfare", `${COUNTED}given runs as "1"\n`, "ensure Counted", true],
	["a waypoint its wayfare alone reaches", COUNTS_ON, "the count goes on", false],
	["until that proves its statements more than once", COUNTS_ON, "until the count goes on and variable counted is 2 within 5s", true],
];

describe("a line's proof in N3", () => {
	let reasoner: Pick<TReasoner, "session">;
	beforeAll(() => {
		reasoner = eyeReasoner(workerPool());
	});

	it.each(PROOFS)("EYE derives what the engine proves: %s", { timeout: 30_000 }, async (_, before, line, concluded) => {
		const { root, resultOf, byResult, n3, quads } = await ran(`${before}${line}`, line);
		const results = quads.filter(({ predicate }) => predicate.value === EARL.result).map(({ object }) => object.value);
		expect(results).toContain(resultOf(root));
		const proved = results.filter((result) => byResult.get(result)?.[SEQ_PATH_FIELD.verdict] === VERDICT.proved);
		expect(await derivedAsPassed(reasoner, n3)).toEqual(proved.sort());
		const stated = quads.filter(statesPassed).map(({ subject }) => subject.value);
		expect(!stated.includes(resultOf(root)) && proved.includes(resultOf(root)), "a rule concludes the line's outcome").toBe(concluded);
	});

	it("states each assertion's values: a quantifier's member and a waypoint's argument", { timeout: 30_000 }, async () => {
		const feature = `given names as "Ada" and "Grace"\n${FEATURE_HEADING.wayfare}: Greet\ngiven greeted as {who}\nwaypoint Greeted {who} with variable greeted is {who}\nevery name in names is ensure Greeted name`;
		const { quads } = await ran(feature, "every name");
		const objectsOf = (subject: string, predicate: string) =>
			quads.filter((one) => one.subject.value === subject && one.predicate.value === predicate).map(({ object }) => object.value);
		const bound = quads
			.filter(({ predicate }) => predicate.value === PROOF_TERMS.binding)
			.map(({ object }) => [...objectsOf(object.value, PROOF_TERMS.argument), ...objectsOf(object.value, RDF.value)].join(" "));
		expect([...new Set(bound)].sort()).toEqual(["name Ada", "name Grace", "who Ada", "who Grace"]);
	});

	it("states to a public reader the premises they can read, and doesn't name another", { timeout: 30_000 }, async () => {
		const { world, root } = await ran("passes and not that fails", "passes and");
		const [call, negation] = premiseIds(root);
		const store = world.shared.getStore();
		for (const id of [root.id, call]) await runEngineWrite(() => store.merge({ "@type": SEQ_PATH_LABEL, id, accessLevel: Access.public }));
		const n3 = await runInCall(
			callerAt({ held: [readAction(Access.public)], principal: undefined }),
			() => world.runtime.representations?.of(SEQ_PATH_LABEL)?.text(root.id) ?? Promise.resolve(""),
		);
		expect(n3).toContain(call);
		expect(n3).not.toContain(negation);
		expect(quadsOf(n3).filter(({ predicate }) => predicate.value === LOG.implies)).toEqual([]);
	});
});
