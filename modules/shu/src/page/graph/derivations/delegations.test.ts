/** What a graph states of the delegations it draws: which no longer hold because of another, and which allow reading a record. */
import { describe, expect, it } from "vitest";
import { ACTION_CAVEAT, CAPABILITY_LABEL, DELEGATION_PURPOSE, readAction, ZCAP_ROOT_PREFIX, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { Access, CONVERSATION_LABEL, LinkRelations, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { allowsSaid } from "../../../domains/guide.js";
import { allowingAt, coveringRecords, readerEdges, readersAt, withdrawnBeneath, type TRestsOn } from "./delegations.js";
import { edgeKey } from "./focus-policy.js";

const SITE = "https://harbour.example";
const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(SITE)}`;
const [NOW, ENDS, ENDED] = [Date.parse("2050-01-01T00:00:00Z"), "2050-06-01T00:00:00Z", "2049-06-01T00:00:00Z"];
const [READS, WRITES] = [readAction(Access.confidential), "Note:post"];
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
	accessLevel: Access.confidential,
	timestamp: 1,
});
const link = (subject: string, predicate: string, object: string): TQuad => ({ ...parentEdge(subject, object), predicate, objectType: undefined });

describe("a delegation that no longer holds because of another", () => {
	const chain = [parentEdge("page", "owner"), parentEdge("turn", "page"), parentEdge("other", "owner")];

	it("is each that rests on a revoked one, through any number of links, and not the revoked one, whose own record states it", () => {
		expect([...withdrawnBeneath(chain)]).toEqual([]);
		expect([...withdrawnBeneath([...chain, link("page", LinkRelations.REVOKED.rel, ENDED)])]).toEqual(["turn"]);
		expect([...withdrawnBeneath([...chain, link("owner", LinkRelations.REVOKED.rel, ENDED)])]).toEqual(["page", "turn", "other"]);
	});

	it("is one that a revoked delegation bounded", () => {
		const bounded = { ...parentEdge("page", "approval"), predicate: LinkRelations.WAS_DERIVED_FROM.rel };
		expect([...withdrawnBeneath([...chain, bounded, link("approval", LinkRelations.REVOKED.rel, ENDED)])]).toEqual(["page", "turn"]);
	});
});

describe("who may read a record", () => {
	const holds = (...revoked: string[]): ReadonlyMap<string, TRestsOn> =>
		new Map([ROOT, "owner", "page"].map((id) => [id, { revoked: revoked.includes(id), restsOn: { page: ["owner"], owner: [ROOT] }[id] ?? [] }]));
	const read = (document: TDelegation, records = holds(), readsEvery = true) =>
		readersAt(allowingAt(documentsOf(document), { action: READS, targets: [target], now: NOW }), records, { action: READS, readsEvery });
	const reading = (document: TDelegation, records = holds()) => read(document, records).map(({ delegation }) => delegation);

	it("is the holder of each delegation that allows a read at the record's level at a target that covers the record", () => {
		expect(reading(under("page"))).toEqual(["page"]);
		expect(reading(under("page", { invocationTarget: target })), "one of the record alone").toEqual(["page"]);
		expect(reading(under("page", { invocationTarget: `${target}2` })), "one of another record").toEqual([]);
		expect(reading(under("page", { allowedAction: [readAction(Access.unrestricted)] })), "one that reads at a broader level alone").toEqual([]);
		expect(reading(under("page", { caveat: [{ type: ACTION_CAVEAT, action: [WRITES] }] })), "one whose caveat leaves the read out").toEqual([]);
	});

	it("is the holder of a delegation over a collection the record is in, over one that collection is in, and over what owns it, and not of one over another collection", async () => {
		const named = (id: string) => ({ label: CONVERSATION_LABEL, id });
		const above: Record<string, ReturnType<typeof named>[]> = { [NOTE.id]: [named("inner"), named("owner")], inner: [named("outer")], outer: [named("inner")] };
		const covering = await coveringRecords(NOTE, ({ id }) => Promise.resolve(above[id] ?? []));
		expect(covering).toEqual([NOTE, named("inner"), named("owner"), named("outer")]);
		const targets = covering.map(({ label, id }) => recordAddress(recordsAt(SITE), label, id));
		const over = (id: string) => under(id, { invocationTarget: recordAddress(recordsAt(SITE), CONVERSATION_LABEL, id) });
		const documents = documentsOf(...["inner", "outer", "owner", "another"].map(over));
		expect([...allowingAt(documents, { action: READS, targets, now: NOW }).keys()]).toEqual(["inner", "outer", "owner"]);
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
			Access.confidential,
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
