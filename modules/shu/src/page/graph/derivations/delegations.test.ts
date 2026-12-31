/** What a graph states of the delegations it draws: the box of each, and which of them allow reading a record. */
import { describe, expect, it } from "vitest";
import { ACTION_CAVEAT, CAPABILITY_LABEL, DELEGATION_PURPOSE, EVERY_ACTION, readAction, ZCAP_ROOT_PREFIX, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { Access, LinkRelations, NOTE_LABEL, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { allowsSaid, DELEGATION_SAID, HOLDER_SAID, NAMED_SAID } from "../../../domains/guide.js";
import { allowingAt, delegationNotes, readerEdges, readersAt, type TRestsOn } from "./delegations.js";
import { edgeKey } from "./focus-policy.js";

const SITE = "https://harbour.example";
const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(SITE)}`;
const [NOW, ENDS, ENDED] = [Date.parse("2050-01-01T00:00:00Z"), "2050-06-01T00:00:00Z", "2049-06-01T00:00:00Z"];
const [READS, WRITES] = [readAction(Access.private), "Note:post"];
const NOTE = { label: NOTE_LABEL, id: "n1" };
const target = recordAddress(recordsAt(SITE), NOTE.label, NOTE.id);
const PARENT = LinkRelations.IN_REPLY_TO.rel;

const owner: TDelegation = { id: "owner", parentCapability: ROOT, invocationTarget: SITE, expires: ENDS };
const under = (id: string, stated: Partial<TDelegation> = {}): TDelegation => ({
	id,
	parentCapability: "owner",
	invocationTarget: SITE,
	expires: ENDS,
	proof: { proofPurpose: DELEGATION_PURPOSE, capabilityChain: [ROOT, owner] },
	...stated,
});
const documentsOf = (...held: TDelegation[]) => new Map(held.map((document) => [String(document.id), document]));
const parentEdge = (subject: string, object: string): TQuad => ({
	subject,
	predicate: PARENT,
	object,
	objectType: CAPABILITY_LABEL,
	namedGraph: CAPABILITY_LABEL,
	accessLevel: Access.private,
	timestamp: 1,
});
const instant = (at: string): string => at.slice(0, 10);
const fromNow = (at: string): string => (Date.parse(at) > NOW ? "later" : "earlier");

const ORIGIN_KEY = "did:key:instance";
const [PAGE_KEY, PERSON, TURN_KEY] = ["did:key:page", "did:key:person", "did:key:turn-abcdef"];
const signed = (id: string, by: string, stated: Partial<TDelegation>, parent: TDelegation | string): TDelegation => {
	const parentCapability = typeof parent === "string" ? parent : String(parent.id);
	return {
		id,
		parentCapability,
		invocationTarget: SITE,
		expires: ENDS,
		proof: { proofPurpose: DELEGATION_PURPOSE, verificationMethod: `${by}#k`, capabilityChain: [ROOT, parent] },
		...stated,
	};
};
const link = (subject: string, predicate: string, object: string, objectType?: string): TQuad => ({
	...parentEdge(subject, object),
	predicate,
	...(objectType === undefined ? { objectType: undefined } : { objectType }),
});
const page = signed("page", ORIGIN_KEY, { controller: PAGE_KEY, allowedAction: [WRITES, READS, ...["a:stepOne", "a:stepTwo", "a:stepThree", "a:stepFour"]] }, ROOT);
const turn = signed("turn", PAGE_KEY, { controller: TURN_KEY, allowedAction: [READS], expires: ENDED }, page);
const drawn = [
	link(ROOT, "controller", ORIGIN_KEY, PRINCIPAL_LABEL),
	link(ROOT, LinkRelations.ALLOWED_ACTION.rel, EVERY_ACTION),
	parentEdge("page", ROOT),
	parentEdge("turn", "page"),
];
const reader = { key: PAGE_KEY, person: PERSON, origin: SITE, now: NOW, instant, fromNow };
const notesOf = (quads: TQuad[] = drawn, over: Partial<typeof reader> = {}, documents = documentsOf(page, turn)) => delegationNotes(quads, documents, { ...reader, ...over });
const drawnOn = (id: string, notes = notesOf()) => notes.get(id)?.lines.flatMap(({ drawn: said }) => (said === undefined ? [] : [said]));
const wholeOf = (id: string, notes = notesOf()) => notes.get(id)?.lines.map(({ whole }) => whole);
const { allows, narrowed, until, ends, ended, everything, target: onlyAt, withdrawn, restsOnWithdrawn } = DELEGATION_SAID;

describe("the box of a delegation", () => {
	it("is titled by who holds it, as the reader knows them, and names the keys that hold it and gave it", () => {
		const titles = (notes = notesOf()) => [ROOT, "page", "turn"].map((id) => notes.get(id)?.title);
		expect(titles()).toEqual([HOLDER_SAID.instance, HOLDER_SAID.browser, `${HOLDER_SAID.given} (abcdef)`]);
		expect(titles(notesOf(drawn, { key: undefined, person: PAGE_KEY }))).toEqual([HOLDER_SAID.instance, HOLDER_SAID.you, `${HOLDER_SAID.program} (abcdef)`]);
		expect(
			notesOf()
				.get("turn")
				?.names.map(({ as, record }) => [as, record.id]),
		).toEqual([
			[NAMED_SAID.holder, TURN_KEY],
			[NAMED_SAID.giver, PAGE_KEY],
		]);
	});

	it("titles the key that holds it alike, for a graph that draws the key", () => {
		expect([ORIGIN_KEY, PAGE_KEY].map((key) => notesOf().get(key))).toEqual([HOLDER_SAID.instance, HOLDER_SAID.browser].map((title) => ({ title, lines: [], names: [] })));
	});

	it("draws what it allows in one line, the levels first, and how far off its end is, and leaves the rest whole for the reading", () => {
		expect(drawnOn(ROOT)).toEqual([`${allows} ${everything}`]);
		expect(drawnOn("page")).toEqual(["read private, post, +4", `${ends} later`]);
		expect(drawnOn("turn")).toEqual([`${ended} earlier`, "read private"]);
		const removed = [WRITES, "a:stepOne", "a:stepTwo", "a:stepThree", "a:stepFour"].join(", ");
		expect(wholeOf("page")).toEqual([allowsSaid([WRITES, READS, "a:stepOne", "a:stepTwo", "a:stepThree", "a:stepFour"].join(", ")), `${until} ${instant(ENDS)}`]);
		expect(wholeOf("turn")).toEqual([`${ended} ${instant(ENDED)}`, allowsSaid(READS), `${narrowed} ${removed}`]);
	});

	it("draws where it is limited to a part of the site, by the path alone", () => {
		const limited = signed("limited", ORIGIN_KEY, { controller: TURN_KEY, allowedAction: [READS], invocationTarget: `${SITE}/notes` }, ROOT);
		const notes = notesOf([...drawn, parentEdge("limited", ROOT)], {}, documentsOf(limited));
		expect(drawnOn("limited", notes)).toEqual(["read private", `${onlyAt} /notes`, `${ends} later`]);
		expect(wholeOf("limited", notes)).toContain(`${onlyAt} ${SITE}/notes`);
	});

	it("draws first that it was withdrawn, or that one it was made from was, and then not when it would have ended", () => {
		const notes = notesOf([...drawn, link("page", LinkRelations.REVOKED.rel, ENDED)]);
		expect(drawnOn("page", notes)).toEqual([withdrawn, "read private, post, +4"]);
		expect(drawnOn("turn", notes)).toEqual([withdrawn, "read private"]);
		expect(wholeOf("turn", notes)?.[0], "which of the two it is").toBe(restsOnWithdrawn);
	});

	it("isn't stated for a delegation whose document the page didn't read, whose links are then drawn", () => {
		expect([...notesOf(drawn, {}, documentsOf(page)).keys()].filter((id) => id === ROOT || id === "page" || id === "turn")).toEqual([ROOT, "page"]);
	});
});

describe("who may read a record", () => {
	const holds = (...revoked: string[]): ReadonlyMap<string, TRestsOn> =>
		new Map([ROOT, "owner", "page"].map((id) => [id, { revoked: revoked.includes(id), restsOn: { page: ["owner"], owner: [ROOT] }[id] ?? [] }]));
	const read = (document: TDelegation, records = holds(), readsEvery = true) =>
		readersAt(allowingAt(documentsOf(document), { action: READS, target, now: NOW }), records, { action: READS, readsEvery });
	const reading = (document: TDelegation, records = holds()) => read(document, records).map(({ delegation }) => delegation);

	it("is the holder of each delegation that allows a read at the record's level at a target that covers the record", () => {
		expect(reading(under("page"))).toEqual(["page"]);
		expect(reading(under("page", { invocationTarget: target })), "one of the record alone").toEqual(["page"]);
		expect(reading(under("page", { invocationTarget: `${target}2` })), "one of another record").toEqual([]);
		expect(reading(under("page", { allowedAction: [readAction(Access.public)] })), "one that reads at a broader level alone").toEqual([]);
		expect(reading(under("page", { caveat: [{ type: ACTION_CAVEAT, action: [WRITES] }] })), "one whose caveat leaves the read out").toEqual([]);
	});

	it("isn't the holder of one that ended, was revoked, or rests on one that was", () => {
		expect(reading(under("page", { expires: ENDED }))).toEqual([]);
		expect(reading(under("page"), holds("page"))).toEqual([]);
		expect(reading(under("page"), holds("owner"))).toEqual([]);
		expect(reading(under("page"), holds(ROOT))).toEqual([]);
	});

	it("is known where the page read each capability the delegation rests on, and unknown where it didn't", () => {
		const without = (id: string) => new Map([...holds()].filter(([held]) => held !== id));
		const unknown = [{ delegation: "page", action: READS, holds: VERDICT.unknown }];
		expect(read(under("page"))).toEqual([{ delegation: "page", action: READS, holds: VERDICT.proved }]);
		expect(read(under("page"), without("owner")), "its parent").toEqual(unknown);
		expect(read(under("page"), without(ROOT)), "the root its parent rests on").toEqual(unknown);
		const unlinked = new Map([...without("owner"), ["page", { revoked: false, restsOn: [] }]]);
		expect(read(under("page"), unlinked), "a parent its signed document alone names, since a record leaves out a link its reader may not read").toEqual(unknown);
		expect(read(under("page"), holds(), false), "a page that may not read every delegation").toEqual(unknown);
		expect(read(under("page"), new Map([...without(ROOT), ["owner", { revoked: true, restsOn: [ROOT] }]])), "one revoked, beside one unread").toEqual([]);
	});

	it("is drawn as an edge from the delegation to the record, which states the action the record is read by", () => {
		const { quads, notes } = readerEdges(
			[
				{ delegation: "page", action: READS, holds: VERDICT.proved },
				{ delegation: "other", action: READS, holds: VERDICT.unknown },
			],
			NOTE,
			Access.private,
		);
		const predicate = LinkRelations.INVOCATION_TARGET.rel;
		expect(quads).toMatchObject([{ subject: "page", predicate, object: NOTE.id, objectType: NOTE_LABEL, namedGraph: CAPABILITY_LABEL }, { subject: "other" }]);
		expect(notes).toEqual(
			new Map([
				[edgeKey("page", predicate, NOTE.id), [allowsSaid(READS)]],
				[edgeKey("other", predicate, NOTE.id), [allowsSaid(READS, VERDICT.unknown)]],
			]),
		);
	});
});
