/**
 * The steps a viewport shows a record: the steps its type takes, as links that name the record, its kaname steps first, then
 * its acts, then its reads, each with its verb phrase, description and the action it requires.
 */
import { describe, expect, it } from "vitest";
import { RECORD_REL } from "@haibun/core/lib/domains/call-links.js";
import { listHeld, stepsShown, stepNames } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import {
	filledCall,
	oneOpenInput,
	openInputsOf,
	pressFillsRefusal,
	pressedParams,
	readerFillsOneRefusal,
	recordSteps,
	operationLabel,
	selectionUnexpectedRefusal,
	selectionUnstatedRefusal,
	startsAtLevel,
	stepVerb,
	waypointCallUnstatedRefusal,
} from "./record-steps.js";
import { domainOptions, methodOf, mayCallNamed, stepNamed } from "./steps.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { Access, DOMAIN_PERSISTED_TYPE } from "@haibun/core/lib/domains/resources.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { DOMAIN_RECORD_ID } from "@haibun/core/lib/domains/domains.js";

const SHOW_PERMIT = stepMethodName("Permits", "showPermit");
const READ_RECORD = stepMethodName("Own", "readRecord");

const PERMIT = "Permit";
const catalog = { ...catalogOf({ types: [PERMIT] }), references: { "permit-ref": { refDomain: "permit-ref", targetDomain: "permit", targetPersistedAs: PERMIT } } };
const listed = stepsShown(
	[
		{
			...stepNames("Permits", "showPermit"),
			pattern: "show permit {permit}",
			description: "Shows a permit.",
			contract: { read: true },
			readsRecordsAt: Access.unrestricted,
			paramDomains: { permit: "permit-ref" },
		},
		{
			...stepNames("Permits", "suspendPermit"),
			pattern: "suspend permit {permit}",
			phrase: "suspend the permit",
			description: "Suspends a permit.",
			paramDomains: { permit: "permit-ref" },
		},
		{ ...stepNames("Permits", "revokePermit"), pattern: "revoke permit {permit}", description: "Revokes a permit.", kaname: true, paramDomains: { permit: "permit-ref" } },
		{
			...stepNames("Permits", "renewPermit"),
			pattern: "renew permit {permit} until {date}",
			description: "Renews a permit until a date.",
			paramDomains: { permit: "permit-ref", date: "date" },
		},
		{
			...stepNames("Notes", "noteOn"),
			pattern: "note on {label} {id} with {text}",
			description: "Notes any record.",
			kaname: true,
			paramDomains: { label: "persisted-type", id: "record-id", text: "text" },
		},
		{ ...stepNames("Notes", "listNotes"), pattern: "list notes", description: "Lists the notes." },
		{
			method: WAYPOINT_ENSURE_METHOD,
			stepperName: "WayfareStepper",
			stepName: "ensure",
			pattern: "ensure {outcome}",
			description: "Ensures a waypoint.",
			paramDomains: { outcome: "statement" },
		},
	],
	{ "permit-ref": { description: "A reference to a permit.", persistedAs: PERMIT } },
	catalog,
);
const list = listHeld(listed);

describe("the steps a viewport shows a record", () => {
	it("are its type's steps, its own kaname steps first, then its links, then acts and reads, where a step that takes any record isn't its kaname step, each naming the record and stating what it does and requires, and a step whose stepper declares its phrase labelled by the phrase", () => {
		const steps = recordSteps(list, PERMIT, "permit-1", { audit: { method: SHOW_PERMIT, params: { permit: { id: "permit-1" } }, summary: "Audit permit" } });
		expect(steps.map((s) => [s.method, s.verb, s.asks, s.kaname === true, s.unboundCount, s.rel])).toEqual([
			[stepMethodName("Permits", "revokePermit"), "revoke", "act", true, 0, undefined],
			[SHOW_PERMIT, "show", "read", false, 0, "audit"],
			[stepMethodName("Permits", "suspendPermit"), "suspend the permit", "act", false, 0, undefined],
			[stepMethodName("Notes", "noteOn"), "note on this Permit with …", "act", false, 1, undefined],
			[stepMethodName("Permits", "renewPermit"), "renew until …", "act", false, 1, undefined],
		]);
		expect(steps[0]).toMatchObject({ params: { permit: { id: "permit-1" } }, summary: "Revokes a permit.", capability: "Permits:revokePermit" });
	});
});

describe("startsAtLevel", () => {
	const [EDIT, PROPOSE, CREATE] = [stepMethodName("Permits", "editPermit"), stepMethodName("Permits", "proposeEdit"), stepMethodName("Permits", "createPermit")];
	const typed = {
		paramDomains: { label: DOMAIN_PERSISTED_TYPE, id: DOMAIN_RECORD_ID, data: "json" },
		recordData: { data: "label" },
		pattern: "write {label} {data}",
		description: "Writes a permit.",
	};
	const steps = listHeld(
		stepsShown(
			[
				{ ...stepNames("Permits", "editPermit"), ...typed, recordIds: { id: "label" } },
				{ ...stepNames("Permits", "createPermit"), ...typed },
				{
					...stepNames("Permits", "proposeEdit"),
					pattern: "propose {step} {args}",
					description: "Proposes a call.",
					paramDomains: { step: "step-method", args: "json" },
					stepArgs: { args: "step" },
				},
			],
			{},
			catalog,
		),
	);
	const params = { label: PERMIT, id: "permit-1" };
	const starts = (method: string, given: Record<string, unknown>, level: unknown = Access.confidential, fields?: string[]) =>
		startsAtLevel(steps, { method, params: given, fields }, level);

	it("starts the form of an edit of a record, or of its proposal, at the record's level, and no other form", () => {
		const data = { accessLevel: Access.confidential };
		expect(starts(EDIT, params)).toEqual({ data: JSON.stringify(data) });
		expect(starts(PROPOSE, { step: EDIT, args: params })).toEqual({ args: JSON.stringify({ data }) });
		expect([starts(CREATE, { label: PERMIT }), starts(PROPOSE, { step: CREATE, args: {} })], "a record that doesn't exist has no level").toEqual([{}, {}]);
		expect([starts(EDIT, params, null), starts(EDIT, params, Access.confidential, ["name"])], "no level stated, or none that the call can state").toEqual([{}, {}]);
	});
});

/** A waypoint's call, as a link states it under the ensure step's outcome. */
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });
/** The outcome of the waypoint that recalls a record's claim for a reason. */
const RECALL = "claim {label} {id} is recalled because {reason}";
/** The links of a Permit to library waypoints: a like the record fills, a tag whose concept a reader fills, and the recall of the record's
 *  claim, whose reason a reader fills. */
const WAYPOINT_LINKS = {
	like: { method: WAYPOINT_ENSURE_METHOD, params: outcome("like {label} {id}", { label: PERMIT, id: "permit-1" }), waypointFills: {}, invoke: "direct" as const },
	tag: { method: WAYPOINT_ENSURE_METHOD, params: outcome("tag {label} {id} as {concept}", { label: PERMIT, id: "permit-1" }), waypointFills: { input: "concept" } },
	recall: { method: WAYPOINT_ENSURE_METHOD, params: outcome(RECALL, { label: PERMIT, id: "permit-1" }), waypointFills: { input: "reason" } },
	tagPassage: {
		method: WAYPOINT_ENSURE_METHOD,
		params: outcome("tag passage {exact} of {label} {id} as {concept}", { label: PERMIT, id: "permit-1" }),
		waypointFills: { input: "concept", selection: "exact" },
	},
};
const ENSURE = { paramDomains: { outcome: "statement" } };

describe("the step that reads a record", () => {
	it("isn't offered on the record, whichever stepper declares it, since the view the steps show in read the record through it", () => {
		const read = {
			method: stepMethodName("Reads", RECORD_READ),
			stepperName: "Reads",
			stepName: RECORD_READ,
			pattern: "get {label} {id}",
			description: "Reads a record.",
			paramDomains: { label: DOMAIN_PERSISTED_TYPE, id: DOMAIN_RECORD_ID },
		};
		const { steps } = stepsShown([read], {}, catalog);
		expect(recordSteps({ ...list, steps }, PERMIT, "permit-1")).toEqual([]);
	});
});

describe("a record's links to waypoints", () => {
	it("doesn't offer the calls the page follows to show or copy the record", () => {
		const read = { method: SHOW_PERMIT, params: { permit: { id: "permit-1" } } };
		const links = Object.fromEntries([RECORD_REL.self, RECORD_REL.collection, RECORD_REL.describes, RECORD_REL.alternate].map((rel) => [rel, read]));
		expect(recordSteps(list, PERMIT, "permit-1", links)).toEqual(recordSteps(list, PERMIT, "permit-1"));
	});

	it("each follow ensure, named by the waypoint's verb, with the waypoint's open placeholder as its one input, apart from a passage's, which a reader selects in the text", () => {
		const steps = recordSteps(list, PERMIT, "permit-1", WAYPOINT_LINKS).filter(({ rel }) => rel !== undefined);
		expect(steps.map((s) => [s.rel, s.method, s.verb, s.unboundCount, s.invoke])).toEqual([
			["like", WAYPOINT_ENSURE_METHOD, "like", 0, "direct"],
			["recall", WAYPOINT_ENSURE_METHOD, "claim is recalled because …", 1, "form"],
			["tag", WAYPOINT_ENSURE_METHOD, "tag as …", 1, "form"],
		]);
	});

	it("fill the waypoint's open placeholder, and a step's open input, through one fill", () => {
		expect(openInputsOf(ENSURE, WAYPOINT_LINKS.recall)).toEqual(["reason"]);
		expect(oneOpenInput(ENSURE, WAYPOINT_LINKS.tag, "a tag")).toBe("concept");
		expect(filledCall(ENSURE, WAYPOINT_LINKS.tag, "urgent", "a tag")).toEqual(outcome("tag {label} {id} as {concept}", { label: PERMIT, id: "permit-1", concept: "urgent" }));
		expect(filledCall(ENSURE, WAYPOINT_LINKS.recall, "it names another permit", "a recall")).toEqual(
			outcome(RECALL, { label: PERMIT, id: "permit-1", reason: "it names another permit" }),
		);
		expect(pressedParams(WAYPOINT_LINKS.like, {}, "a like")).toEqual(WAYPOINT_LINKS.like.params);
		expect(filledCall(ENSURE, WAYPOINT_LINKS.tagPassage, "urgent", "a passage's tag", "the passage")).toEqual(
			outcome("tag passage {exact} of {label} {id} as {concept}", { label: PERMIT, id: "permit-1", concept: "urgent", exact: "the passage" }),
		);
		const renew = { paramDomains: { permit: "permit-ref", date: "date" } };
		expect(filledCall(renew, { params: { permit: { id: "permit-1" } } }, "2027-01-01", "a renewal")).toEqual({ permit: { id: "permit-1" }, date: "2027-01-01" });
	});

	it("refuse a press whose value doesn't fit the inputs its call leaves open, and a waypoint link that doesn't state its call", () => {
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.like, "like", "a like")).toThrow(pressFillsRefusal("a like", 0, 1));
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.tag, undefined, "a tag")).toThrow(pressFillsRefusal("a tag", 1, 0));
		expect(() => oneOpenInput(ENSURE, WAYPOINT_LINKS.like, "a like")).toThrow(readerFillsOneRefusal("a like", 0));
		expect(() => pressedParams({ params: {}, waypointFills: {} }, {}, "a like")).toThrow(waypointCallUnstatedRefusal("a like"));
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.tagPassage, "urgent", "a passage's tag")).toThrow(selectionUnstatedRefusal("a passage's tag"));
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.tag, "urgent", "a tag", "a passage")).toThrow(selectionUnexpectedRefusal("a tag"));
	});
});

describe("stepVerb", () => {
	it("derives verb phrases with zero remaining placeholders", () => {
		expect(stepVerb("revoke capability {capability}", "capability", "Capability")).toBe("revoke");
		expect(stepVerb("suspend permit {permit}", "permit", "Permit")).toBe("suspend");
		expect(stepVerb("show permit {permit}", "permit", "Permit")).toBe("show");
	});

	it("derives verb phrases with one remaining placeholder", () => {
		expect(stepVerb("delegate capability {parent: vertex-capability-ref} to {capability: capability}", "parent", "Capability")).toBe("delegate to …");
		expect(stepVerb("delegate {capability} to {controller}", "controller", "Capability")).toBe("delegate … to this Capability");
		expect(stepVerb("verify credential {credential: vertex-vc-ref} as {verifier: verifier-ref}", "credential", "VerifiableCredential")).toBe("verify as …");
	});

	it("derives verb phrases with several remaining placeholders", () => {
		expect(stepVerb("grant change request {noteId: note-ref} for action {action: text} with {reason: text}", "noteId", "Note")).toBe("grant change request for action … with …");
		expect(stepVerb("get annotations for {label} {id}", ["label", "id"], "Permit")).toBe("get annotations for this Permit");
		expect(stepVerb("get annotations for {label} {id}", ["label", "id"])).toBe("get annotations");
	});
});

describe("operationLabel", () => {
	it("states an operation and the record it binds, without the clauses whose inputs a reader fills", () => {
		expect(operationLabel("extract entities from this Email with access …")).toBe("extract entities from this Email");
		expect(operationLabel("note on this Permit with …")).toBe("note on this Permit");
		expect(operationLabel("reference edge to … … as …")).toBe("reference edge");
		expect(operationLabel("grant change request for action … with …")).toBe("grant change request");
		expect(operationLabel("create …")).toBe("create");
	});

	it("keeps a phrase that doesn't leave an input, and one that opens with an input", () => {
		expect(operationLabel("revoke")).toBe("revoke");
		expect(operationLabel("… and more")).toBe("… and more");
	});
});

describe("domainOptions", () => {
	it("orders declared types first, then groups and sorts by stepper name and type label", () => {
		const base = catalogOf({ types: ["Person", "Email", "Ticket", "Note", "Action", "Custom"] });
		const ticket = base.persisted.Ticket;
		if (ticket === undefined) throw new Error("expected Ticket in catalog fixture");
		const catalog = { ...base, persisted: { ...base.persisted, Ticket: { ...ticket, declared: true } } };
		const options = domainOptions(catalog, {
			Person: { stepperName: "GraphStepper" },
			Email: { stepperName: "ImapStepper" },
			Ticket: {},
			Note: { stepperName: "ResourcesStepper" },
			Action: { stepperName: "GraphStepper" },
			Custom: {},
		});
		expect(options.map((option) => [option.queryLabel, option.group])).toEqual([
			["Ticket", "Declared"],
			["Action", "GraphStepper"],
			["Person", "GraphStepper"],
			["Email", "ImapStepper"],
			["Note", "ResourcesStepper"],
			["Custom", stepMethodName("Built", "in")],
		]);
	});
});

describe("the step a name indexes where two steppers offer it", () => {
	const read = (stepperName: string, more: { fallback?: boolean }) => ({
		method: `${stepperName}-readRecord`,
		stepperName,
		stepName: "readRecord",
		pattern: "get {label} {id}",
		description: "Reads a record.",
		paramDomains: { label: "persisted-type", id: "record-id" },
		...more,
	});
	const core = read("Core", { fallback: true });
	const listOf = (steps: Parameters<typeof stepsShown>[0]) => listHeld(stepsShown(steps));

	it("names a declared step the page may not call, which the list states it may not", () => {
		const list = listHeld(stepsShown([read("Own", {})]), () => false);
		expect([stepNamed(list, READ_RECORD)?.method, mayCallNamed(list, READ_RECORD)]).toEqual([READ_RECORD, false]);
		expect(stepNamed(list, stepMethodName("Absent", "step")), "a method no list holds").toBeUndefined();
	});

	it("is the step that isn't a fallback, whichever the site lists first", () => {
		const own = read("Own", {});
		expect(methodOf(listOf([core, own]), "readRecord")).toBe(own.method);
		expect(methodOf(listOf([own, core]), "readRecord")).toBe(own.method);
	});
});
