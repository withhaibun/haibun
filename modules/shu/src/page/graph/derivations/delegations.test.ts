/** What a graph states of the delegations it draws: what each narrowed of its parent, and which of them allow reading a record. */
import { describe, expect, it } from "vitest";
import {
	ACTION_CAVEAT,
	CAPABILITY_LABEL,
	DELEGATION_PURPOSE,
	EVERY_ACTION,
	NEVER_EXPIRES,
	readAction,
	ZCAP_ROOT_PREFIX,
	type TDelegation,
} from "@haibun/core/lib/domains/actions.js";
import { Access, LinkRelations, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { allowsSaid, narrowedSaid } from "../../../domains/guide.js";
import { allowingAt, narrowingNotes, readerEdges, readersAt, type TRestsOn } from "./delegations.js";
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

describe("what a delegation narrowed", () => {
	it("is on its edge to the capability it was made from, from its document, whose caveat narrows what it lists", () => {
		const page = under("page", { caveat: [{ type: ACTION_CAVEAT, action: [READS, WRITES] }], expires: ENDED });
		const notes = narrowingNotes([parentEdge("page", "owner"), parentEdge("owner", ROOT)], documentsOf(owner, page), instant);
		expect(notes.get(edgeKey("page", PARENT, "owner"))).toEqual([
			narrowedSaid("action", `${READS}, ${WRITES}`, EVERY_ACTION),
			narrowedSaid("expires", instant(ENDED), instant(ENDS)),
		]);
		expect(notes.get(edgeKey("owner", PARENT, ROOT)), "every action, passed on whole, isn't stated").toEqual([narrowedSaid("expires", instant(ENDS), NEVER_EXPIRES)]);
	});

	it("isn't stated on an edge that doesn't lead to its parent, for one it passes on whole, or for one whose document the page didn't read", () => {
		const elsewhere = { ...parentEdge("whole", "page"), predicate: LinkRelations.WAS_DERIVED_FROM.rel };
		expect(narrowingNotes([parentEdge("whole", "owner"), elsewhere, parentEdge("unread", "owner")], documentsOf(under("whole")), instant)).toEqual(new Map());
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
