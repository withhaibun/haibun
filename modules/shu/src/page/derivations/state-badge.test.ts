/**
 * Each badge's state and the derivation pressing it opens, and the records a discussion of a badge is about.
 */
import { describe, expect, it } from "vitest";
import { BADGE_STATE, stepDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { individualRemedy, partRemedy } from "@haibun/core/lib/domains/references.js";
import { INFLUENCE_LABEL, noteAnnotation, SEQ_PATH_LABEL, SPECIFIC_RESOURCE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { CRED_CREDENTIAL_STATUS, NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { INVALIDATION_LABEL, InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { CORRECTED_FIELD, DERIVATION_UNREAD, MODEL_DERIVED_FIELD, STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { EARL_LABEL, EARL_MODE, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import type { THeldCorrection } from "@haibun/core/lib/records/domains/correction.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { DiscussionSchema } from "../../domains/schemas.js";
import {
	assumedBadge,
	claimBadge,
	correctionBadge,
	correctionOfRow,
	discussionOf,
	modelDerivedBadge,
	modelInfluencesOfRow,
	noteStaleBadge,
	revokedBadge,
	stalenessBadge,
} from "./state-badge.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

const PERSON = { persistedAs: "Person", id: "p1" };
const STEP = "1790000000000-1.0.3";
const QUOTE = { exact: "Ada", prefix: "From: ", suffix: " <ada@" };
const STATUS_LIST = { "@type": "StatusList", id: "list-1" };
const AT = "2026-12-05T00:00:00.000Z";
/** The invalidation that states the Person p1 stale. */
const INVALIDATION = InvalidationSchema.parse({
	id: "inv-1",
	actionStatus: ACTION_STATUS.completed,
	attempts: 1,
	scheduledTime: AT,
	invalidatedType: "Person",
	invalidatedId: "p1",
	atTime: AT,
	depth: 1,
	generatedAtTime: AT,
	accessLevel: Access.confidential,
});

/** The correction a person holds over the Person p1's claim. */
const CORRECTION: THeldCorrection = {
	assertion: "a-1",
	assertedBy: "did:key:reader",
	mode: EARL_MODE.manual,
	outcome: EARL_OUTCOME.failed,
	info: "it names another person",
	generatedAtTime: AT,
	accessLevel: Access.confidential,
};
/** The assertion a correction's badge rests on. */
const RESTS_ON = { assertion: "a-1", outcome: EARL_OUTCOME.failed, accessLevel: Access.confidential };

describe("a badge's derivation", () => {
	it("opens the correction a person holds over a record's claim as refuted, with the assertion it rests on, and shows none where none holds or the read didn't read one", () => {
		const corrected = correctionBadge({ correction: CORRECTION });
		expect(corrected?.badge).toEqual({ state: BADGE_STATE.refuted, derivation: individualRemedy({ persistedAs: EARL_LABEL.assertion, id: "a-1" }) });
		expect(corrected?.sentence).toBe(`did:key:reader corrected its claim at ${AT}: it names another person`);
		expect(corrected?.assertion).toEqual(RESTS_ON);
		const { info: _reason, ...unreasoned } = CORRECTION;
		expect(correctionBadge({ correction: unreasoned })?.sentence).toBe(`did:key:reader corrected its claim at ${AT}`);
		expect(correctionBadge({ correction: null })).toBeUndefined();
		expect(correctionBadge({ unread: STALENESS_UNREAD.heldCopy }), "a held copy's read shows no badge").toBeUndefined();
	});

	it("reads a row's held correction from its projection key, and none from a row whose read doesn't state it", () => {
		expect(correctionOfRow({ id: "p1", [CORRECTED_FIELD]: { correction: CORRECTION } })).toEqual({ correction: CORRECTION });
		expect(correctionOfRow({ id: "p1" })).toBeUndefined();
		expect(
			() => correctionOfRow({ id: "p1", [CORRECTED_FIELD]: { correction: { ...CORRECTION, outcome: EARL_OUTCOME.passed } } }),
			"a passed assertion isn't a correction",
		).toThrow();
	});

	it("names each model that took part in a record, opens the first one's influence, and shows none where no model did", () => {
		const influences = [
			{ id: "i-1", agent: "example:thinker" },
			{ id: "i-2", agent: "example:other" },
			{ id: "i-3", agent: "example:thinker" },
		];
		expect(modelDerivedBadge({ verdict: VERDICT.proved, influences }, PERSON)).toEqual({
			badge: { state: BADGE_STATE.modelDerived, derivation: individualRemedy({ persistedAs: INFLUENCE_LABEL, id: "i-1" }) },
			sentence: "example:thinker and example:other took part in what it states",
		});
		expect(modelDerivedBadge({ verdict: VERDICT.refuted }, PERSON)).toBeUndefined();
	});

	it("shows whether a model took part in a record as unknown, with its cause, where the read doesn't state it, and on the row of a list shows nothing for it", () => {
		const [unreadable, held] = [DERIVATION_UNREAD.unreadable, DERIVATION_UNREAD.heldCopy].map((unread) => modelDerivedBadge({ verdict: VERDICT.unknown, unread }, PERSON));
		for (const shown of [unreadable, held]) expect(shown?.badge).toEqual({ state: BADGE_STATE.unknown, derivation: individualRemedy(PERSON) });
		expect(unreadable?.sentence).not.toBe(held?.sentence);
		expect(modelInfluencesOfRow({ id: "p1", [MODEL_DERIVED_FIELD]: { verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.unreadable } })).toBeUndefined();
		expect(modelInfluencesOfRow({ id: "p1" })).toBeUndefined();
		expect(modelInfluencesOfRow({ id: "p1", [MODEL_DERIVED_FIELD]: { verdict: VERDICT.refuted } })).toEqual({ verdict: VERDICT.refuted });
	});

	it("opens the invalidation of a stale record, and the record itself where its read didn't read its staleness, and shows none where it is current", () => {
		const stale = stalenessBadge({ invalidation: INVALIDATION }, PERSON);
		expect(stale?.badge).toEqual({ state: BADGE_STATE.stale, derivation: individualRemedy({ persistedAs: INVALIDATION_LABEL, id: "inv-1" }) });
		const unread = stalenessBadge({ unread: STALENESS_UNREAD.heldCopy }, PERSON);
		expect(unread?.badge).toEqual({ state: BADGE_STATE.unknown, derivation: individualRemedy(PERSON) });
		expect(unread?.sentence, "the unknown badge states its cause").toContain("the copy it holds");
		expect(stalenessBadge({ invalidation: null }, PERSON)).toBeUndefined();
	});

	it("opens the step that made a claim, or the record that made it where that isn't a step", () => {
		expect(claimBadge({ verdict: VERDICT.refuted, madeBy: { label: SEQ_PATH_LABEL, id: STEP } })).toEqual({ state: VERDICT.refuted, derivation: stepDerivation(STEP) });
		expect(claimBadge({ verdict: VERDICT.proved, madeBy: { label: "Agent", id: "a1" } })).toEqual({
			state: VERDICT.proved,
			derivation: individualRemedy({ persistedAs: "Agent", id: "a1" }),
		});
	});

	it("opens the passage that quotes an assumed field", () => {
		expect(assumedBadge({ source: { label: "Body", id: "b1" }, quote: QUOTE })).toEqual({
			state: BADGE_STATE.assumed,
			derivation: partRemedy({ persistedAs: "Body", id: "b1" }, QUOTE),
		});
	});

	it("opens the anchor of a note on an earlier text", () => {
		const note = noteAnnotation("n1", { specificResourceId: "sr-n1", exact: "Ada", body: "a note", source: "b1", sourceDigest: "before" });
		expect(noteStaleBadge(note)).toEqual({ state: BADGE_STATE.stale, derivation: individualRemedy({ persistedAs: SPECIFIC_RESOURCE_LABEL, id: "sr-n1" }) });
	});

	it("opens the one status list that publishes a revoked credential's status, by its CURIE or its expansion, and the record where it names none or several", () => {
		const iriOf = (field: string) => ({ credentialStatus: CRED_CREDENTIAL_STATUS, expanded: CRED_CREDENTIAL_STATUS.replace("cred:", NAMESPACE.cred) })[field];
		const listed = individualRemedy({ persistedAs: "StatusList", id: "list-1" });
		expect(revokedBadge(PERSON, [{ type: "credentialStatus", target: STATUS_LIST }], iriOf)).toEqual({ state: BADGE_STATE.revoked, derivation: listed });
		expect(revokedBadge(PERSON, [{ type: "expanded", target: STATUS_LIST }], iriOf).derivation).toEqual(listed);
		expect(revokedBadge(PERSON, [], iriOf)).toEqual({ state: BADGE_STATE.revoked, derivation: individualRemedy(PERSON) });
		const byPurpose = [
			{ type: "credentialStatus", target: STATUS_LIST },
			{ type: "credentialStatus", target: { ...STATUS_LIST, id: "list-2" } },
		];
		expect(revokedBadge(PERSON, byPurpose, iriOf).derivation, "lists by purpose, which the record's view names").toEqual(individualRemedy(PERSON));
	});
});

describe("a discussion of a badge", () => {
	it("is about the badge's record and the record its derivation names, once each, and replies to the turn that holds the badge", () => {
		const derivation = individualRemedy({ persistedAs: INVALIDATION_LABEL, id: "inv-1" });
		expect(discussionOf(PERSON, derivation, "turn-2")).toEqual({ patterns: [anIndividual("Person", "p1"), anIndividual(INVALIDATION_LABEL, "inv-1")], inReplyTo: "turn-2" });
		expect(discussionOf(PERSON, individualRemedy(PERSON), undefined), "a badge outside a turn starts no branch").toEqual({ patterns: [anIndividual("Person", "p1")] });
		expect(discussionOf(null, stepDerivation(STEP), undefined).patterns).toEqual([anIndividual(SEQ_PATH_LABEL, STEP)]);
	});

	it("states the assertion the badge's state rests on, where it rests on one", () => {
		const derivation = individualRemedy({ persistedAs: EARL_LABEL.assertion, id: "a-1" });
		expect(discussionOf(PERSON, derivation, undefined, RESTS_ON)).toEqual({
			patterns: [anIndividual("Person", "p1"), anIndividual(EARL_LABEL.assertion, "a-1")],
			assertion: RESTS_ON,
		});
		expect(DiscussionSchema.parse(discussionOf(PERSON, derivation, "turn-2", RESTS_ON)).assertion).toEqual(RESTS_ON);
	});
});
