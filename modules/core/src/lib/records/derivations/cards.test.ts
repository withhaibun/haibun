import { MAKER } from "../../domains/domain-topology.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import * as z from "zod";
import { describe, expect, it } from "vitest";
import { Access, AccessQuery, ACTOR_BY_CALLER, LinkRelations, PersistedVertexSchema, type THypermediaTopology } from "../../domains/resources.js";
import { runInCall } from "../../domains/capability-context.js";
import { declareDomain } from "../../domains/declared-at.js";
import { CARD_KEY, CardProjectionSchema, MAX_CARD_PARENTS, MAX_TALLY_BUCKETS, READ_PRESENTATION } from "../../steps/domains/card-projection.js";
import { GraphQuerySchema, pageBound } from "../../steps/domains/quad-types.js";
import { callOfTest } from "../../test/lib.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { referenceTo } from "../domains/unit.js";
import { excerptOf, tallyOf, threadParentsOf } from "./cards.js";

/** The group of a tally that holds `bucket`, with the count of every group and how many groups hold a value. */
const row = (bucket: string | null, n: number, total: number, groups: number, own: string | null) => ({ bucket, n, own, total, groups });

describe("the parts of a record's card", () => {
	it("states whether a body runs past its excerpt", () => {
		expect(excerptOf({ text: "abc", total: 10, media: "text/markdown" })).toEqual({ text: "abc", mediaType: "text/markdown", truncated: true, totalChars: 10 });
		expect(excerptOf({ text: "abc", total: 3, media: "text/plain" }).truncated).toBe(false);
		expect(excerptOf({ text: "🎉🎉", total: 3, media: "text/plain" }).truncated, "a text whose emoji the store counts once each").toBe(true);
	});

	it("names the first records a record threads under, in the order of their edges and ids, and states that it threads under more", () => {
		const edges = Array.from({ length: MAX_CARD_PARENTS + 2 }, (_, n) => {
			const id = `n${String(n).padStart(2, "0")}`;
			return { field: n % 2 === 0 ? "narrate" : "measure", rel: "r", label: "Note", id, title: `Note ${id}` };
		});
		const { threadParents, threadParentsTruncated } = threadParentsOf(edges);
		expect(threadParents.length).toBe(MAX_CARD_PARENTS);
		expect(threadParents[0]).toEqual({ id: "n01", persistedAs: "Note", rel: "r", edgeLabel: "measure", displayLabel: "Note n01" });
		expect(threadParentsTruncated).toBe(true);
		expect(threadParentsOf(edges.slice(0, 1)).threadParentsTruncated, "a record under one").toBe(false);
	});

	it("counts a tally's records, its groups, and the caller's own record", () => {
		expect(tallyOf([], true), "a record that the tally's records don't reach").toEqual({ total: 0 });
		expect(tallyOf([row(null, 4, 4, 0, "l2")], false)).toEqual({ total: 4, mineId: "l2" });
		expect(tallyOf([row("👍", 2, 3, 2, "l1"), row("🎉", 1, 3, 2, null)], true)).toEqual({
			total: 3,
			mineId: "l1",
			saturated: false,
			buckets: [
				{ key: "👍", count: 2, mineId: "l1" },
				{ key: "🎉", count: 1 },
			],
		});
		const many = Array.from({ length: MAX_TALLY_BUCKETS + 1 }, (_, n) => row(`e${n}`, 1, MAX_TALLY_BUCKETS + 5, MAX_TALLY_BUCKETS + 5, null));
		const saturated = tallyOf(many, true);
		expect(saturated.buckets?.length).toBe(MAX_TALLY_BUCKETS);
		expect(saturated.saturated).toBe(true);
	});
});

describe("the card of a record core's store holds", () => {
	const [NOTE, LIKE, PERSON, GRANT, MARK] = ["Note", "Like", "Person", "Grant", "Mark"];
	const [ME, THEM] = ["did:example:me", "did:example:them"];
	const { IS_RELATED_TO, TARGET, AS_ACTOR, CONTEXT, NAME, IDENTIFIER, GENERATED_AT_TIME } = LinkRelations;
	const LIKES = { id: "likes", fromLabel: LIKE, edgeRel: TARGET.rel, label: "Likes", groupBy: "actor", actorEdgeRel: AS_ACTOR.rel, actorBy: ACTOR_BY_CALLER };
	const typeOf = (persistedAs: string, topology: Pick<THypermediaTopology, "edges" | "displayLabel" | "incomingTallies">, named = false) =>
		declareDomain({
			selectors: [persistedAs.toLowerCase()],
			description: `A ${persistedAs} of these cases`,
			schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), ...(named ? { name: z.string() } : {}) }),
			topology: {
				persistedAs,
				identity: MADE_HERE,
				accessLevel: Access.unrestricted,
				id: "id",
				properties: { id: IDENTIFIER.rel, generatedAtTime: GENERATED_AT_TIME.rel, ...(named ? { name: NAME.rel } : {}) },
				...topology,
			},
		});
	const domains = [
		typeOf(NOTE, { edges: { about: { rel: CONTEXT.rel, range: GRANT } }, incomingTallies: [LIKES] }),
		typeOf(LIKE, { edges: { object: { rel: TARGET.rel, range: NOTE }, actor: { rel: AS_ACTOR.rel, range: PERSON, reference: true, functional: true, maker: MAKER.source } } }),
		typeOf(PERSON, {}, true),
		typeOf(MARK, { edges: { means: { rel: IS_RELATED_TO.rel, range: PERSON } }, displayLabel: "means" }),
		typeOf(GRANT, { edges: { grantee: { rel: CONTEXT.rel, range: PERSON } }, displayLabel: "grantee" }),
	];
	const cardAs = async (principal: string, label = NOTE) => {
		const store = storeOfDomains(domains, OPEN_TEST_LEVELS);
		const write = (label: string, id: string, fields: Record<string, unknown>) =>
			store.merge({ "@type": label, id, generatedAtTime: "2026-01-01T00:00:00.000Z", accessLevel: Access.unrestricted, ...fields });
		await write(PERSON, "ada", { name: "Ada" });
		await write(GRANT, "g1", { grantee: referenceTo(PERSON, "ada") });
		await write(MARK, "m1", { means: referenceTo(PERSON, "ada") });
		await write(NOTE, "n1", { about: referenceTo(GRANT, "g1") });
		for (const [id, actor] of Object.entries({ l1: THEM, l2: THEM, l3: ME })) await write(LIKE, id, { object: referenceTo(NOTE, "n1"), actor: referenceTo(PERSON, actor) });
		const page = await runInCall({ ...callOfTest(), principal }, () =>
			store.readRecords(GraphQuerySchema.parse({ label, present: READ_PRESENTATION.card, accessLevel: AccessQuery.all, bound: pageBound(1) })),
		);
		return CardProjectionSchema.parse(page.vertices[0]?.[CARD_KEY]);
	};

	it("groups a tally by the record its records' edge reaches, and states the record of the actor its caller acts as", async () => {
		const buckets = (own: Record<string, string>) => [THEM, ME].map((key, at) => ({ key, count: 2 - at, ...(own[key] === undefined ? {} : { mineId: own[key] }) }));
		expect((await cardAs(ME)).tallies?.likes).toEqual({ total: 3, mineId: "l3", saturated: false, buckets: buckets({ [ME]: "l3" }) });
		expect((await cardAs("did:example:another")).tallies?.likes).toEqual({ total: 3, saturated: false, buckets: buckets({}) });
	});

	it("titles a record it names by the record that titles it, as a grant by its grantee", async () => {
		expect((await cardAs(ME)).refs.about).toEqual([{ id: "g1", persistedAs: GRANT, displayLabel: "Ada" }]);
	});

	it("names the record that titles it, whatever relation reaches it", async () => {
		expect((await cardAs(ME, MARK)).refs).toEqual({ means: [{ id: "ada", persistedAs: PERSON, displayLabel: "Ada" }] });
	});
});
