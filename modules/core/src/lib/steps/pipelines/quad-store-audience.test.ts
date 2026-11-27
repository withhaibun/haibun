import { describe, expect, it } from "vitest";
import { Access, AccessQuery, LinkRelations } from "../../domains/resources.js";
import { ACCESS_SCOPE } from "../../records/domains/access-ring.js";
import { actionsToReadAndWrite, readAction } from "../../domains/actions.js";
import { accessBound, callerAt, runInCall } from "../../domains/capability-context.js";
import { edgeDeclarationsOf } from "../../records/derivations/edge-declarations.js";
import { referenceTo } from "../../records/domains/unit.js";
import { storeDeclaring, TEST_LEVELS } from "../../test/declared-types.js";

const CIRCLE = "https://a.example/actors/circle";
const OTHER = "https://a.example/actors/other";
const AUDIENCE = LinkRelations.AUDIENCE.rel;
/** A Note posted in an audience, which owns its Part, and a record outside any audience. */
const TYPES = { Note: { edges: edgeDeclarationsOf({ [AUDIENCE]: { range: "Group", reference: true }, hasPart: { range: "Part", owns: true } }) }, Part: {}, Email: {} };

/** A store that holds a private Note in `CIRCLE` with its Part, a private Note in `OTHER`, a private Email, and a public and an opened
 *  Note outside any audience. */
async function held() {
	const store = storeDeclaring(TYPES, { ...TEST_LEVELS, declared: (type) => ({ type, levels: [Access.public, Access.opened, Access.private] }) });
	const note = (id: string, accessLevel: string, audience?: string, part?: string) =>
		store.merge({
			"@type": "Note",
			id,
			accessLevel,
			...(audience === undefined ? {} : { [AUDIENCE]: referenceTo("Group", audience) }),
			...(part === undefined ? {} : { hasPart: { "@type": "Part", id: part, accessLevel } }),
		});
	await note("in-circle", Access.private, CIRCLE, "part-of-circle");
	await note("in-other", Access.private, OTHER);
	await note("public", Access.public);
	await note("opened", Access.opened);
	await store.merge({ "@type": "Email", id: "mail", accessLevel: Access.private });
	return store;
}

/** Runs `within` as a caller that reads private records, confined to `audience` where it is stated. */
const readingAs = <T>(audience: string | undefined, within: () => Promise<T>): Promise<T> =>
	runInCall(callerAt({ held: [readAction(Access.private)], principal: undefined, ...(audience === undefined ? {} : { audience }) }), within);

/** The ids of the subjects of `label` a read as `audience` returns. */
const idsOf = async (store: Awaited<ReturnType<typeof held>>, label: string, audience: string | undefined) =>
	[...new Set((await readingAs(audience, () => store.query({ namedGraph: label }))).map((q) => q.subject))].sort();

describe("a read confined to an audience", () => {
	it("states the audience its boundary names in the bound every store reads within", async () => {
		expect(await readingAs(CIRCLE, () => Promise.resolve(accessBound()))).toMatchObject({ ceiling: Access.private, audience: CIRCLE });
		expect(await readingAs(undefined, () => Promise.resolve(accessBound().audience)), "a caller without an audience").toBeUndefined();
	});

	it("reads the private records posted in its audience and the records they own, with each public and opened record", async () => {
		const store = await held();
		expect(await idsOf(store, "Note", CIRCLE)).toEqual(["in-circle", "opened", "public"]);
		expect(await idsOf(store, "Part", CIRCLE), "the Part the Note in the audience owns").toEqual(["part-of-circle"]);
		expect(await idsOf(store, "Email", CIRCLE), "a private record outside any audience").toEqual([]);
	});

	it("leaves a caller without an audience reading each record within its ceiling", async () => {
		const store = await held();
		expect(await idsOf(store, "Note", undefined)).toEqual(["in-circle", "in-other", "opened", "public"]);
		expect(await idsOf(store, "Email", undefined)).toEqual(["mail"]);
	});

	it("reads the public and opened entries of the recent reads alone, since an entry doesn't state its record's audience", async () => {
		const store = await held();
		await readingAs(undefined, () => store.readRecords({ label: "Note", limit: 10, offset: 0 }));
		const entries = await readingAs(CIRCLE, () => store.recentAccess({ limit: 10, scope: ACCESS_SCOPE.both, accessLevel: AccessQuery.all }));
		expect(
			entries.map(({ accessLevel }) => accessLevel).filter((level) => level === Access.private),
			"the private entries a confined read reads",
		).toEqual([]);
	});
});

/** Runs `within` as a caller that reads and writes private records, confined to `audience`. */
const writingAs = <T>(audience: string, within: () => Promise<T>): Promise<T> =>
	runInCall(callerAt({ held: actionsToReadAndWrite(Access.private, [Access.public, Access.private]), principal: undefined, audience }), within);

describe("a write confined to an audience", () => {
	it("writes into private records of its audience, public records and new records", async () => {
		const store = await held();
		await writingAs(CIRCLE, async () => {
			await store.merge({ "@type": "Note", id: "in-circle", accessLevel: Access.private, body: "edited" });
			await store.merge({ "@type": "Part", id: "part-of-circle", accessLevel: Access.private, body: "edited" });
			await store.merge({ "@type": "Note", id: "public", accessLevel: Access.public, body: "edited" });
			await store.merge({ "@type": "Email", id: "new-mail", accessLevel: Access.private });
		});
		expect(await idsOf(store, "Email", undefined), "the new record").toEqual(["mail", "new-mail"]);
	});

	it("refuses to write or remove a private record outside its audience", async () => {
		const store = await held();
		const outside = `is a private record outside ${CIRCLE}`;
		await expect(writingAs(CIRCLE, () => store.merge({ "@type": "Email", id: "mail", accessLevel: Access.private, body: "overwritten" }))).rejects.toThrow(
			`Email "mail" ${outside}`,
		);
		await expect(writingAs(CIRCLE, () => store.merge({ "@type": "Note", id: "in-other", accessLevel: Access.private, body: "overwritten" }))).rejects.toThrow(
			`Note "in-other" ${outside}`,
		);
		await expect(writingAs(CIRCLE, () => store.remove({ label: "Email", id: "mail" }))).rejects.toThrow(`Email "mail" ${outside}`);
		expect(await idsOf(store, "Email", undefined), "the record after the refused removal").toEqual(["mail"]);
	});
});
