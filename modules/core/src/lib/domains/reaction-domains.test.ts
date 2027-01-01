import { describe, expect, it } from "vitest";
import { Access, LIKE_LABEL, NOTE_LABEL, noteDomainDefinition, PRINCIPAL_LABEL } from "./resources.js";
import { bodyDomainDefinition } from "./resource-domains.js";
import { likeDomainDefinition, REACTION_EDGE } from "./reaction-domains.js";
import { referenceTo } from "../records/domains/unit.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../test/declared-types.js";
import { callerAt, RUN_AUTHORITY, runAuthorizedWith, runInCall } from "./capability-context.js";
import { EVERY_ACTION } from "./actions.js";
import { ONLY_WHOEVER_MADE_IT, RECALL_REMEDY } from "../records/derivations/recall.js";

const AT = "2026-12-04T00:00:00.000Z";
const READER = "did:example:reader";
const OTHER = "did:example:other";
/** Runs `write` for `principal`, a caller that proved its key. */
const as = <T>(principal: string, write: () => Promise<T>) => runInCall(callerAt({ held: [EVERY_ACTION], principal }), write);

describe("a Like on a record", () => {
	const storeOfLikes = async () => {
		const store = storeOfDomains([noteDomainDefinition, bodyDomainDefinition, likeDomainDefinition], OPEN_TEST_LEVELS);
		const note = await inTestStep("0.1", () =>
			store.create({ "@type": NOTE_LABEL, author: READER, generatedAtTime: AT, accessLevel: Access.unrestricted, body: "the liked note" }),
		);
		return { store, like: { "@type": LIKE_LABEL, generatedAtTime: AT, accessLevel: Access.unrestricted, [REACTION_EDGE.object]: referenceTo(NOTE_LABEL, note) } };
	};

	it("is named by its record and its writer, so each actor likes a record once, and only its writer removes it or its actor", async () => {
		const { store, like } = await storeOfLikes();
		const liked = await as(READER, () => store.create(like));
		const [actor] = await store.query({ subject: liked, predicate: REACTION_EDGE.actor, namedGraph: LIKE_LABEL });
		expect(actor?.object, "a Like that leaves its actor out is its writer's").toBe(READER);
		expect(await as(READER, () => store.merge(like)), "liking the record again names the same Like").toBe(liked);
		expect(await as(OTHER, () => store.create(like)), "another actor's Like of the record is another Like").not.toBe(liked);
		await expect(as(OTHER, () => store.remove({ label: LIKE_LABEL, id: liked }))).rejects.toThrow(RECALL_REMEDY);
		const actorEdge = { rel: REACTION_EDGE.actor, to: { label: PRINCIPAL_LABEL, id: READER } };
		await expect(
			as(OTHER, () => store.remove({ label: LIKE_LABEL, id: liked, edge: actorEdge })),
			"removing its actor would leave it unattributed",
		).rejects.toThrow(RECALL_REMEDY);
		await as(READER, () => store.remove({ label: LIKE_LABEL, id: liked }));
		expect(await store.query({ subject: liked, namedGraph: LIKE_LABEL })).toEqual([]);
	});

	it("keeps the id of the activity another server sent, which another caller doesn't take over", async () => {
		const { store, like } = await storeOfLikes();
		const activity = "https://remote.example/likes/1";
		const received = { ...like, sameAs: activity, [REACTION_EDGE.actor]: referenceTo(PRINCIPAL_LABEL, READER) };
		expect(await runAuthorizedWith(RUN_AUTHORITY, () => store.merge(received)), "the inbox writes the Like its sender sent").toBe(activity);
		const { [REACTION_EDGE.actor]: _actor, ...unattributed } = received;
		await expect(
			as(OTHER, () => store.merge(unattributed)),
			"another caller's merge would make the Like theirs",
		).rejects.toThrow(ONLY_WHOEVER_MADE_IT);
	});
});
