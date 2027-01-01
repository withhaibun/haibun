/** A read of a threaded type in thread order, as the in-memory store reads it: the order the graph store's statement reads. */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, PersistedVertexSchema, AccessQuery } from "../../domains/resources.js";
import { THREAD_ORDER } from "../../domains/hypermedia.js";
import { storeOfDomains } from "../../test/declared-types.js";
import { NODE_KEY, referenceTo } from "../domains/unit.js";
import { unthreadedRefusal } from "./read-records.js";
import { declareDomain } from "../../domains/declared-at.js";
import { pageBound } from "../../steps/domains/quad-types.js";

const POST = "Post";
const ITEM = "Item";
const POST_DOMAIN = declareDomain({
	selectors: ["post"],
	schema: PersistedVertexSchema.extend({ id: z.string(), published: z.number(), inReplyTo: z.unknown().optional() }),
	description: "A post a test reads in thread order.",
	topology: {
		persistedAs: POST,
		identity: MADE_HERE,
		id: "id",
		accessLevel: Access.confidential,
		defaultSort: "published",
		properties: { id: LinkRelations.IDENTIFIER.rel, published: LinkRelations.PUBLISHED.rel },
		edges: { inReplyTo: { rel: LinkRelations.IN_REPLY_TO.rel, range: POST } },
	},
});
const ITEM_DOMAIN = declareDomain({
	selectors: ["item"],
	schema: PersistedVertexSchema.extend({ id: z.string() }),
	description: "An item that doesn't thread its records.",
	topology: { persistedAs: ITEM, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
});
/** Each post, when it was published, and the post to which it replies. c1 and c2 reply to each other, a closed cycle. */
const POSTS: ReadonlyArray<{ id: string; published: number; inReplyTo?: string }> = [
	{ id: "a1", published: 1 },
	{ id: "a2", published: 5, inReplyTo: "a1" },
	{ id: "b1", published: 2 },
	{ id: "b2", published: 3, inReplyTo: "b1" },
	{ id: "c1", published: 4, inReplyTo: "c2" },
	{ id: "c2", published: 6, inReplyTo: "c1" },
	{ id: "d1", published: 7 },
];
const THREADED = ["d1", "c1", "c2", "a1", "a2", "b1", "b2"];

async function storeOfPosts() {
	const store = storeOfDomains([POST_DOMAIN, ITEM_DOMAIN]);
	for (const { id, published } of POSTS) await store.merge({ [NODE_KEY.type]: POST, id, published, accessLevel: Access.confidential });
	for (const { id, inReplyTo } of POSTS)
		if (inReplyTo !== undefined) await store.merge({ accessLevel: Access.confidential, [NODE_KEY.type]: POST, id, inReplyTo: referenceTo(POST, inReplyTo) });
	return store;
}

describe("a read of a threaded type in thread order", () => {
	it("stands each thread together, the threads by their latest post, and reads the same order in pages", async () => {
		const store = await storeOfPosts();
		const page = async (limit: number, offset: number) =>
			(await store.readRecords({ accessLevel: AccessQuery.all, label: POST, sortBy: THREAD_ORDER, bound: pageBound(limit), offset, skipCount: true })).vertices.map((vertex) =>
				String(vertex.id),
			);
		expect(await page(THREADED.length, 0)).toEqual(THREADED);
		expect([...(await page(3, 0)), ...(await page(3, 3)), ...(await page(3, 6))]).toEqual(THREADED);
	});

	it("refuses thread order for a type that doesn't thread its records", async () => {
		const store = await storeOfPosts();
		await expect(store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, sortBy: THREAD_ORDER, bound: pageBound(1), skipCount: true })).rejects.toThrow(
			unthreadedRefusal(ITEM),
		);
	});
});
