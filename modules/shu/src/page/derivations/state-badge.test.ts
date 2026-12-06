/**
 * Each badge's state and the derivation pressing it opens, and the records a discussion of a badge is about.
 */
import { describe, expect, it } from "vitest";
import { BADGE_STATE, stepDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { individualRemedy, partRemedy } from "@haibun/core/lib/domains/typed-links.js";
import { noteAnnotation, SEQ_PATH_LABEL, SPECIFIC_RESOURCE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { CRED_CREDENTIAL_STATUS, NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { INVALIDATION_LABEL, InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { QUEUED_STATUS } from "@haibun/core/lib/records/domains/queue.js";
import { STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { assumedBadge, claimBadge, discussionOf, noteStaleBadge, revokedBadge, stalenessBadge } from "./state-badge.js";

const PERSON = { persistedAs: "Person", id: "p1" };
const STEP = "1790000000000-1.0.3";
const QUOTE = { exact: "Ada", prefix: "From: ", suffix: " <ada@" };
const STATUS_LIST = { "@type": "StatusList", id: "list-1" };
const AT = "2026-12-05T00:00:00.000Z";
/** The invalidation that states the Person p1 stale. */
const INVALIDATION = InvalidationSchema.parse({
	id: "inv-1",
	actionStatus: QUEUED_STATUS.completed,
	attempts: 1,
	scheduledTime: AT,
	invalidatedType: "Person",
	invalidatedId: "p1",
	atTime: AT,
	depth: 1,
	generatedAtTime: AT,
	accessLevel: "private",
});

describe("a badge's derivation", () => {
	it("opens the invalidation of a stale record, and the record itself where its read didn't read its staleness, and shows none where it is current", () => {
		const stale = stalenessBadge({ invalidation: INVALIDATION }, PERSON);
		expect(stale?.badge).toEqual({ state: BADGE_STATE.stale, derivation: individualRemedy({ persistedAs: INVALIDATION_LABEL, id: "inv-1" }) });
		const unread = stalenessBadge({ unread: STALENESS_UNREAD.heldCopy }, PERSON);
		expect(unread?.badge).toEqual({ state: BADGE_STATE.unknown, derivation: individualRemedy(PERSON) });
		expect(unread?.sentence, "the unknown badge states its cause").toContain("the copy it holds");
		expect(stalenessBadge({ invalidation: null }, PERSON)).toBeUndefined();
	});

	it("opens the step that made a claim, or the record that made it where that isn't a step", () => {
		expect(claimBadge({ verdict: VERDICT.refuted, madeBy: { label: SEQ_PATH_LABEL, id: STEP, title: "extract the people" } })).toEqual({
			state: VERDICT.refuted,
			derivation: stepDerivation(STEP),
		});
		expect(claimBadge({ verdict: VERDICT.proved, madeBy: { label: "Agent", id: "a1", title: "an agent" } })).toEqual({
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
});
