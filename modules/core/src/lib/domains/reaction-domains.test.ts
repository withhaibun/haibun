import { describe, expect, it } from "vitest";
import { Access, LIKE_LABEL, NOTE_LABEL, noteDomainDefinition, PRINCIPAL_LABEL } from "./resources.js";
import { bodyDomainDefinition } from "./resource-domains.js";
import { likeDomainDefinition, REACTION_EDGE } from "./reaction-domains.js";
import { referenceTo } from "../records/domains/unit.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../test/declared-types.js";
import { callerAt, runInCall } from "./capability-context.js";
import { EVERY_ACTION } from "./actions.js";

const AT = "2026-12-04T00:00:00.000Z";
const READER = "did:example:reader";
const OTHER = "did:example:other";
/** Runs `write` for `principal`, a caller that proved its key. */
const as = <T>(principal: string, write: () => Promise<T>) => runInCall(callerAt({ held: [EVERY_ACTION], principal }), write);

describe("a Like on a record", () => {
	it("is its writer's, which another caller doesn't take over, and only its writer removes it", async () => {
		const store = storeOfDomains([noteDomainDefinition, bodyDomainDefinition, likeDomainDefinition], OPEN_TEST_LEVELS);
		const note = await inTestStep("0.1", () => store.create({ "@type": NOTE_LABEL, author: READER, accessLevel: Access.opened, body: "the liked note" }));
		const like = { "@type": LIKE_LABEL, id: "like-1", generatedAtTime: AT, accessLevel: Access.opened, [REACTION_EDGE.object]: referenceTo(NOTE_LABEL, note) };
		await as(READER, () => store.create(like));
		const [actor] = await store.query({ subject: like.id, predicate: REACTION_EDGE.actor, namedGraph: LIKE_LABEL });
		expect(actor?.object, "a Like that leaves its actor out is its writer's").toBe(READER);
		await expect(
			as(OTHER, () => store.merge(like)),
			"another caller's merge would make the Like theirs",
		).rejects.toThrow("only whoever made it does");
		await expect(as(OTHER, () => store.remove({ label: LIKE_LABEL, id: like.id }))).rejects.toThrow("Recall it by stating its invalidatedAtTime");
		const actorEdge = { rel: REACTION_EDGE.actor, to: { label: PRINCIPAL_LABEL, id: READER } };
		await expect(
			as(OTHER, () => store.remove({ label: LIKE_LABEL, id: like.id, edge: actorEdge })),
			"removing its actor would leave it unattributed",
		).rejects.toThrow("Recall it by stating its invalidatedAtTime");
		await as(READER, () => store.remove({ label: LIKE_LABEL, id: like.id }));
		expect(await store.query({ subject: like.id, namedGraph: LIKE_LABEL })).toEqual([]);
	});
});
