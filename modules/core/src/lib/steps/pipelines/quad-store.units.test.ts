/**
 * The in-memory store writes a unit in one operation: the records a node embeds under the edges its type declares `owns`, its
 * record and its edges, each checked before any is held, so a unit the store refuses isn't held in part. Each verb states its
 * intent: `create` refuses a record the store holds, `update` refuses a record that changed since its read, and `merge` applies
 * fields. It removes a record with what it owns, or one of its edges.
 */
import { describe, expect, it } from "vitest";
import { Access, BODY_LABEL, NOTE_LABEL, PRINCIPAL_LABEL, SEQ_PATH_LABEL, LinkRelations, noteDomainDefinition, AccessQuery } from "../../domains/resources.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { OUTSIDE_ACTIVITY_LABEL } from "../../domains/record-labels.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { ChangedSinceRead, referenceTo, WRITE_VERB, type TUnitWrite } from "../../records/domains/unit.js";
import { writeAll } from "../../records/pipelines/write-many.js";
import {
	heldByStoreLabel,
	newStoreChain,
	ownedByDifferentStoresRefusal,
	QuadStore,
	ROUTED_APART_ISSUE,
	ROUTED_AWAY_ISSUE,
	routedAwayRefusal,
	routedApartRefusal,
	unheldTargetRefusal,
} from "./quad-store.js";
import { EDGE_RANGE_ISSUE, embeddedTypeRefusal, unownedEmbeddingRefusal } from "../../records/derivations/unit-parts.js";
import { carriedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { WIDER_THAN_EDGE_TARGET } from "../../records/derivations/level-bounds.js";
import { declaredTypes, inTestStep, OPEN_TEST_LEVELS, storeDeclaring, storeOfDomains, TEST_LEVELS, WRITER_DEFINITIONS } from "../../test/declared-types.js";
import type { IQuadStore } from "../ports.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { errorDetail } from "../../domains/util.js";
import { edgeDeclarationsOf } from "../../records/derivations/edge-declarations.js";

const NOTE = "Note";
/** The time each Note a test writes is generated at. */
const AT = "2026-07-01T00:00:00.000Z";
/** Notes, each of which may reach other notes through `about`, one note through `in`, one note the store may not hold through
 *  `after`, and owns the notes it holds through `holds`. */
const NOTES = {
	[NOTE]: {
		edges: edgeDeclarationsOf({
			about: { range: NOTE },
			in: { range: NOTE, functional: true },
			after: { range: NOTE, functional: true, reference: true },
			holds: { range: NOTE, owns: true },
		}),
	},
};
const noteStore = (): QuadStore => storeDeclaring(NOTES);
/** Writes the notes `ids` names, which a test's edges reach. */
const notesHeld = async (store: QuadStore, ...ids: string[]) => {
	for (const id of ids) await store.merge({ "@type": NOTE, id, accessLevel: Access.confidential });
};
const edgesOf = async (store: QuadStore, label: string, id: string, rel: string) =>
	(await store.query({ subject: id, predicate: rel, namedGraph: label })).map(({ object, objectType }) => [object, objectType]);

describe("a unit the in-memory store writes", () => {
	it("holds the text of a content field as a Body its record owns, its record and its edge to the Body, and returns the id of its record", async () => {
		const store = storeOfDomains([noteDomainDefinition, bodyDomainDefinition], TEST_LEVELS);
		const id = await inTestStep("0.1", () =>
			store.create({ "@type": NOTE_LABEL, author: "did:example:a", generatedAtTime: AT, accessLevel: Access.confidential, body: "the note" }),
		);
		const edges = await edgesOf(store, NOTE_LABEL, id, LinkRelations.HAS_BODY.rel);
		expect(
			edges.map(([, label]) => label),
			"one Body",
		).toEqual([BODY_LABEL]);
		expect(await recordOf(store, BODY_LABEL, String(edges[0]?.[0]), AccessQuery.all), "the Body it owns").toMatchObject({
			content: "the note",
			mediaType: "text/markdown",
			accessLevel: Access.confidential,
		});
		expect(await recordOf(store, NOTE_LABEL, id, AccessQuery.all), "the record doesn't hold the text as a field").not.toHaveProperty("body");
	});

	it("refuses a note read more widely than the record it targets, and writes one read as narrowly or more narrowly", async () => {
		const store = storeOfDomains([noteDomainDefinition, bodyDomainDefinition], OPEN_TEST_LEVELS);
		const note = (body: string, accessLevel: AccessLevel, target?: string) => ({
			"@type": NOTE_LABEL,
			author: "did:example:a",
			generatedAtTime: AT,
			accessLevel,
			body,
			...(target === undefined ? {} : { [LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, target) }),
		});
		await inTestStep("0.1", async () => {
			const target = await store.create(note("the subject", Access.confidential));
			const narrow = await store.create(note("a confidential remark", Access.confidential, target));
			expect(await edgesOf(store, NOTE_LABEL, narrow, LinkRelations.TARGET.rel)).toEqual([[target, NOTE_LABEL]]);
			await expect(store.create(note("an unrestricted remark", Access.unrestricted, target))).rejects.toThrow(WIDER_THAN_EDGE_TARGET);
			await store.merge({ ...note("the subject", Access.disclosed), id: target });
			const wide = await store.create(note("an unrestricted remark", Access.unrestricted, target));
			expect(await edgesOf(store, NOTE_LABEL, wide, LinkRelations.TARGET.rel), "a disclosed record is read as an unrestricted one is").toEqual([[target, NOTE_LABEL]]);
		});
	});

	it("writes the edges of a node that names a record the store doesn't hold by its id alone, without the provenance of a record", async () => {
		const store = storeDeclaring(NOTES, TEST_LEVELS);
		const after = { after: referenceTo(NOTE, "n9") };
		expect(await store.merge({ accessLevel: Access.confidential, "@type": NOTE, "@id": "n0", ...after })).toBe("n0");
		expect(await edgesOf(store, NOTE, "n0", "after")).toEqual([["n9", NOTE]]);
		expect(await edgesOf(store, NOTE, "n0", LinkRelations.GENERATED_AT_TIME.rel), "a reference doesn't state a time of writing").toEqual([]);
		await store.merge({ accessLevel: Access.confidential, "@type": NOTE, id: "n0", title: "later" });
		expect(await recordOf(store, NOTE, "n0", AccessQuery.all), "a later write of the record holds its fields beside the edge").toMatchObject({ title: "later" });
		expect(await edgesOf(store, NOTE, "n0", "after")).toEqual([["n9", NOTE]]);
	});

	it("refuses a unit whose owned record its type's schema refuses, and doesn't hold the record that owns it", async () => {
		const store = storeOfDomains([noteDomainDefinition, bodyDomainDefinition], TEST_LEVELS);
		await expect(
			inTestStep("0.1", () =>
				store.create({
					accessLevel: Access.confidential,
					"@type": NOTE_LABEL,
					author: "did:example:a",
					generatedAtTime: AT,
					body: "the note",
					[LinkRelations.HAS_BODY.rel]: { id: "body-c1", content: 7 },
				}),
			),
		).rejects.toThrow();
		expect(await store.query({ namedGraph: NOTE_LABEL }), "the Note").toEqual([]);
	});

	it("refuses a record embedded under an edge its owner's type doesn't declare owns, and doesn't hold either record", async () => {
		const store = noteStore();
		await expect(
			store.create({ "@type": NOTE, id: "n1", about: { id: "n2", title: "embedded", accessLevel: Access.confidential }, accessLevel: Access.confidential }),
		).rejects.toThrow(unownedEmbeddingRefusal(NOTE, NOTE, "about"));
		expect(await store.query({ namedGraph: NOTE })).toEqual([]);
	});

	it("refuses a record embedded under an edge that doesn't reach its type, names the edge as the field to correct, and doesn't hold either record", async () => {
		const store = storeOfDomains([noteDomainDefinition, bodyDomainDefinition], TEST_LEVELS);
		const note = (body: string) => ({ "@type": NOTE_LABEL, author: "did:example:a", generatedAtTime: AT, accessLevel: Access.confidential, body });
		const refused = await inTestStep("0.1", () =>
			store.create({ ...note("holds"), [LinkRelations.HAS_BODY.rel]: note("held") }).then(
				() => undefined,
				(err: unknown) => err,
			),
		);
		expect(carriedRefusal(refused)).toEqual({
			refused: { cause: REFUSAL_CAUSE.invalid, field: LinkRelations.HAS_BODY.rel, issue: EDGE_RANGE_ISSUE },
			remedy: { do: REMEDY.edit, field: LinkRelations.HAS_BODY.rel },
		});
		expect(String(refused)).toContain(embeddedTypeRefusal(NOTE_LABEL, LinkRelations.HAS_BODY.rel, [BODY_LABEL], NOTE_LABEL));
		expect(await store.query({ namedGraph: NOTE_LABEL })).toEqual([]);
	});

	it("merges a node's fields over the fields the store holds, a null removing one, and keeps its edges", async () => {
		const store = noteStore();
		await store.merge({ "@type": NOTE, id: "n2", accessLevel: Access.confidential });
		await store.merge({ "@type": NOTE, id: "n1", title: "first", tag: "kept", about: referenceTo(NOTE, "n2"), accessLevel: Access.confidential });
		await store.merge({ "@type": NOTE, id: "n1", title: "second", accessLevel: Access.confidential });
		expect(await recordOf(store, NOTE, "n1", AccessQuery.all), "merged").toMatchObject({ title: "second", tag: "kept" });
		await store.merge({ "@type": NOTE, "@id": "n1", tag: null, accessLevel: Access.confidential });
		expect((await recordOf(store, NOTE, "n1", AccessQuery.all))?.tag).toBeUndefined();
		expect(await edgesOf(store, NOTE, "n1", "about")).toEqual([["n2", NOTE]]);
	});

	it("refuses an edge to a record the store doesn't hold, and keeps the record whose edge reaches one it holds", async () => {
		const store = noteStore();
		await expect(store.merge({ "@type": NOTE, id: "n1", about: referenceTo(NOTE, "absent"), accessLevel: Access.confidential })).rejects.toThrow(
			unheldTargetRefusal({ label: NOTE, id: "n1" }, "about", { label: NOTE, id: "absent" }),
		);
		expect(await store.query({ namedGraph: NOTE }), "a refused unit isn't held in part").toEqual([]);
		await notesHeld(store, "held");
		await store.merge({ "@type": NOTE, id: "n1", about: referenceTo(NOTE, "held"), accessLevel: Access.confidential });
		expect(await edgesOf(store, NOTE, "n1", "about")).toEqual([["held", NOTE]]);
	});

	it("refuses a functional edge to a record the store doesn't hold, and replaces a functional reference's target it doesn't hold", async () => {
		const store = noteStore();
		await expect(
			store.merge({ "@type": NOTE, id: "n1", in: referenceTo(NOTE, "absent"), accessLevel: Access.confidential }),
			"a held target, which the relation's one edge reaches",
		).rejects.toThrow(unheldTargetRefusal({ label: NOTE, id: "n1" }, "in", { label: NOTE, id: "absent" }));
		await store.merge({ "@type": NOTE, id: "n1", after: referenceTo(NOTE, "first"), accessLevel: Access.confidential });
		await store.merge({ "@type": NOTE, "@id": "n1", after: referenceTo(NOTE, "second"), accessLevel: Access.confidential });
		expect(await edgesOf(store, NOTE, "n1", "after"), "a reference, which replaces the relation's other edge").toEqual([["second", NOTE]]);
	});

	it("adds an edge beside the record's edges of a relation, and replaces its edge of a relation its type declares functional", async () => {
		const store = noteStore();
		await notesHeld(store, "a", "b");
		await store.merge({ "@type": NOTE, id: "n1", about: referenceTo(NOTE, "a"), in: referenceTo(NOTE, "a"), accessLevel: Access.confidential });
		await store.merge({ "@type": NOTE, "@id": "n1", about: referenceTo(NOTE, "b"), in: referenceTo(NOTE, "b"), accessLevel: Access.confidential });
		expect(await edgesOf(store, NOTE, "n1", "about"), "an edge beside one").toEqual([
			["a", NOTE],
			["b", NOTE],
		]);
		expect(await edgesOf(store, NOTE, "n1", "in"), "the one target").toEqual([["b", NOTE]]);
	});

	it("lets one of two creates of one record at once write it, and refuses the other", async () => {
		const store = noteStore();
		const outcomes = await Promise.allSettled(["first", "second"].map((title) => store.create({ "@type": NOTE, id: "n1", title, accessLevel: Access.confidential })));
		expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
		expect(outcomes.find((outcome) => outcome.status === "rejected")?.reason).toBeInstanceOf(ChangedSinceRead);
	});

	it("refuses an update from a version the record changed since, and writes one from the version it holds", async () => {
		const store = noteStore();
		await store.create({ "@type": NOTE, id: "n1", title: "first", accessLevel: Access.confidential });
		const read = await store.versionOf({ label: NOTE, id: "n1" });
		await store.merge({ "@type": NOTE, id: "n1", title: "changed by another writer", accessLevel: Access.confidential });
		await expect(store.update({ "@type": NOTE, id: "n1", title: "stale", accessLevel: Access.confidential }, read)).rejects.toThrow(ChangedSinceRead);
		expect((await recordOf(store, NOTE, "n1", AccessQuery.all))?.title).toBe("changed by another writer");
		await store.update({ "@type": NOTE, id: "n1", title: "current", accessLevel: Access.confidential }, await store.versionOf({ label: NOTE, id: "n1" }));
		expect((await recordOf(store, NOTE, "n1", AccessQuery.all))?.title).toBe("current");
	});

	it("writes a unit whose parts one backing store holds through that store, and refuses a unit whose parts different stores hold", async () => {
		const chain = newStoreChain();
		const store = new QuadStore(chain, undefined, () => declaredTypes(NOTES));
		const backing: IQuadStore = new QuadStore(newStoreChain(), undefined, () => declaredTypes(NOTES));
		await store.registerStore(backing, [NOTE]);
		await store.create({ "@type": NOTE, id: "n1", holds: { id: "n2", title: "part", accessLevel: Access.confidential }, accessLevel: Access.confidential });
		expect(await backing.get("n2", "title", NOTE), "the part is in the backing store").toBe("part");
		const OTHER = "Other";
		const spanning = new QuadStore(chain, undefined, () => declaredTypes({ ...NOTES, [OTHER]: { edges: edgeDeclarationsOf({ holds: { range: NOTE, owns: true } }) } }));
		await expect(
			spanning.create({ "@type": OTHER, id: "o1", holds: { id: "n3", title: "part", accessLevel: Access.confidential }, accessLevel: Access.confidential }),
		).rejects.toThrow(ownedByDifferentStoresRefusal({ label: OTHER, id: "o1" }, [heldByStoreLabel(NOTE, true), heldByStoreLabel(OTHER, false)]));
		expect(await backing.query({ subject: "n3" })).toEqual([]);
		await store.create({ "@type": NOTE, id: "n4", accessLevel: Access.confidential });
		await expect(spanning.create({ "@type": OTHER, id: "o1", holds: referenceTo(NOTE, "n4"), accessLevel: Access.confidential }), "a part stated by a reference").rejects.toThrow(
			ownedByDifferentStoresRefusal({ label: OTHER, id: "o1" }, [heldByStoreLabel(OTHER, false), heldByStoreLabel(NOTE, true)]),
		);
	});

	it("writes a record whose type was routed to another store since the write began to that store, and refuses one whose part was", async () => {
		const CASE = "Case";
		const types = () => declaredTypes({ [CASE]: { edges: edgeDeclarationsOf({ holds: { range: NOTE, owns: true } }) }, ...NOTES });
		const [store, backing] = [new QuadStore(newStoreChain(), undefined, types), new QuadStore(newStoreChain(), undefined, types)];
		await store.create({ "@type": NOTE, id: "n1", accessLevel: Access.confidential });
		const messageOf = (write: Promise<unknown>) => write.then(() => undefined, errorDetail);
		const begun = [
			store.create({ "@type": CASE, id: "k1", holds: referenceTo(NOTE, "n1"), accessLevel: Access.confidential }),
			store.create({ "@type": NOTE, id: "n2", title: "n2", accessLevel: Access.confidential }),
			writeAll(store, [{ verb: WRITE_VERB.merge, node: { "@type": NOTE, id: "n3", title: "n3", accessLevel: Access.confidential } }]),
		].map(messageOf);
		await store.registerStore(backing, [NOTE]);
		const spanning = ownedByDifferentStoresRefusal({ label: CASE, id: "k1" }, [heldByStoreLabel(CASE, false), heldByStoreLabel(NOTE, true)]);
		expect(await Promise.all(begun)).toEqual([spanning, undefined, undefined]);
		expect(await store.query({ subject: "k1" }), "the refused one isn't held").toEqual([]);
		for (const id of ["n2", "n3"]) expect(await backing.get(id, "title", NOTE), "the store that holds the type holds it").toBe(id);
	});

	it("keeps the route each type had where the store of a later route refuses a record", async () => {
		const APART = "Apart";
		const types = () => declaredTypes({ ...NOTES, [APART]: { edges: {} } });
		const [store, backing, refusing] = [0, 1, 2].map(() => new QuadStore(newStoreChain(), undefined, types)) as [QuadStore, QuadStore, QuadStore];
		await store.create({ "@type": APART, id: "a1", accessLevel: Access.confidential });
		await store.registerStore(backing, [NOTE]);
		await store.create({ "@type": NOTE, id: "n1", title: "kept", accessLevel: Access.confidential });
		refusing.merge = () => Promise.reject(new Error("refused"));
		await expect(store.registerStore(refusing, [NOTE, APART])).rejects.toThrow("refused");
		expect(await store.get("n1", "title", NOTE)).toBe("kept");
		expect(await store.query({ subject: "a1", namedGraph: APART })).not.toEqual([]);
	});

	it("routes a type with its parts and with each type that owns a held record of it, and refuses a route that leaves one of them in another store", async () => {
		const [CASE, CARD, APART] = ["Case", "Card", "Apart"];
		const owning = (range: string) => ({ edges: edgeDeclarationsOf({ holds: { range, owns: true } }) });
		const types = () => declaredTypes({ [CASE]: owning(CARD), [CARD]: owning(NOTE), ...NOTES, [APART]: { edges: {} } });
		const [store, backing] = [new QuadStore(newStoreChain(), undefined, types), new QuadStore(newStoreChain(), undefined, types)];
		await store.create({ "@type": CARD, id: "c1", holds: { id: "n1", title: "part", accessLevel: Access.confidential }, accessLevel: Access.confidential });
		for (const [routed, apart] of [
			[[NOTE], [CARD]],
			[[CASE], [CARD, NOTE]],
		] as const) {
			const refused = store.registerStore(backing, [...routed]);
			await expect(refused, routed.join()).rejects.toMatchObject({ ...fieldRefusal("types", ROUTED_APART_ISSUE), message: routedApartRefusal(routed, apart) });
		}
		expect([await store.get("n1", "title", NOTE), await backing.query({})], "a refused route moves nothing").toEqual(["part", []]);
		await store.registerStore(backing, [CARD, NOTE]);
		await store.registerStore(backing, [NOTE]);
		const beside = store.create({ "@type": CASE, id: "k1", holds: { id: "c2", accessLevel: Access.confidential }, accessLevel: Access.confidential });
		await expect(beside, "a record that would own one of another store").rejects.toThrow(
			ownedByDifferentStoresRefusal({ label: CASE, id: "k1" }, [heldByStoreLabel(CARD, true), heldByStoreLabel(CASE, false)]),
		);
		await expect(store.registerStore(new QuadStore(newStoreChain(), undefined, types), [NOTE]), "a part whose owner another store holds").rejects.toMatchObject(
			fieldRefusal("types", ROUTED_APART_ISSUE),
		);
		await store.registerStore(new QuadStore(newStoreChain(), undefined, types), [APART]);
		expect(await backing.get("n1", "title", NOTE)).toBe("part");
	});

	it("refuses to route a type that this instance alone writes to a store another instance serves, and routes it to one of its own", async () => {
		const [store, backing] = [0, 1].map(() => storeOfDomains([...WRITER_DEFINITIONS], TEST_LEVELS)) as [QuadStore, QuadStore];
		const served: IQuadStore = Object.assign(Object.create(backing) as QuadStore, { isRemote: true });
		for (const label of [SEQ_PATH_LABEL, OUTSIDE_ACTIVITY_LABEL])
			await expect(store.registerStore(served, [PRINCIPAL_LABEL, label]), label).rejects.toMatchObject({
				...fieldRefusal("types", ROUTED_AWAY_ISSUE),
				message: routedAwayRefusal([label]),
			});
		await store.registerStore(served, [PRINCIPAL_LABEL]);
		await store.registerStore(backing, [SEQ_PATH_LABEL]);
	});

	it("writes each consecutive run of a batch's units one backing store holds through one call of that store's writeMany, in their order", async () => {
		const OWN = "Own";
		const types = () => declaredTypes({ ...NOTES, [OWN]: { edges: {} } });
		const store = new QuadStore(newStoreChain(), undefined, types);
		const backing = new QuadStore(newStoreChain(), undefined, types);
		const batches: string[][] = [];
		const counted: IQuadStore = Object.assign(Object.create(backing) as QuadStore, {
			writeMany: (units: readonly TUnitWrite[]) => {
				batches.push(units.map(({ node }) => String(node.id)));
				return backing.writeMany(units);
			},
		});
		await store.registerStore(counted, [NOTE]);
		const note = (id: string): TUnitWrite => ({ verb: WRITE_VERB.create, node: { "@type": NOTE, id, title: id, accessLevel: Access.confidential } });
		const written = await store.writeMany([
			note("n1"),
			note("n2"),
			{ verb: WRITE_VERB.create, node: { "@type": OWN, id: "o1", accessLevel: Access.confidential } },
			note("n3"),
			{ verb: WRITE_VERB.create, node: { "@type": NOTE, id: "n4", in: referenceTo(NOTE, "n9"), accessLevel: Access.confidential } },
		]);
		expect(batches, "the notes before and after this store's own unit, each run in one call").toEqual([
			["n1", "n2"],
			["n3", "n4"],
		]);
		expect(written.map((outcome) => ("refused" in outcome ? "refused" : outcome.id))).toEqual(["n1", "n2", "o1", "n3", "refused"]);
		expect(await store.get("o1", "id", OWN), "this store's own unit is in its own layer").toBeDefined();
		expect(await backing.get("n3", "title", NOTE)).toBe("n3");
	});
});

describe("the store's write port", () => {
	it("doesn't type-check a write that doesn't state its verb", () => {
		const store: IQuadStore = noteStore();
		// @ts-expect-error a store writes through create, update or merge, so each write states its intent
		expect(store.write).toBeUndefined();
	});
});

describe("a removal from the in-memory store", () => {
	it("removes one edge and keeps the record, and removes the record with each record it owns", async () => {
		const store = noteStore();
		await notesHeld(store, "a", "b");
		await store.create({
			"@type": NOTE,
			id: "n1",
			title: "first",
			accessLevel: Access.confidential,
			about: [referenceTo(NOTE, "a"), referenceTo(NOTE, "b")],
			holds: { id: "n2", title: "owned", accessLevel: Access.confidential, holds: { id: "n3", title: "owned in turn", accessLevel: Access.confidential } },
		});
		await store.remove({ label: NOTE, id: "n1", edge: { rel: "about", to: { label: NOTE, id: "a" } } });
		expect(await edgesOf(store, NOTE, "n1", "about")).toEqual([["b", NOTE]]);
		await store.remove({ label: NOTE, id: "n1" });
		expect([...new Set((await store.query({ namedGraph: NOTE })).map(({ subject }) => subject))].sort(), "the record and what it owns, transitively").toEqual(["a", "b"]);
	});
});
