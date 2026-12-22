/**
 * Runs core's audience specification against the store in memory, with levels that read the caller's bound from the call in progress.
 */
import { describeAudience } from "../../test/audience-conformance.js";
import { ACCESS_BROADEST_FIRST, HAIBUN_RECORD_NAMESPACE } from "../../domains/resources.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { QuadStore, newStoreChain } from "./quad-store.js";
import { describe, expect, it } from "vitest";
import { Access, AccessQuery, LinkRelations, type AccessLevel } from "../../domains/resources.js";
import { ACCESS_SCOPE } from "../../records/domains/access-ring.js";
import { readAction } from "../../domains/actions.js";
import { accessBound, callerAt, runInCall } from "../../domains/capability-context.js";
import { edgeDeclarationsOf } from "../../records/derivations/edge-declarations.js";
import { referenceTo } from "../../records/domains/unit.js";
import { storeDeclaring, TEST_LEVELS } from "../../test/declared-types.js";
import { pageBound } from "../domains/quad-types.js";

/** The store's levels: each type is kept at every level, so the suite writes its records at more than one. */
const LEVELS = { ...TEST_LEVELS, declared: (type: string) => ({ type, levels: [...ACCESS_BROADEST_FIRST] }) };

describeAudience(
	"in memory, with levels",
	(domains) => Promise.resolve(new QuadStore(newStoreChain(), LEVELS, () => readDeclarationsOf(domains, HAIBUN_RECORD_NAMESPACE))),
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
		const confined = { ...callerAt({ held: [readAction(Access.private)], principal: undefined }), readScope: { ceiling: Access.private, reads: ["Email"] } };
		const [seen, whole] = [await runInCall(confined, () => store.all()), await readingAs(undefined, () => store.all())];
		const privateTypes = (quads: typeof seen) => [...new Set(quads.filter((q) => q.accessLevel === Access.private).map((q) => q.namedGraph))].sort();
		expect(privateTypes(whole), "a caller without the confinement").toEqual(["Email", "Note", "Part"]);
		expect(privateTypes(seen)).toEqual(["Email"]);
		expect(new Set(seen.filter((q) => q.namedGraph === "Note").map((q) => q.subject))).toEqual(new Set(["public", "opened"]));
	});
});
