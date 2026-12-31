/**
 * Runs core's audience specification against the store in memory, with levels that read the caller's bound from the call in progress.
 */
import { mergedAt } from "../../test/lib.js";
import { describeAudience, FOLDER, LEDGER } from "../../test/audience-conformance.js";
import { ACCESS_BROADEST_FIRST } from "../../domains/resources.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { QuadStore, newStoreChain } from "./quad-store.js";
import { describe, expect, it, vi } from "vitest";
import { Access, AccessQuery, LinkRelations, type AccessLevel } from "../../domains/resources.js";
import { ACCESS_SCOPE } from "../../records/domains/access-ring.js";
import { actionsToReadAndWrite, readAction } from "../../domains/actions.js";
import { accessBound, callerAt, confinedCall, runInCall } from "../../domains/capability-context.js";
import { AN_UNREAD_RECORD, WIDER_THAN_EDGE_TARGET } from "../../records/derivations/level-bounds.js";
import { edgeDeclarationsOf } from "../../records/derivations/edge-declarations.js";
import { QuadLayer } from "../../records/machines/quad-layer.js";
import { referenceTo } from "../../records/domains/unit.js";
import { declaredTypes, storeDeclaring, TEST_LEVELS } from "../../test/declared-types.js";
import { pageBound } from "../domains/quad-types.js";

/** The store's levels: each type is kept at every level, so the suite writes its records at more than one. */
const LEVELS = { ...TEST_LEVELS, declared: (type: string) => ({ type, levels: [...ACCESS_BROADEST_FIRST] }) };

describeAudience(
	"in memory, with levels",
	(domains) => Promise.resolve(new QuadStore(newStoreChain(), LEVELS, () => readDeclarationsOf(domains))),
	() => undefined,
);

describeAudience(
	"in memory, with its Ledgers and Folders in a backing store",
	async (domains) => {
		const [store, backing] = [0, 1].map(() => new QuadStore(newStoreChain(), LEVELS, () => readDeclarationsOf(domains)));
		if (store === undefined || backing === undefined) throw new Error("two stores are built");
		await store.registerStore(backing, [LEDGER, FOLDER]);
		return store;
	},
	() => undefined,
);

const CIRCLE = "https://a.example/actors/circle";
const OTHER = "https://a.example/actors/other";
const AUDIENCE = LinkRelations.AUDIENCE.rel;
/** A Note posted in an audience, which owns its Part, and a record outside any audience. */
const TYPES = { Note: { edges: edgeDeclarationsOf({ [AUDIENCE]: { range: "Group", reference: true }, hasPart: { range: "Part", owns: true } }) }, Part: {}, Email: {} };

/** A store that holds a private Note in `CIRCLE` with its Part, a private Note in `OTHER`, a private Email, and a public and an opened
 *  Note outside any audience. */
async function held() {
	const store = storeDeclaring(TYPES, { ...TEST_LEVELS, declared: (type) => ({ type, levels: [Access.public, Access.opened, Access.private] }) });
	const note = (id: string, accessLevel: AccessLevel, audience?: string, part?: string) =>
		mergedAt(
			store,
			{
				"@type": "Note",
				id,
				...(audience === undefined ? {} : { [AUDIENCE]: referenceTo("Group", audience) }),
				...(part === undefined ? {} : { hasPart: { "@type": "Part", id: part, accessLevel } }),
			},
			accessLevel,
		);
	await note("in-circle", Access.private, CIRCLE, "part-of-circle");
	await note("in-other", Access.private, OTHER);
	await note(Access.public, Access.public);
	await note(Access.opened, Access.opened);
	await store.merge({ "@type": "Email", id: "mail", accessLevel: Access.private });
	return store;
}

/** Runs `within` as a caller that reads private records, confined to `audience` where it is stated. */
const readingAs = <T>(audience: string | undefined, within: () => Promise<T>): Promise<T> =>
	runInCall(callerAt({ held: [readAction(Access.private)], principal: undefined, ...(audience === undefined ? {} : { audience }) }), within);

describe("a read confined to an audience", () => {
	it("states the audience its boundary names in the bound every store reads within", async () => {
		expect(await readingAs(CIRCLE, () => Promise.resolve(accessBound()))).toMatchObject({ ceiling: Access.private, audience: CIRCLE });
		expect(await readingAs(undefined, () => Promise.resolve(accessBound().audience)), "a caller without an audience").toBeUndefined();
	});

	it("reads the public and opened entries of the recent reads alone, since an entry doesn't state its record's audience", async () => {
		const store = await held();
		await readingAs(undefined, () => store.readRecords({ accessLevel: AccessQuery.all, label: "Note", bound: pageBound(10), offset: 0 }));
		const entries = await readingAs(CIRCLE, () => store.recentAccess({ limit: 10, scope: ACCESS_SCOPE.both, accessLevel: AccessQuery.all }));
		expect(
			entries.map(({ accessLevel }) => accessLevel).filter((level) => level === Access.private),
			"the private entries a confined read reads",
		).toEqual([]);
	});
});

describe("a read confined to the types a component's delegation names", () => {
	it("reads the public and opened records of every type, and the private records of its types alone", async () => {
		const store = await held();
		const confined = callerAt({ held: [readAction(Access.private)], principal: undefined, reads: ["Email"] });
		const [seen, whole] = [await runInCall(confined, () => store.all()), await readingAs(undefined, () => store.all())];
		const privateTypes = (quads: typeof seen) => [...new Set(quads.filter((q) => q.accessLevel === Access.private).map((q) => q.namedGraph))].sort();
		expect(privateTypes(whole), "a caller without the confinement").toEqual(["Email", "Note", "Part"]);
		expect(privateTypes(seen)).toEqual(["Email"]);
		expect(new Set(seen.filter((q) => q.namedGraph === "Note").map((q) => q.subject))).toEqual(new Set([Access.public, Access.opened]));
	});
});

describe("a read confined to the records a delegation's target names", () => {
	const NAMED = { label: "Note", id: "in-circle" };
	const namedAs = <T>(records: readonly (typeof NAMED)[], within: () => Promise<T>): Promise<T> =>
		runInCall(callerAt({ held: actionsToReadAndWrite(Access.private, [Access.private]), principal: undefined, records }), within);

	it("states the records in the bound every store reads within", async () => {
		expect(await namedAs([NAMED], () => Promise.resolve(accessBound()))).toMatchObject({ ceiling: Access.private, records: [NAMED] });
	});

	it("keeps the call's records where a capability presented in it names one of them, and refuses a capability over another record", () => {
		const held = [readAction(Access.private)];
		const call = callerAt({ held, principal: undefined, records: [NAMED] });
		expect(confinedCall(call, { held, records: [NAMED] })).toMatchObject({ readScope: { records: [NAMED] } });
		expect(confinedCall(call, { held })).toMatchObject({ readScope: { records: [NAMED] } });
		expect(confinedCall(callerAt({ held: [readAction(Access.private)], principal: undefined }), { held, records: [NAMED] })).toMatchObject({ readScope: { records: [NAMED] } });
		expect(confinedCall(call, { held, records: [{ label: "Email", id: "mail" }] })).toHaveProperty("refused");
	});
});

describe("a record that targets one a backing store holds", () => {
	it("isn't opened past its target by a write that states its level alone, and doesn't name a target its writer doesn't read", async () => {
		const target = LinkRelations.TARGET.rel;
		const types = { Tagging: { edges: edgeDeclarationsOf({ [target]: { range: "Email", boundsLevel: true } }) }, Email: {} };
		const [store, backing] = [storeDeclaring(types, LEVELS), storeDeclaring(types, LEVELS)];
		await store.registerStore(backing, ["Email"]);
		await store.merge({ "@type": "Email", id: "mail", accessLevel: Access.private });
		await store.merge({ "@type": "Tagging", id: "tag", accessLevel: Access.private, [target]: referenceTo("Email", "mail") });
		const opened = () => store.merge({ "@type": "Tagging", "@id": "tag", accessLevel: Access.public });
		const caller = (reads: { reads?: string[] }) => callerAt({ held: actionsToReadAndWrite(Access.private, [...ACCESS_BROADEST_FIRST]), principal: undefined, ...reads });
		const [reader, ofTags] = [caller({}), caller({ reads: ["Tagging"] })];
		await expect(runInCall(reader, opened)).rejects.toThrow(WIDER_THAN_EDGE_TARGET);
		const unread = runInCall(ofTags, opened);
		await expect(unread).rejects.toThrow(AN_UNREAD_RECORD);
		await expect(unread).rejects.not.toThrow("mail");
		await store.merge({ "@type": "Email", id: "mail", accessLevel: Access.public });
		await runInCall(reader, opened);
		expect(await store.get("tag", LinkRelations.ACCESS_LEVEL.rel, "Tagging"), "a tag on a public record").toBe(Access.public);
	});
});

describe("a read of many edges to one record, by a caller that doesn't read every record", () => {
	/** How often a public read of `edges` Emails to one Person reads what the layer holds of the Person, and the edges it returns. */
	const readingTo = async (edges: number, person: AccessLevel) => {
		const layer = new QuadLayer();
		const types = { Email: { edges: edgeDeclarationsOf({ to: { range: "Person", reference: true } }) }, Person: {} };
		const store = new QuadStore(newStoreChain(), LEVELS, () => declaredTypes(types), undefined, layer);
		await store.merge({ "@type": "Person", id: "reader", name: "Reader", accessLevel: Access.public });
		for (let at = 0; at < edges; at++) await store.merge({ "@type": "Email", id: `mail-${at}`, accessLevel: Access.public, to: referenceTo("Person", "reader") });
		for (const quad of layer.ofSubject("Person", "reader")) quad.accessLevel = person;
		const ofSubject = vi.spyOn(layer, "ofSubject");
		const read = await runInCall(callerAt({ held: [readAction(Access.public)], principal: undefined }), () => store.query({ namedGraph: "Email", predicate: "to" }));
		return { edges: read.length, reads: ofSubject.mock.calls.filter(([label]) => label === "Person").length };
	};

	it("reads the record as often for twenty edges as for one, and returns each edge or none by the record's level", async () => {
		const [one, twenty, hidden] = [await readingTo(1, Access.public), await readingTo(20, Access.public), await readingTo(20, Access.private)];
		expect([one.edges, twenty.edges, hidden.edges]).toEqual([1, 20, 0]);
		expect(twenty.reads).toBe(one.reads);
		expect(hidden.reads).toBeLessThanOrEqual(one.reads);
	});
});
