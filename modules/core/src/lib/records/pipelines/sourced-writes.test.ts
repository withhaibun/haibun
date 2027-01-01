/** A record takes the words a source states only where it isn't read more widely than the source, and its edges whatever its level. */
import { mergedAt } from "../../test/lib.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { Access, ACCESS_BROADEST_FIRST, AccessQuery, readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import { LinkRelations } from "../../domains/resources.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { referenceTo, type TRecordName } from "../domains/unit.js";
import { PersistedVertexSchema } from "../../domains/resource-identity.js";
import { recordOf } from "./record-reads.js";
import { writeFromSource } from "./sourced-writes.js";

const GUEST = "Guest";
const MENTIONS = LinkRelations.MENTIONS.rel;
const guests = declareDomain({
	selectors: ["guest"],
	schema: PersistedVertexSchema.extend({ id: z.string(), name: z.string().optional() }),
	description: "A person a letter names",
	topology: {
		persistedAs: GUEST,
		identity: MADE_HERE,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
		edges: { [MENTIONS]: { rel: MENTIONS, range: GUEST } },
	},
});
const named = (id: string): TRecordName => ({ label: GUEST, id });
const guest = (id: string, accessLevel: AccessLevel) => ({ "@type": GUEST, id, accessLevel });

describe("what a source states of a record", () => {
	let store: ReturnType<typeof storeOfDomains>;
	beforeEach(async () => {
		store = storeOfDomains([guests], OPEN_TEST_LEVELS);
		await store.create(guest("friend", Access.unrestricted));
	});
	const stated = { words: { name: "Ada" }, edges: { [MENTIONS]: [referenceTo(GUEST, "friend")] } };
	const held = (id: string) => recordOf(store, GUEST, id, AccessQuery.all);
	const reaches = async (id: string) => (await store.query({ subject: id, predicate: MENTIONS })).map(({ object }) => object);

	it("is written at the level stated for a record the store doesn't hold", async () => {
		expect(await writeFromSource(store, named("new"), { source: Access.unrestricted, unheld: Access.confidential }, () => stated)).toBe("new");
		expect(await held("new")).toMatchObject({ name: "Ada", accessLevel: Access.confidential });
	});

	it("leaves the source's words out of a record read more widely than the source, and writes its edges", async () => {
		for (const source of ACCESS_BROADEST_FIRST)
			for (const level of ACCESS_BROADEST_FIRST) {
				const id = `${level} from ${source}`;
				await mergedAt(store, guest(id, level), level);
				await writeFromSource(store, named(id), { source, unheld: Access.confidential }, () => stated);
				expect((await held(id))?.name, id).toBe(readMoreWidely(level, source) ? undefined : "Ada");
				expect(await held(id), id).toMatchObject({ accessLevel: level });
				expect(await reaches(id), id).toEqual(["friend"]);
			}
	});

	it("isn't written where the source states nothing, whether or not the store holds the record", async () => {
		await store.create(guest("held", Access.confidential));
		const update = vi.spyOn(store, "update");
		for (const id of ["held", "unheld"]) expect(await writeFromSource(store, named(id), { source: Access.confidential, unheld: Access.confidential }, () => ({}))).toBe(id);
		expect(update).not.toHaveBeenCalled();
	});

	it("is read again for a record opened between the read and the write, which then doesn't take the words", async () => {
		await store.create(guest(Access.disclosed, Access.confidential));
		let opens = true;
		const opening = {
			readRecords: store.readRecords.bind(store),
			versionOf: store.versionOf.bind(store),
			update: async (...write: Parameters<typeof store.update>) => {
				if (opens) await store.merge(guest(Access.disclosed, Access.unrestricted));
				opens = false;
				return await store.update(...write);
			},
		};
		await writeFromSource(opening, named(Access.disclosed), { source: Access.confidential, unheld: Access.confidential }, () => ({ words: stated.words }));
		expect(await held(Access.disclosed)).toMatchObject({ accessLevel: Access.unrestricted });
		expect((await held(Access.disclosed))?.name).toBeUndefined();
	});
});
