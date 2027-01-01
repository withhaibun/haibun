import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { Access } from "../domains/resources.js";
import { aboveReaderFinding, levelMark, marksAbove, SECRET_MARK, type TReads } from "./level-marks.js";
import { SHAPE_SUFFIX } from "../records/derivations/shapes.js";
import {
	addressFinding,
	malformedLinkFinding,
	type TAddressResponse,
	typeWithoutRecordFinding,
	unnamedRecordFinding,
	UNSERVED_FORMAT,
	unreadableFinding,
	walkAddresses,
	walkedOf,
} from "./address-walk.js";

const ORIGIN = "https://instance.example";
const [TERMS, RECORDS] = [`${ORIGIN}/ns/`, `${ORIGIN}/records/`];
const [NOTE, SECOND, ABSENT, UNREAD] = [`${RECORDS}note/n1`, `${RECORDS}note/n2`, `${RECORDS}note/absent`, `${RECORDS}note/unread`];
const AUTHORITIES = /^\/(?:authorities\/.*)?$/;
const REL = "https://vocabulary.example/rel";
const linking = (subject: string, ...objects: string[]): string => objects.map((object) => `<${subject}> <${REL}> <${object}> .`).join("\n");
const ALTERNATES = [MEDIA_TYPE.turtle, MEDIA_TYPE.html].map((type) => `<${NOTE}>; rel="alternate"; type="${type}"`).join(", ");

/** The documents of an instance that holds two Notes, by address and format, with `changed` in place of the ones it names. */
const documents = (changed: Record<string, string> = {}): Record<string, string> => ({
	[`${TERMS}Note ${MEDIA_TYPE.turtle}`]: linking(`${TERMS}Note`, `${TERMS}Note${SHAPE_SUFFIX}`),
	[`${TERMS}Note${SHAPE_SUFFIX} ${MEDIA_TYPE.turtle}`]: linking(`${TERMS}Note${SHAPE_SUFFIX}`, `${TERMS}Note`),
	[`${NOTE} ${MEDIA_TYPE.jsonld}`]: JSON.stringify({ "@id": NOTE, [REL]: [{ "@id": SECOND }, { "@id": "did:example:one" }] }),
	[`${NOTE} ${MEDIA_TYPE.turtle}`]: linking(NOTE, ABSENT),
	[`${NOTE} ${MEDIA_TYPE.html}`]: `<a href="">this record</a><a href="n2?a=1&amp;b=2">another</a>`,
	[`${SECOND} */*`]: "",
	[`${SECOND}?a=1&b=2 */*`]: "",
	...changed,
});

const walk = (
	served: Record<string, string>,
	{ limit = 100, dropped = false, unread = false, reads = Access.confidential }: { limit?: number; dropped?: boolean; unread?: boolean; reads?: TReads } = {},
) => {
	const get = (address: string, accept: string): Promise<TAddressResponse> => {
		if (address === UNREAD && accept === UNSERVED_FORMAT)
			return Promise.resolve({ status: 406, links: null, text: JSON.stringify({ formats: [MEDIA_TYPE.jsonld, MEDIA_TYPE.turtle] }) });
		const text = served[`${address} ${accept}`];
		return Promise.resolve({ status: text === undefined ? 404 : 200, links: address === NOTE ? ALTERNATES : null, text: text ?? "" });
	};
	const records = () => Promise.resolve({ read: [NOTE], unread: unread ? [UNREAD] : [] });
	return walkAddresses(
		{ get, holds: (address) => Promise.resolve(address.endsWith("/content") ? undefined : address.startsWith(SECOND)) },
		{ origin: ORIGIN, terms: TERMS, records: RECORDS, authorities: AUTHORITIES, reads, types: new Map([["Note", { records, dropped }]]) },
		limit,
	);
};

describe("walkAddresses", () => {
	it("follows each address the types, the record and its formats link, once, and counts what it doesn't open", async () => {
		// The two vocabulary terms outside the instance are the relation and the DID.
		expect(await walk(documents())).toEqual({ types: 1, followed: 3, unheld: 1, outside: 2, left: 0, findings: [] });
	});

	it("finds a held record whose address doesn't open, and one not held whose address does", async () => {
		const { [`${SECOND} */*`]: _absent, ...served } = documents({ [`${ABSENT} */*`]: "" });
		expect((await walk(served)).findings).toEqual([addressFinding(ABSENT, NOTE, 200), addressFinding(SECOND, NOTE, 404)].sort());
	});

	it("finds a format that doesn't state the record's address", async () => {
		const others = { [`${NOTE} ${MEDIA_TYPE.turtle}`]: linking(SECOND, ABSENT), [`${NOTE} ${MEDIA_TYPE.html}`]: `<a href="/">the instance</a>`, [`${ORIGIN}/ */*`]: "" };
		expect((await walk(documents(others))).findings).toEqual([MEDIA_TYPE.turtle, MEDIA_TYPE.html].map((format) => unnamedRecordFinding(NOTE, format)).sort());
	});

	it("finds a format its standard's library doesn't read", async () => {
		const [finding, ...others] = (await walk(documents({ [`${NOTE} ${MEDIA_TYPE.turtle}`]: "<unclosed" }))).findings;
		expect(finding?.startsWith(unreadableFinding(NOTE, MEDIA_TYPE.turtle, "")), finding).toBe(true);
		expect(others).toEqual([]);
	});

	it("finds a link no reader can open", async () => {
		const link = "file:///etc/hosts";
		expect((await walk(documents({ [`${NOTE} ${MEDIA_TYPE.turtle}`]: linking(NOTE, link) }))).findings).toEqual([malformedLinkFinding(link, NOTE)]);
	});

	it("expects no document at an address that names an authority, and either response where the store doesn't state what is held", async () => {
		const file = `${NOTE}/content`;
		const served = documents({ [`${NOTE} ${MEDIA_TYPE.turtle}`]: linking(NOTE, `${ORIGIN}/authorities/one`, ORIGIN, file) });
		expect(await walk(served)).toMatchObject({ followed: 3, unheld: 1, outside: 4, findings: [] });
		expect(await walk({ ...served, [`${file} */*`]: "" })).toMatchObject({ followed: 3, unheld: 0, findings: [] });
	});

	it("finds a type no record shows, and a type whose shape isn't served", async () => {
		const shape = `${TERMS}Note${SHAPE_SUFFIX}`;
		const { [`${shape} ${MEDIA_TYPE.turtle}`]: _shape, ...served } = documents();
		const types = new Map([["Note", { records: () => Promise.resolve({ read: [], unread: [] }), dropped: false }]]);
		const { findings } = await walkAddresses(
			{
				get: (address, accept) => Promise.resolve({ status: served[`${address} ${accept}`] === undefined ? 404 : 200, links: null, text: served[`${address} ${accept}`] ?? "" }),
				holds: () => Promise.resolve(false),
			},
			{ origin: ORIGIN, terms: TERMS, records: RECORDS, authorities: AUTHORITIES, reads: Access.unrestricted, types },
			0,
		);
		expect(findings).toEqual([addressFinding(`${shape} as ${MEDIA_TYPE.turtle}`, "Note", 404), typeWithoutRecordFinding("Note")].sort());
	});

	it("passes over a record that is gone as its address opens only where the store drops the records of its type", async () => {
		const { [`${NOTE} ${MEDIA_TYPE.jsonld}`]: _gone, ...served } = documents();
		expect((await walk(served)).findings).toEqual([addressFinding(`${NOTE} as ${MEDIA_TYPE.jsonld}`, "Note", 404)]);
		expect(await walk(served, { dropped: true })).toMatchObject({ unheld: 1, findings: [] });
		const { [`${TERMS}Note ${MEDIA_TYPE.turtle}`]: _type, ...untyped } = served;
		expect((await walk(untyped, { dropped: true })).findings, "the type itself").toEqual([addressFinding(`${TERMS}Note as ${MEDIA_TYPE.turtle}`, "Note", 404)]);
	});

	it("reads the records of a type at the type's turn", async () => {
		const order: string[] = [];
		const served = documents();
		const get = (address: string, accept: string): Promise<TAddressResponse> => {
			order.push(address);
			return Promise.resolve({ status: 200, links: null, text: served[`${address} ${accept}`] ?? "" });
		};
		const records = () => {
			order.push("asked");
			return Promise.resolve({ read: [NOTE], unread: [] });
		};
		const types = new Map([["Note", { records, dropped: true }]]);
		await walkAddresses(
			{ get, holds: () => Promise.resolve(true) },
			{ origin: ORIGIN, terms: TERMS, records: RECORDS, authorities: AUTHORITIES, reads: Access.unrestricted, types },
			0,
		);
		expect(order.slice(0, 4)).toEqual([`${TERMS}Note`, `${TERMS}Note${SHAPE_SUFFIX}`, "asked", NOTE]);
	});

	it("reads the first record that replies to another and the first that doesn't, whichever is newest", () => {
		const [root, delegation, later] = [{ id: "root" }, { id: "one", parent: "root" }, { id: "two", parent: "root" }];
		for (const held of [
			[root, delegation, later],
			[delegation, later, root],
		])
			expect(walkedOf(held, ["parent"])).toEqual([delegation, root]);
		expect(walkedOf([root], ["parent"])).toEqual([root]);
		expect(walkedOf([delegation, later], []), "a type whose records don't reply").toEqual([delegation]);
	});

	it("finds a record its reader doesn't read whose address opens in a format, and a response that states a mark above the reader's level", async () => {
		expect((await walk(documents(), { unread: true })).findings, "a record that no format opens").toEqual([]);
		const marked = `${levelMark(Access.confidential)} ${levelMark(Access.disclosed)} ${SECRET_MARK}`;
		expect(marksAbove(marked, Access.unrestricted)).toEqual([SECRET_MARK, levelMark(Access.confidential)]);
		const { findings } = await walk(documents({ [`${UNREAD} ${MEDIA_TYPE.turtle}`]: "", [`${SECOND} */*`]: marked }), { unread: true, reads: Access.unrestricted });
		expect(findings).toEqual(
			[
				addressFinding(`${UNREAD} as ${MEDIA_TYPE.turtle}`, "Note", 200),
				aboveReaderFinding(`${SECOND} as */*`, Access.unrestricted, [SECRET_MARK, levelMark(Access.confidential)]),
			].sort(),
		);
	});

	it("finds an address outside the records that doesn't open to a reader of every level, and passes over it for a reader that may not read confidential records", async () => {
		const source = `${ORIGIN}/source/a.ts`;
		const served = documents({ [`${NOTE} ${MEDIA_TYPE.turtle}`]: linking(NOTE, source) });
		expect((await walk(served)).findings).toEqual([addressFinding(source, NOTE, 404)]);
		expect(await walk(served, { reads: Access.unrestricted })).toMatchObject({ unheld: 1, findings: [] });
	});

	it("counts the addresses its limit leaves unread", async () => {
		expect(await walk(documents(), { limit: 1 })).toMatchObject({ followed: 1, left: 2 });
	});
});
