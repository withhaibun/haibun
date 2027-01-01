/**
 * The hypothesis a badge's discussion offers, written: the assertion read at its level, its other outcome stated as the one member of
 * an assertion set, and the set written through the create call the assertion's read states; each part the read doesn't state is
 * refused with the remedy that opens the assertion.
 */
import { PAGE_AGAIN } from "../domains/refusal.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, expect, it, vi } from "vitest";
import { ASSUMING_MODE, EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { counted, RECORD_REL } from "@haibun/core/lib/domains/hypermedia.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { EDGE_DIRECTION } from "@haibun/core/lib/quad-types.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { CREATE_PARAM } from "../domains/claims.js";
import type { TBadgeAssertion } from "../../domains/schemas.js";
import { assumeOtherwise, type TAssumeScope } from "./assume-otherwise.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const AT = "2026-12-07T00:00:00.000Z";
const CORRECTION: TBadgeAssertion = { assertion: "a-1", outcome: EARL_OUTCOME.failed, accessLevel: Access.confidential };
const ASSERTION = { persistedAs: EARL_LABEL.assertion, id: "a-1" };
const SET = { persistedAs: EARL_LABEL.assertionSet, id: "set-1" };
const CREATE = { method: stepMethodName("StoreStepper", "createTyped"), params: { label: EARL_LABEL.assertion }, summary: "Create a new record of this type" };
const EDGES = [
	{ type: EARL_ASSERTION_EDGE.subject, direction: EDGE_DIRECTION.out, target: { id: "Tagging:t-1" } },
	{ type: EARL_ASSERTION_EDGE.test, direction: EDGE_DIRECTION.out, target: { id: "urn:haibun:claim:Tagging:abc" } },
];
/** The assertion as a site reads it, with the links `links` and the edges `edges`. */
const readOf = (links: Record<string, unknown>, edges = EDGES): TIndividualWithEdges => ({
	vertex: { id: "a-1", _links: links },
	edges,
	incomingCount: counted(0),
	stale: { invalidation: null },
	corrected: { correction: null },
	modelDerived: { verdict: VERDICT.refuted },
	taskStates: { tasks: [] },
});

/** A scope whose parts succeed, with each part's calls recorded. */
const scopeOf = (over: Partial<TAssumeScope> = {}) => ({
	read: vi.fn<TAssumeScope["read"]>(async () => ({ ok: true, value: readOf({ [RECORD_REL.create]: CREATE }) })),
	idOf: (record: Record<string, unknown>) => String(record.id),
	write: vi.fn<TAssumeScope["write"]>(async () => ({ ok: true, value: SET })),
	now: () => AT,
	...over,
});

describe("a hypothesis of an assertion's other outcome", () => {
	it("reads the assertion at its level, and writes the set of its one member through the create call the read states, with the set's type", async () => {
		const scope = scopeOf();
		expect(await assumeOtherwise(scope, CORRECTION)).toEqual({ ok: true, value: SET });
		expect(scope.read).toHaveBeenCalledWith(ASSERTION, Access.confidential);
		const member = { subject: "Tagging:t-1", test: "urn:haibun:claim:Tagging:abc", outcome: EARL_OUTCOME.passed, info: "passed assumed in place of the failed assertion a-1" };
		const data = { name: "passed in place of a-1", mode: ASSUMING_MODE.inPlaceOf, members: [member], accessLevel: Access.confidential, generatedAtTime: AT };
		expect(scope.write).toHaveBeenCalledWith({ ...CREATE, params: { [CREATE_PARAM.label]: EARL_LABEL.assertionSet, [CREATE_PARAM.data]: data } });
	});

	it("returns the refusal of the assertion's read and of the set's write", async () => {
		const unread = { error: "the caller doesn't read the assertion", remedy: PAGE_AGAIN };
		const reading = scopeOf({ read: vi.fn(async () => ({ ok: false as const, refusal: unread })) });
		expect(await assumeOtherwise(reading, CORRECTION)).toEqual({ ok: false, refusal: unread });
		expect(reading.write).not.toHaveBeenCalled();
		const unproven = { refused: { cause: REFUSAL_CAUSE.unproven }, remedy: { do: "prove-key" as const }, error: "the call doesn't prove a key" };
		expect(await assumeOtherwise(scopeOf({ write: vi.fn(async () => ({ ok: false as const, refusal: unproven })) }), CORRECTION)).toEqual({ ok: false, refusal: unproven });
	});

	it("refuses an assertion whose read doesn't state its test case, an outcome that has another, or the create call, with the remedy that opens the assertion", async () => {
		const remedy = individualRemedy(ASSERTION);
		const refusedFor = async (scope: ReturnType<typeof scopeOf>, assertion = CORRECTION) => {
			const outcome = await assumeOtherwise(scope, assertion);
			expect(scope.write).not.toHaveBeenCalled();
			return outcome.ok ? undefined : outcome.refusal;
		};
		const untested = scopeOf({ read: vi.fn(async () => ({ ok: true as const, value: readOf({ [RECORD_REL.create]: CREATE }, EDGES.slice(0, 1)) })) });
		expect(await refusedFor(untested)).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: EARL_ASSERTION_EDGE.test }, remedy });
		expect(await refusedFor(scopeOf(), { ...CORRECTION, outcome: EARL_OUTCOME.cantTell })).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "outcome" }, remedy });
		const unoffered = scopeOf({ read: vi.fn(async () => ({ ok: true as const, value: readOf({}) })) });
		expect(await refusedFor(unoffered)).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: RECORD_REL.create }, remedy });
		const untyped = scopeOf({ read: vi.fn(async () => ({ ok: true as const, value: readOf({ [RECORD_REL.create]: { method: CREATE.method, params: {} } }) })) });
		expect(await refusedFor(untyped), "a create call that doesn't take a type").toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: RECORD_REL.create }, remedy });
	});
});
