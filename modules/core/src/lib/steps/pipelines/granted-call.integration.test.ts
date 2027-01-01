/**
 * The grants of an agent, read by the gate for each step: each step runs under one grant, which states its actions, its records and the steps it is for, and a waypoint's lines are steps too.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { CAPABILITY_LABEL, readAction, READS_NOTHING_ITSELF } from "../../domains/actions.js";
import { Access } from "../../domains/access-levels.js";
import { accessBound, callReadsRecords, callerAt, holdingGrants, inCall, runInCall } from "../../domains/capability-context.js";
import { declareDomain } from "../../domains/declared-at.js";
import { wayfareHeading } from "../../domains/feature-headings.js";
import { confinedToRecords, type THeldGrant, type THeldGrants } from "../../domains/held-delegations.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { recordsFields, type TNamedRecord } from "../../domains/readable.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { DOMAIN_PERSISTED_TYPE } from "../../domains/domain-topology.js";
import { DOMAIN_RECORD_ID } from "../../domains/domains.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { actionNotOK, actionOK } from "../../domains/util.js";
import { referenceTo } from "../../records/domains/unit.js";
import { AS_COLLECTION } from "../../domains/vocabularies.js";
import { stubVerifier } from "../../test/fake-authority.js";
import { failWithDefaults, mergedAt, passWithDefaults, warmSteppers } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { stepMethodName } from "../domains/step-method.js";
import { AStepper, declareSteps, READING, type IStepperCycles } from "../domains/stepper.js";
import AuthorityStepper from "../../../steps/authority-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import { lacksActionCallRefused } from "../../transport/domains/rpc-wire.js";

const [FOLDER, PAPER] = ["TestFolder", "TestPaper"];
const [STAMP, SHRED, COUNT] = ["Papers:stamp", "Papers:shred", "Papers:count"];
const AGENT = "did:key:an-agent";
const IN_FOLDER = { label: FOLDER, id: "taxes" };
/** A paper in the folder, and one that isn't in it. */
const [FILED, LOOSE] = ["receipt", "letter"];

const named = (label: string, type = {}) =>
	declareDomain({
		selectors: [label.toLowerCase()],
		schema: z.object({ id: z.string() }),
		description: TEST_STEP,
		topology: { persistedAs: label, identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel }, ...type },
	});

/** The grants the next feature's agent holds, the capabilities that are revoked, and the grant each step that ran was under. */
let held: THeldGrants = { holder: AGENT, grants: [] };
const revoked = new Set<string>();
/** The confidential records that the next feature's agent reads by name, where it states them. */
let scoped: TNamedRecord[] | undefined;
let ran: { step: string; under: string | undefined; holds: unknown; reads: ReturnType<typeof accessBound>["ceiling"] | undefined; named?: readonly TNamedRecord[] | undefined }[] =
	[];
afterEach(() => {
	revoked.clear();
	ran = [];
	scoped = undefined;
});

const grant = (name: string, actions: string[], { record, ...limits }: { record?: TNamedRecord; steps?: string[]; expires?: string } = {}): THeldGrant => {
	const { expires, ...steps } = limits;
	const own = confinedToRecords({ held: actions }, record === undefined ? undefined : [record]);
	if ("refused" in own) throw new Error(own.refused);
	return { ...own, ...steps, delegation: { label: CAPABILITY_LABEL, id: name }, chain: { capabilities: [name], ...(expires === undefined ? {} : { expires }) } };
};

/** The read of unrestricted records, which a statement's qualifier and a waypoint's step require. */
const reads = () => grant("reading", [readAction(Access.unrestricted)]);

class PapersStepper extends AStepper {
	description = "Steps an agent calls on papers in folders, each of which records the grant it ran under.";
	cycles: IStepperCycles = {
		getConcerns: () => ({ domains: [named(FOLDER, { type: AS_COLLECTION }), named(PAPER)] }),
		startFeature: async () => {
			heldAuthority(this.getWorld().runtime, "a test's grants").registerVerifier(
				stubVerifier({ verify: () => Promise.resolve({ ok: false, error: "no document is presented" }), revokedIn: (ids) => Promise.resolve(ids.find((id) => revoked.has(id))) }),
			);
			const store = this.getWorld().shared.getStore();
			await mergedAt(store, { "@type": FOLDER, id: IN_FOLDER.id }, Access.confidential);
			await mergedAt(store, { "@type": PAPER, id: FILED, [LinkRelations.CONTEXT.rel]: referenceTo(FOLDER, IN_FOLDER.id) }, Access.confidential);
			await mergedAt(store, { "@type": PAPER, id: LOOSE }, Access.confidential);
		},
	};
	private ran(step: string) {
		const call = inCall();
		ran.push({ step, under: call?.delegation?.id, holds: call?.held, reads: callReadsRecords() ? accessBound().ceiling : undefined, named: call?.readScope?.records });
		return Promise.resolve(actionOK());
	}
	steps = declareSteps({
		asAnAgent: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: "as an agent, {what: statement}",
			contract: { products: { of: "what" }, changes: [] },
			reading: READING.within,
			context: () =>
				Promise.resolve(<T>(run: () => Promise<T>) =>
					runInCall(holdingGrants(callerAt({ held: [readAction(Access.confidential)], principal: AGENT, ...recordsFields(scoped) }), held), run),
				),
		},
		stamp: {
			description: TEST_STEP,
			capability: STAMP,
			gwta: `stamp {type: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}`,
			recordIds: { id: "type" },
			action: () => this.ran("stamp"),
		},
		shred: {
			description: TEST_STEP,
			capability: SHRED,
			gwta: `shred {type: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}`,
			recordIds: { id: "type" },
			action: () => this.ran("shred"),
		},
		count: { description: TEST_STEP, capability: COUNT, gwta: "count the papers", action: () => this.ran("count") },
		recount: { description: TEST_STEP, capability: COUNT, gwta: "recount the papers", action: () => this.ran("recount") },
		stamped: {
			description: TEST_STEP,
			capability: COUNT,
			gwta: "a paper was stamped",
			action: () => (ran.some(({ step }) => step === "stamp") ? this.ran("stamped") : Promise.resolve(actionNotOK("no paper was stamped"))),
		},
	});
}
const STEPPERS = [Haibun, AuthorityStepper, VariablesStepper, WayfareStepper, PapersStepper];
beforeAll(() => warmSteppers(STEPPERS));

const stamps = (id: string, type = PAPER) => `stamp "${type}" "${id}"`;
const passes = async (line: string, before = "") => expect((await passWithDefaults(`${before}\nas an agent, ${line}`, STEPPERS)).ok, line).toBe(true);
/** Expects that the agent's `line` is refused for the action `lacks` of the step `step`. */
const refuses = async (line: string, step: string, lacks: string, before = "") => {
	const failed = await failWithDefaults(`${before}\nas an agent, ${line}`, STEPPERS);
	expect(JSON.stringify(failed.featureResults), line).toContain(JSON.stringify(lacksActionCallRefused(stepMethodName(PapersStepper.name, step), lacks).error).slice(1, -1));
};

describe("the grants an agent holds beside each other", () => {
	it("run each step under the one that allows it, and that step holds nothing of the others", async () => {
		held = { holder: AGENT, grants: [grant("stamping", [STAMP]), grant("counting", [COUNT])] };
		await passes("count the papers");
		await passes(stamps(LOOSE));
		expect(ran).toEqual([
			{ step: "count", under: "counting", holds: [COUNT], reads: undefined },
			{ step: "stamp", under: "stamping", holds: [STAMP], reads: undefined },
		]);
		await refuses(`shred "${PAPER}" "${LOOSE}"`, "shred", SHRED);
	});

	it("allow one step of an action and not another of the same action, where a grant names the step", async () => {
		held = { holder: AGENT, grants: [grant("one-step", [COUNT], { steps: [stepMethodName(PapersStepper.name, "count")] })] };
		await passes("count the papers");
		await refuses("recount the papers", "recount", COUNT);
	});

	it("allow nothing under a grant that was revoked or that expired", async () => {
		held = { holder: AGENT, grants: [grant("counting", [COUNT])] };
		revoked.add("counting");
		await refuses("count the papers", "count", COUNT);
		held = { holder: AGENT, grants: [grant("earlier", [COUNT], { expires: "2020-01-01T00:00:00.000Z" })] };
		await refuses("count the papers", "count", COUNT);
		expect(ran).toEqual([]);
	});

	it("allow nothing that the turn which called the agent isn't allowed", async () => {
		held = { holder: AGENT, grants: [grant("counting", [COUNT]), grant("stamping", [STAMP])], within: { holder: AGENT, grants: [grant("above", [STAMP])] } };
		await passes(stamps(LOOSE));
		await refuses("count the papers", "count", COUNT);
	});

	it("each hold fewer actions in a statement that holds fewer", async () => {
		held = { holder: AGENT, grants: [grant("both", [COUNT, STAMP]), reads()] };
		await passes(`holding only "${COUNT}", count the papers`);
		await refuses(`holding only "${COUNT}", ${stamps(LOOSE)}`, "stamp", STAMP);
	});
});

describe("a grant over a record", () => {
	const ofFolder = () => grant("folder", [STAMP, readAction(Access.confidential)], { record: IN_FOLDER });

	it("allows a step on that record and on a record in its collection, and on no other", async () => {
		held = { holder: AGENT, grants: [ofFolder()] };
		await passes(stamps(IN_FOLDER.id, FOLDER));
		await passes(stamps(FILED));
		expect(ran.map(({ under }) => under)).toEqual(["folder", "folder"]);
		await refuses(stamps(LOOSE), "stamp", STAMP);
		await refuses(stamps("no-such-paper"), "stamp", STAMP);
	});

	it("leaves its records out of what a step under another grant reads, once it is revoked", async () => {
		held = { holder: AGENT, grants: [ofFolder(), grant("counting", [COUNT, readAction(Access.unrestricted)])] };
		scoped = [IN_FOLDER];
		await passes("count the papers");
		revoked.add("folder");
		await passes("count the papers");
		expect(ran.map(({ named }) => named)).toEqual([[IN_FOLDER], []]);
	});

	it("allows no step that names its record by a variable, since the variable can hold another record when the step reads it", async () => {
		held = { holder: AGENT, grants: [ofFolder()] };
		await refuses(`stamp "${PAPER}" paper`, "stamp", STAMP, `given paper as "${FILED}"`);
	});

	it("allows no step that names no record", async () => {
		held = { holder: AGENT, grants: [grant("folder", [COUNT], { record: IN_FOLDER })] };
		await refuses("count the papers", "count", COUNT);
	});
});

describe("a waypoint that an agent asks for", () => {
	const ensures = () => grant("ensuring", ["WayfareStepper:ensure", "WayfareStepper:applyWaypoint", readAction(Access.unrestricted)]);
	it("runs each of its lines under its own grant, and stops at a line that no grant allows", async () => {
		const wayfare = [wayfareHeading("Ready the papers"), stamps(LOOSE), "waypoint Papers are ready with a paper was stamped"].join("\n");
		held = { holder: AGENT, grants: [ensures(), grant("counting", [COUNT, readAction(Access.confidential)]), grant("stamping", [STAMP])] };
		await passes("ensure Papers are ready", wayfare);
		expect(
			ran.map(({ step, under, reads }) => [step, under, reads]),
			"each reads under its own grant, and not under that of the step above it",
		).toEqual([
			["stamp", "stamping", undefined],
			["stamped", "counting", Access.confidential],
		]);
		ran = [];
		await passes(`reading at ${Access.unrestricted}, ensure Papers are ready`, wayfare);
		expect(ran.at(-1)?.reads, "a statement around the lines bounds each of them").toBe(Access.unrestricted);
		ran = [];
		held = { holder: AGENT, grants: [ensures(), grant("counting", [COUNT])] };
		await refuses("ensure Papers are ready", "stamp", STAMP, wayfare);
	});
});
