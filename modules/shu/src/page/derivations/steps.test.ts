/**
 * The steps a viewport shows a record: the steps its type takes, as links that name the record, its kaname steps first, then
 * its acts, then its reads, each with its verb phrase, description and the action it requires.
 */
import { describe, expect, it } from "vitest";
import { stepsShown } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { filledCall, oneOpenInput, openInputsOf, pressedParams, recordSteps, operationLabel, stepVerb } from "./record-steps.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { Access } from "@haibun/core/lib/domains/resources.js";

const PERMIT = "Permit";
const catalog = { ...catalogOf({ types: [PERMIT] }), references: { "permit-ref": { refDomain: "permit-ref", targetDomain: "permit", targetPersistedAs: PERMIT } } };
const listed = stepsShown(
	[
		{
			method: "Permits-showPermit",
			stepperName: "Permits",
			stepName: "showPermit",
			pattern: "show permit {permit}",
			description: "Shows a permit.",
			contract: { read: true },
			readsAt: Access.public,
			paramDomains: { permit: "permit-ref" },
		},
		{
			method: "Permits-suspendPermit",
			stepperName: "Permits",
			stepName: "suspendPermit",
			pattern: "suspend permit {permit}",
			description: "Suspends a permit.",
			paramDomains: { permit: "permit-ref" },
		},
		{
			method: "Permits-revokePermit",
			stepperName: "Permits",
			stepName: "revokePermit",
			pattern: "revoke permit {permit}",
			description: "Revokes a permit.",
			kaname: true,
			paramDomains: { permit: "permit-ref" },
		},
		{
			method: "Permits-renewPermit",
			stepperName: "Permits",
			stepName: "renewPermit",
			pattern: "renew permit {permit} until {date}",
			description: "Renews a permit until a date.",
			paramDomains: { permit: "permit-ref", date: "date" },
		},
		{
			method: "Notes-noteOn",
			stepperName: "Notes",
			stepName: "noteOn",
			pattern: "note on {label} {id} with {text}",
			description: "Notes any record.",
			kaname: true,
			paramDomains: { label: "persisted-type", id: "record-id", text: "text" },
		},
		{ method: "Notes-listNotes", stepperName: "Notes", stepName: "listNotes", pattern: "list notes", description: "Lists the notes." },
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
const list = { ...listed, declared: listed.steps };

describe("the steps a viewport shows a record", () => {
	it("are its type's steps, its own kaname steps first, then its links, then acts and reads, where a step that takes any record isn't its kaname step, each naming the record and stating what it does and requires", () => {
		const steps = recordSteps(list, PERMIT, "permit-1", { audit: { method: "Permits-showPermit", params: { permit: { id: "permit-1" } }, summary: "Audit permit" } });
		expect(steps.map((s) => [s.method, s.verb, s.asks, s.kaname === true, s.unboundCount, s.rel])).toEqual([
			["Permits-revokePermit", "revoke", "act", true, 0, undefined],
			["Permits-showPermit", "show", "read", false, 0, "audit"],
			["Permits-suspendPermit", "suspend", "act", false, 0, undefined],
			["Notes-noteOn", "note on this Permit with …", "act", false, 1, undefined],
			["Permits-renewPermit", "renew until …", "act", false, 1, undefined],
		]);
		expect(steps[0]).toMatchObject({ params: { permit: { id: "permit-1" } }, summary: "Revokes a permit.", capability: "Permits:revokePermit" });
	});
});

/** A waypoint's call, as a link states it under the ensure step's outcome. */
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });
/** The links of a Permit to library waypoints: a like the record fills, a tag whose concept a reader fills, and the recall of a tagging,
 *  whose tagging a reader fills and whose time the press states. */
const WAYPOINT_LINKS = {
	like: { method: WAYPOINT_ENSURE_METHOD, params: outcome("like {label} {id}", { label: PERMIT, id: "permit-1" }), waypointFills: {}, invoke: "direct" as const },
	tag: { method: WAYPOINT_ENSURE_METHOD, params: outcome("tag {label} {id} as {concept}", { label: PERMIT, id: "permit-1" }), waypointFills: { input: "concept" } },
	recallTag: { method: WAYPOINT_ENSURE_METHOD, params: outcome("recall tagging {id} at {at}", {}), waypointFills: { input: "id", pressedAt: "at" } },
	tagPassage: {
		method: WAYPOINT_ENSURE_METHOD,
		params: outcome("tag passage {exact} of {label} {id} as {concept}", { label: PERMIT, id: "permit-1" }),
		waypointFills: { input: "concept", selection: "exact" },
	},
};
const ENSURE = { paramDomains: { outcome: "statement" } };
const PRESSED = new Date("2026-12-04T10:00:00.000Z");

describe("a record's links to waypoints", () => {
	it("each follow ensure, named by the waypoint's verb, with the waypoint's open placeholder as its one input, apart from a passage's, which a reader selects in the text", () => {
		const steps = recordSteps(list, PERMIT, "permit-1", WAYPOINT_LINKS).filter(({ rel }) => rel !== undefined);
		expect(steps.map((s) => [s.rel, s.method, s.verb, s.unboundCount, s.invoke])).toEqual([
			["like", WAYPOINT_ENSURE_METHOD, "like", 0, "direct"],
			["recallTag", WAYPOINT_ENSURE_METHOD, "recall tagging …", 1, "form"],
			["tag", WAYPOINT_ENSURE_METHOD, "tag as …", 1, "form"],
		]);
	});

	it("fill the waypoint's open placeholder and the time of the press, and a step's open input, through one fill", () => {
		expect(openInputsOf(ENSURE, WAYPOINT_LINKS.recallTag)).toEqual(["id"]);
		expect(oneOpenInput(ENSURE, WAYPOINT_LINKS.tag, "a tag")).toBe("concept");
		expect(filledCall(ENSURE, WAYPOINT_LINKS.tag, "urgent", PRESSED, "a tag")).toEqual(
			outcome("tag {label} {id} as {concept}", { label: PERMIT, id: "permit-1", concept: "urgent" }),
		);
		expect(filledCall(ENSURE, WAYPOINT_LINKS.recallTag, "tagging-3", PRESSED, "a recall")).toEqual(
			outcome("recall tagging {id} at {at}", { id: "tagging-3", at: PRESSED.toISOString() }),
		);
		expect(pressedParams(WAYPOINT_LINKS.like, {}, PRESSED, "a like")).toEqual(WAYPOINT_LINKS.like.params);
		expect(filledCall(ENSURE, WAYPOINT_LINKS.tagPassage, "urgent", PRESSED, "a passage's tag", "the passage")).toEqual(
			outcome("tag passage {exact} of {label} {id} as {concept}", { label: PERMIT, id: "permit-1", concept: "urgent", exact: "the passage" }),
		);
		const renew = { paramDomains: { permit: "permit-ref", date: "date" } };
		expect(filledCall(renew, { params: { permit: { id: "permit-1" } } }, "2027-01-01", PRESSED, "a renewal")).toEqual({ permit: { id: "permit-1" }, date: "2027-01-01" });
	});

	it("refuse a press whose value doesn't fit the inputs its call leaves open, and a waypoint link that doesn't state its call", () => {
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.like, "like", PRESSED, "a like")).toThrow("a like leaves 0 inputs open where a press fills 1");
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.tag, undefined, PRESSED, "a tag")).toThrow("a tag leaves 1 inputs open where a press fills 0");
		expect(() => oneOpenInput(ENSURE, WAYPOINT_LINKS.like, "a like")).toThrow("leaves 0 inputs open where one is filled in place");
		expect(() => pressedParams({ params: {}, waypointFills: {} }, {}, PRESSED, "a like")).toThrow(`doesn't state the call under ${WAYPOINT_OUTCOME_PARAM}`);
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.tagPassage, "urgent", PRESSED, "a passage's tag")).toThrow("takes a selected passage, and the press doesn't state one");
		expect(() => filledCall(ENSURE, WAYPOINT_LINKS.tag, "urgent", PRESSED, "a tag", "a passage")).toThrow("doesn't take a selected passage, and the press states one");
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
