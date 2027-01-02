import { derivedId, derivedIdMismatchRefusal, identityMissingRefusal, identityMissingWriteRefusal } from "./record-id.js";
import { identitySaid, ITSELF, MADE_HERE } from "../../domains/record-identity.js";
import { JSON_VALUES } from "../../test/json-values.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { keptLevel, referenceSaid, referenceTo, WRITE_VERB, type TKeptLevel } from "../domains/unit.js";
import { EDGE_TARGET, edgeDeclarationsOf, type TPartDeclaration } from "./edge-declarations.js";
import { Access, LinkRelations, RESOURCE_LABEL, SEQ_PATH_LABEL, type AccessLevel, type TRecordIdentity } from "../../domains/resources.js";
import {
	changedFields,
	copiedUnit,
	edgeFieldOf,
	edgeNamedAsTextRefusal,
	edgesAsNode,
	embeddedTypeRefusal,
	literalsWithRecordsRefusal,
	namedByFieldRefusal,
	partDeclarationOf,
	referenceNotTypedRefusal,
	undeclaredEdgeRefusal,
	undeclaredKeyRefusal,
	unownedEmbeddingRefusal,
	unitParts,
	type TStatedUnit,
} from "./unit-parts.js";
import { contentAddress, contentHash } from "../../domains/content-address.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { refusalOf } from "../../test/refusals.js";
import { runEngineCopy, WRITER_STATED_ISSUE } from "../domains/engine-writes.js";
import { provenanceBy } from "./provenance.js";
import { leveledUnit, SERVED_LEVELS } from "./write-levels.js";

const MESSAGE = "Message";
const PERSON = "Person";
const BODY = "Body";
const FOLDER = "Folder";

const declarations: Record<string, TPartDeclaration> = {
	[MESSAGE]: partDeclarationOf({
		id: "id",
		identity: MADE_HERE,
		schema: z.object({ id: z.string(), subject: z.string(), from: z.string().optional(), to: z.array(z.string()).optional() }),
		edges: edgeDeclarationsOf({
			from: { range: PERSON },
			to: { range: PERSON },
			hasBody: { range: BODY, owns: true },
			folder: { range: FOLDER, functional: true },
			repliesTo: { range: MESSAGE, reference: true },
			thread: { range: MESSAGE, reference: true, functional: true },
		}),
	}),
	[BODY]: partDeclarationOf({ id: "id", identity: MADE_HERE, schema: z.object({ id: z.string(), content: z.string() }), edges: {} }),
};
const declarationOf = (label: string) => declarations[label];

describe("the parts of a unit", () => {
	it("writes what a record owns before the record, with each edge's target as its type declares it", () => {
		const unit = unitParts(
			WRITE_VERB.create,
			{
				accessLevel: Access.confidential,
				"@type": MESSAGE,
				id: "m1",
				subject: "a message",
				hasBody: { id: "b1", content: "the text", accessLevel: Access.confidential },
				folder: referenceTo(FOLDER, "inbox"),
				repliesTo: referenceTo(MESSAGE, "m0"),
				thread: referenceTo(MESSAGE, "t0"),
				from: referenceTo(PERSON, "alice"),
			},
			undefined,
			declarationOf,
			undefined,
		);
		expect(unit.version, "a create states that the store doesn't hold the record").toBeNull();
		expect(unit.parts.map(({ label, id }) => `${label} ${id}`)).toEqual([`${BODY} b1`, `${MESSAGE} m1`]);
		expect(
			unit.parts.at(-1)?.edges.map(({ rel, id, target, replaces }) => [rel, id, target, replaces]),
			"whether a target is held and whether an edge replaces the relation's other edges are declared apart",
		).toEqual([
			["hasBody", "b1", EDGE_TARGET.held, false],
			["folder", "inbox", EDGE_TARGET.held, true],
			["repliesTo", "m0", EDGE_TARGET.reference, false],
			["thread", "t0", EDGE_TARGET.reference, true],
			["from", "alice", EDGE_TARGET.held, false],
		]);
	});

	it("writes each record a copy names as one the store may not hold, and the record it embeds as one the unit writes", () => {
		const message = {
			accessLevel: Access.confidential,
			"@type": MESSAGE,
			id: "m1",
			subject: "a message",
			hasBody: { id: "b1", content: "the text", accessLevel: Access.confidential },
			folder: referenceTo(FOLDER, "inbox"),
			from: "alice",
		};
		const targetsOf = ({ parts }: TStatedUnit) => parts.at(-1)?.edges.map(({ rel, target, replaces }) => [rel, target, replaces]);
		const unit = unitParts(WRITE_VERB.merge, message, undefined, declarationOf, undefined);
		const { held, reference } = EDGE_TARGET;
		expect(targetsOf(unit)).toEqual([
			["hasBody", held, false],
			["folder", held, true],
			["from", held, true],
		]);
		expect(targetsOf(copiedUnit(unit))).toEqual([
			["hasBody", held, false],
			["folder", reference, true],
			["from", reference, true],
		]);
	});

	it("holds a field's literals beside its edge's records under one key, as a list where the schema's field is a list", () => {
		const unit = unitParts(
			WRITE_VERB.merge,
			{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m2", subject: "two", from: ["alice", referenceTo(PERSON, "alice")], to: ["bob", referenceTo(PERSON, "carol")] },
			undefined,
			declarationOf,
			undefined,
		);
		const [part] = unit.parts;
		expect(part?.fields).toEqual({ accessLevel: Access.confidential, id: "m2", subject: "two", from: "alice", to: ["bob"] });
		expect(
			part?.edges.map(({ rel, id }) => `${rel} ${id}`),
			"a field and a reference that name one target write one edge",
		).toEqual(["from alice", "to bob", "to carol"]);
		expect(unit.version, "a merge doesn't depend on a read").toBeUndefined();
	});

	it("writes the edge to the record each id of an edge field names, as its declaration states the edge", () => {
		const [part] = unitParts(
			WRITE_VERB.create,
			{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m8", subject: "eight", from: "alice", to: ["bob", "carol"] },
			undefined,
			declarationOf,
			undefined,
		).parts;
		expect(part?.fields).toEqual({ accessLevel: Access.confidential, id: "m8", subject: "eight", from: "alice", to: ["bob", "carol"] });
		expect(part?.edges.map(({ rel, label, id, target }) => `${rel} ${label} ${id} ${target}`)).toEqual([
			`from ${PERSON} alice ${EDGE_TARGET.held}`,
			`to ${PERSON} bob ${EDGE_TARGET.held}`,
			`to ${PERSON} carol ${EDGE_TARGET.held}`,
		]);
		expect(() =>
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": MESSAGE, id: "m9", subject: "nine", from: 7 }, undefined, declarationOf, undefined),
		).toThrow(namedByFieldRefusal(MESSAGE, "from", [PERSON], 7));
	});

	it("doesn't write a field or an edge for an empty list under an edge, and writes an empty field where the schema's field is a list", () => {
		const [part] = unitParts(
			WRITE_VERB.merge,
			{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m3", subject: "three", repliesTo: [], to: [] },
			undefined,
			declarationOf,
			undefined,
		).parts;
		expect(part?.fields).toEqual({ accessLevel: Access.confidential, id: "m3", subject: "three", to: [] });
		expect(part?.edges).toEqual([]);
	});

	it("refuses several literals for a field of one value, and literals beside records where the schema doesn't hold the field", () => {
		expect(() =>
			unitParts(
				WRITE_VERB.merge,
				{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m3", from: ["a", "b", referenceTo(PERSON, "alice")] },
				undefined,
				declarationOf,
				undefined,
			),
		).toThrow(literalsWithRecordsRefusal(MESSAGE, "from", 2));
		expect(() =>
			unitParts(
				WRITE_VERB.merge,
				{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m3", folder: ["inbox", referenceTo(FOLDER, "inbox")] },
				undefined,
				declarationOf,
				undefined,
			),
		).toThrow(literalsWithRecordsRefusal(MESSAGE, "folder", 1));
	});

	it("refuses a record embedded under an edge its type doesn't declare owns, and an edge the type doesn't declare", () => {
		expect(() =>
			unitParts(
				WRITE_VERB.merge,
				{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m4", from: { "@type": PERSON, id: "alice", name: "Alice" } },
				undefined,
				declarationOf,
				undefined,
			),
		).toThrow(unownedEmbeddingRefusal(PERSON, MESSAGE, "from"));
		expect(() =>
			unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": MESSAGE, id: "m4", wroteBy: referenceTo(PERSON, "alice") }, undefined, declarationOf, undefined),
		).toThrow(undeclaredEdgeRefusal(MESSAGE, "wroteBy"));
	});

	it.each(JSON_VALUES.map((value) => [value]))("writes %j as the value of a field that holds any JSON, and no edge", (value) => {
		const kept = partDeclarationOf({ id: "id", identity: MADE_HERE, schema: z.object({ id: z.string(), value: z.unknown() }), edges: {}, json: new Set(["value"]) });
		const { parts } = unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": MESSAGE, id: "m5", value }, undefined, () => kept, undefined);
		expect(parts.map(({ fields, edges }) => ({ value: fields.value, edges }))).toEqual([{ value, edges: [] }]);
	});

	it.each([WRITE_VERB.create, WRITE_VERB.merge, WRITE_VERB.update])(
		"refuses in a %s a key that the type declares neither as a field nor as an edge, in a record and in one it owns",
		(verb) => {
			const stating = (node: Record<string, unknown>) => () =>
				unitParts(verb, { accessLevel: Access.confidential, "@type": MESSAGE, id: "m4", ...node }, verb === WRITE_VERB.update ? "1" : undefined, declarationOf, undefined);
			for (const [key, value] of [
				["subjct", "rye"],
				["_subject", "rye"],
				["subjct", null],
				["constructor", "rye"],
				["@context", "https://example.org/context"],
			] as const)
				expect(stating({ subject: "rye", [key]: value }), key).toThrow(undeclaredKeyRefusal(MESSAGE, key).message);
			expect(stating({ hasBody: { id: "b1", content: "rye", contnt: "rye", accessLevel: Access.confidential } }), "a record it owns").toThrow(
				undeclaredKeyRefusal(BODY, "contnt").message,
			);
		},
	);

	it("writes a record that states no level for where it isn't held at its owner's, where a merge that keeps the owner's level embeds it", () => {
		const embedding = (accessLevel: AccessLevel | TKeptLevel, ofBody: AccessLevel | TKeptLevel) =>
			unitParts(
				WRITE_VERB.merge,
				{ accessLevel, "@type": MESSAGE, id: "m4", hasBody: { "@type": BODY, id: "b1", content: "the text", accessLevel: ofBody } },
				undefined,
				declarationOf,
				undefined,
			).parts.map(({ fields }) => fields.accessLevel);
		const kept = { ...keptLevel(), of: { label: MESSAGE, id: "m4" } };
		expect(embedding(keptLevel(), keptLevel())).toEqual([kept, kept]);
		expect(embedding(keptLevel(), keptLevel(Access.confidential)), "a level for where it isn't held").toEqual([
			{ ...keptLevel(Access.confidential), of: { label: BODY, id: "b1" } },
			kept,
		]);
		expect(embedding(keptLevel(), Access.confidential), "a level the embedded record states").toEqual([Access.confidential, kept]);
		expect(embedding(Access.confidential, keptLevel()), "an owner that states its level").toEqual([{ ...kept, of: { label: BODY, id: "b1" } }, Access.confidential]);
	});

	it("refuses a record embedded under an edge that doesn't reach its type, and writes one whose type the edge reaches or whose edge reaches any type", () => {
		const embedding = (hasBody: Record<string, unknown>) =>
			unitParts(
				WRITE_VERB.merge,
				{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m4", hasBody: { accessLevel: Access.confidential, ...hasBody } },
				undefined,
				declarationOf,
				undefined,
			);
		expect(() => embedding({ "@type": FOLDER, id: "inbox" })).toThrow(embeddedTypeRefusal(MESSAGE, "hasBody", [BODY], FOLDER));
		expect(embedding({ "@type": BODY, id: "b1", content: "the text" }).parts.map(({ label }) => label)).toEqual([BODY, MESSAGE]);
		const open = partDeclarationOf({ id: "id", identity: MADE_HERE, schema: undefined, edges: edgeDeclarationsOf({ holds: { range: RESOURCE_LABEL, owns: true } }) });
		const held = unitParts(
			WRITE_VERB.merge,
			{ accessLevel: Access.confidential, "@type": "Shelf", id: "s1", holds: { "@type": FOLDER, id: "inbox", accessLevel: Access.confidential } },
			undefined,
			() => open,
			undefined,
		);
		expect(held.parts.map(({ label }) => label)).toEqual([FOLDER, "Shelf"]);
	});

	it("refuses a target named by text under an edge the type's schema has no field for, which no reader would follow, and takes a null, which removes it", () => {
		const writing = (folder: unknown) => unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": MESSAGE, id: "m5", folder }, undefined, declarationOf, undefined);
		expect(() => writing("inbox")).toThrow(edgeNamedAsTextRefusal(MESSAGE, "folder", [FOLDER], "inbox"));
		expect(() => writing("inbox"), "with the reference to send in its place").toThrow(JSON.stringify(referenceTo(FOLDER, "inbox")));
		expect(() => writing(null)).not.toThrow();
	});

	it("refuses a reference that isn't a typed CURIE, that states its type beside its id, or that names a type its edge doesn't reach", () => {
		const writing = (from: unknown) => () =>
			unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": MESSAGE, id: "m6", from }, undefined, declarationOf, undefined);
		expect(writing({ "@id": "alice" })).toThrow(referenceNotTypedRefusal(MESSAGE, "from", [PERSON], "alice"));
		const address = { persistedAs: PERSON, id: "alice" };
		expect(writing(address), "an address as a step returns it").toThrow(referenceNotTypedRefusal(MESSAGE, "from", [PERSON], address));
		expect(referenceSaid([PERSON], address)).toBe(JSON.stringify(referenceTo(PERSON, "alice")));
		expect(referenceSaid([PERSON, FOLDER], "alice"), "a text that doesn't say which of two types it names").toContain(" or ");
		expect(writing({ "@type": PERSON, "@id": "alice" })).toThrow(unownedEmbeddingRefusal(PERSON, MESSAGE, "from"));
		expect(writing(referenceTo(FOLDER, "alice"))).toThrow(referenceNotTypedRefusal(MESSAGE, "from", [PERSON], `${FOLDER}:alice`));
	});

	it("reads an id that holds colons after the type's prefix", () => {
		const [part] = unitParts(
			WRITE_VERB.merge,
			{ accessLevel: Access.confidential, "@type": MESSAGE, id: "m7", from: referenceTo(PERSON, "did:example:a") },
			undefined,
			declarationOf,
			undefined,
		).parts;
		expect(part?.edges.map(({ label, id }) => `${label} ${id}`)).toEqual([`${PERSON} did:example:a`]);
	});

	it("states the version an update read", () => {
		expect(unitParts(WRITE_VERB.update, { accessLevel: Access.confidential, "@type": MESSAGE, "@id": "m5", subject: "again" }, "7", declarationOf, undefined).version).toBe("7");
	});
});

describe("a text a type indexes by its digest", () => {
	it("is written with its digest, and a part that doesn't state the text doesn't state a digest", () => {
		const declared = partDeclarationOf({
			id: "id",
			identity: MADE_HERE,
			schema: z.object({ id: z.string(), line: z.string(), other: z.number().optional() }),
			edges: {},
			digests: { line: "lineDigest" },
		});
		const written = unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": "Step", id: "s1", line: "passes" }, undefined, () => declared, undefined);
		expect(written.parts[0]?.fields).toEqual({ accessLevel: Access.confidential, id: "s1", line: "passes", lineDigest: contentHash("passes") });
		expect(unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": "Step", id: "s1", other: 1 }, undefined, () => declared, undefined).parts[0]?.fields).toEqual({
			accessLevel: Access.confidential,
			id: "s1",
			other: 1,
		});
	});
});

describe("a record that its fields identify", () => {
	const keyed = (...identity: TRecordIdentity) =>
		partDeclarationOf({ id: "id", identity, schema: z.object({ id: z.string(), email: z.string(), name: z.string(), updated: z.string().optional() }), edges: {} });
	const byMailbox = keyed({ named: "email", by: ITSELF });
	const byContent = keyed({ key: ["name", "email"] });
	const byMailboxOrName = keyed({ named: "email", by: ITSELF }, { key: ["name"] });

	it("is identified by the value of its field that is its own source, or the content address of its key's values", () => {
		expect(
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, email: "a@example.com", name: "A" }, undefined, () => byMailbox, undefined).record.id,
		).toBe("a@example.com");
		const addressed = unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, email: "a@example.com", name: "A" }, undefined, () => byContent, undefined)
			.record.id;
		expect(addressed).toBe(contentAddress(PERSON, ["A", "a@example.com"]));
		expect(addressed).toMatch(/^ni:\/\/\/sha-256;[\w-]{43}$/);
		expect(
			unitParts(
				WRITE_VERB.merge,
				{ accessLevel: Access.confidential, "@type": PERSON, id: "a@example.com", email: "a@example.com", name: "A" },
				undefined,
				() => byMailbox,
				undefined,
			).record.id,
		).toBe("a@example.com");
	});

	it("is identified by the one record its edge that is its own source names, stated as a reference or as a list of it", () => {
		const byMailboxEdge = partDeclarationOf({
			id: "id",
			identity: [{ named: "mailbox", by: ITSELF }],
			schema: z.object({ id: z.string() }),
			edges: edgeDeclarationsOf({ mailbox: { range: MESSAGE, reference: true } }),
		});
		const id = (mailbox: unknown) =>
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, mailbox }, undefined, () => byMailboxEdge, undefined).record.id;
		expect(id([referenceTo(MESSAGE, "m1")])).toBe(id(referenceTo(MESSAGE, "m1")));
	});

	it("keeps the id it was written under where it is created with the time of an edit, which changed a field its key reads, and a merge can't state one", () => {
		const edited = { accessLevel: Access.confidential, "@type": PERSON, id: "held", email: "a@example.com", name: "B", updated: "2026-12-25T08:00:00.000Z" };
		const by = (verb: typeof WRITE_VERB.create | typeof WRITE_VERB.merge, type: TPartDeclaration) => unitParts(verb, edited, undefined, () => type, undefined).record.id;
		expect(by(WRITE_VERB.create, { ...byContent, keepsRevisions: true })).toBe("held");
		const refusal = derivedIdMismatchRefusal(PERSON, identitySaid([{ key: ["name", "email"] }]), contentAddress(PERSON, ["B", "a@example.com"]), "held");
		expect(() => by(WRITE_VERB.merge, { ...byContent, keepsRevisions: true })).toThrow(refusal);
		expect(() => by(WRITE_VERB.create, byContent), "a type whose records aren't edited").toThrow(refusal);
	});

	it("is identified by the first key whose fields it states", () => {
		expect(
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, email: "a@example.com", name: "A" }, undefined, () => byMailboxOrName, undefined).record.id,
		).toBe("a@example.com");
		expect(unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, name: "A" }, undefined, () => byMailboxOrName, undefined).record.id).toBe(
			contentAddress(PERSON, ["A"]),
		);
	});

	it("is identified within the record its key's edge names, by that record's type and id", () => {
		const bySource = partDeclarationOf({
			id: "id",
			identity: [{ key: ["wasDerivedFrom", "name"] }],
			schema: z.object({ id: z.string(), name: z.string() }),
			edges: edgeDeclarationsOf({ wasDerivedFrom: { range: [MESSAGE, BODY], reference: true } }),
		});
		const named = (source: ReturnType<typeof referenceTo>) =>
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, name: "A", wasDerivedFrom: source }, undefined, () => bySource, undefined).record.id;
		expect(named(referenceTo(MESSAGE, "m1"))).toBe(contentAddress(PERSON, [`${MESSAGE}:m1`, "A"]));
		expect(named([referenceTo(MESSAGE, "m1")] as unknown as ReturnType<typeof referenceTo>), "a list of the one target, as a read states it").toBe(
			named(referenceTo(MESSAGE, "m1")),
		);
		expect(named(referenceTo(MESSAGE, "m2")), "a name in another record names another Person").not.toBe(named(referenceTo(MESSAGE, "m1")));
		expect(named(referenceTo(BODY, "m1")), "a record of another type with the same id is another record").not.toBe(named(referenceTo(MESSAGE, "m1")));
	});

	it("is identified by the step in progress where its key reads the step that generated it, as the store's provenance states it", () => {
		const byStep = partDeclarationOf({ id: "id", identity: [{ key: ["wasGeneratedBy", "name"] }], schema: z.object({ id: z.string(), name: z.string() }), edges: {} });
		const written = (step: string | undefined) =>
			unitParts(
				WRITE_VERB.create,
				{ accessLevel: Access.confidential, "@type": PERSON, name: "A" },
				undefined,
				() => byStep,
				step === undefined ? undefined : provenanceBy(() => step),
			).record.id;
		expect(written("feature.0.1")).toBe(contentAddress(PERSON, [`${SEQ_PATH_LABEL}:feature.0.1`, "A"]));
		expect(written("feature.0.2"), "a record another step writes is another record").not.toBe(written("feature.0.1"));
		const stated = () =>
			unitParts(
				WRITE_VERB.create,
				{ accessLevel: Access.confidential, "@type": PERSON, name: "A", wasGeneratedBy: referenceTo(SEQ_PATH_LABEL, "feature.0.1") },
				undefined,
				() => byStep,
				provenanceBy(() => "feature.0.2"),
			);
		expect(runEngineCopy(stated).record.id, "a copy of a record that states its step is identified by that step").toBe(written("feature.0.1"));
		expect(refusalOf(stated), "a caller doesn't choose the step its record is identified by").toEqual(fieldRefusal("wasGeneratedBy", WRITER_STATED_ISSUE));
		expect(() => written(undefined), "in a store that states no provenance").toThrow(
			identityMissingWriteRefusal(PERSON, identitySaid([{ key: ["wasGeneratedBy", "name"] }]), "create"),
		);
		const updated = unitParts(
			WRITE_VERB.update,
			{ accessLevel: Access.confidential, "@type": PERSON, id: written("feature.0.1"), name: "B" },
			undefined,
			() => byStep,
			provenanceBy(() => "feature.0.2"),
		);
		expect(updated.record.id, "an update in a later step names the held record, since the store states its step on the first write").toBe(written("feature.0.1"));
	});

	it("refuses an id its writer states that the key doesn't derive, and a create or a merge of fields without the key", () => {
		expect(() =>
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, id: "peer", email: "a@example.com", name: "A" }, undefined, () => byMailbox, undefined),
		).toThrow(derivedIdMismatchRefusal(PERSON, "email", "a@example.com", "peer"));
		expect(() => unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, id: "peer", name: "A" }, undefined, () => byMailbox, undefined)).toThrow(
			identityMissingWriteRefusal(PERSON, "email", "create"),
		);
		expect(() => unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": PERSON, "@id": "peer", name: "A" }, undefined, () => byMailbox, undefined)).toThrow(
			identityMissingWriteRefusal(PERSON, "email", "merge"),
		);
	});

	it("is identified by the same content address where a key's field states a time as a Date or as its ISO text", () => {
		const byTime = partDeclarationOf({ id: "id", identity: [{ key: ["name", "at"] }], schema: z.object({ id: z.string(), name: z.string(), at: z.coerce.date() }), edges: {} });
		const at = new Date("2026-11-13T12:00:00.000Z");
		const written = (stated: unknown) =>
			unitParts(WRITE_VERB.create, { accessLevel: Access.confidential, "@type": PERSON, name: "A", at: stated }, undefined, () => byTime, undefined).record.id;
		expect(written(at)).toBe(written(at.toISOString()));
		expect(written(new Date(at.getTime() + 1)), "a record of another time is another record").not.toBe(written(at));
	});

	it("is named before its write by the id its identity gives, and a writer that doesn't state a key's fields is refused", () => {
		expect(derivedId(PERSON, [{ key: ["name"] }], { name: "A" })).toBe(contentAddress(PERSON, ["A"]));
		expect(() => derivedId(PERSON, [{ key: ["name"] }], { email: "a@example.com" })).toThrow(identityMissingRefusal(PERSON, "name"));
	});

	it("names a held record by its id in an update, or in a write of its edges alone", () => {
		expect(unitParts(WRITE_VERB.update, { accessLevel: Access.confidential, "@type": PERSON, "@id": "a@example.com", name: "B" }, "1", () => byMailbox, undefined).record.id).toBe(
			"a@example.com",
		);
		expect(unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": PERSON, "@id": "a@example.com" }, undefined, () => byMailbox, undefined).record.id).toBe(
			"a@example.com",
		);
		const mentioning = { "@type": PERSON, "@id": "a@example.com", accessLevel: Access.confidential, mentions: referenceTo(MESSAGE, "m1") };
		expect(unitParts(WRITE_VERB.merge, mentioning, undefined, () => byMailbox, undefined).record.id, "and in a write of a vocabulary edge alone").toBe("a@example.com");
		const leveled = { "@type": PERSON, "@id": "a@example.com", [LinkRelations.ACCESS_LEVEL.rel]: Access.unrestricted };
		expect(unitParts(WRITE_VERB.merge, leveled, undefined, () => byMailbox, undefined).record.id, "and in a reference that states its level").toBe("a@example.com");
	});
});

describe("a part's changed fields", () => {
	it("are the fields whose values differ from what the store holds, and a null where the store holds a value", () => {
		const kept = partDeclarationOf({
			id: "id",
			identity: MADE_HERE,
			schema: z.object({ id: z.string(), content: z.string(), stale: z.string().optional(), kept: z.number() }),
			edges: {},
		});
		const stated = unitParts(
			WRITE_VERB.merge,
			{ accessLevel: Access.confidential, "@type": BODY, id: "b2", content: "new", stale: null, kept: 1 },
			undefined,
			() => kept,
			undefined,
		);
		const [part] = leveledUnit(stated, SERVED_LEVELS, () => undefined).parts;
		if (part === undefined) throw new Error("the unit holds its record's part");
		expect(changedFields(part, { id: "b2", accessLevel: Access.confidential, content: "old", stale: "x", kept: 1 }, "id")).toEqual(["content", "stale"]);
		expect(changedFields(part, undefined, "id"), "every stated field of a record the store doesn't hold, its level included").toEqual(["accessLevel", "content", "kept"]);
		const listed = { ...part, fields: { ...part.fields, content: ["old"], stale: ["x", "y"] } };
		expect(
			changedFields(listed, { accessLevel: Access.confidential, content: "old", stale: "x", kept: [1] }, "id"),
			"a list of one value is that value, as an id reads it",
		).toEqual(["stale"]);
	});
});

describe("edges as a node states them", () => {
	it("are the references to each relation's targets, by relation", () => {
		expect(
			edgesAsNode([
				{ rel: "to", label: PERSON, id: "a" },
				{ rel: "to", label: PERSON, id: "b" },
				{ rel: "folder", label: FOLDER, id: "inbox" },
			]),
		).toEqual({ to: [referenceTo(PERSON, "a"), referenceTo(PERSON, "b")], folder: [referenceTo(FOLDER, "inbox")] });
	});
});

describe("a literal under a declared field of an open-range edge", () => {
	const open = partDeclarationOf({
		id: "id",
		identity: MADE_HERE,
		schema: z.object({ id: z.string(), audience: z.string().optional(), addressedTo: z.array(z.string()).optional() }),
		edges: edgeDeclarationsOf({ audience: { range: RESOURCE_LABEL, reference: true }, addressedTo: { range: RESOURCE_LABEL, reference: true } }),
	});
	const partOf = (node: Record<string, unknown>) =>
		unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": "Open", id: "o1", ...node }, undefined, () => open, undefined).parts[0];

	it("is an IRI that the field keeps as its value, a string or a list as the schema declares it, and writes no edge", () => {
		expect(partOf({ audience: "did:key:z6Mk" })).toMatchObject({ fields: { audience: "did:key:z6Mk" }, edges: [] });
		expect(partOf({ addressedTo: ["https://a.example/x", "https://a.example/y"] })).toMatchObject({
			fields: { addressedTo: ["https://a.example/x", "https://a.example/y"] },
			edges: [],
		});
		expect(edgeFieldOf(open, "audience"), "an open-range edge's field isn't an edge field").toBeUndefined();
	});

	it("is still the id of a record where the edge's range is one type", () => {
		const closed = partDeclarationOf({
			id: "id",
			identity: MADE_HERE,
			schema: z.object({ id: z.string(), from: z.string().optional() }),
			edges: edgeDeclarationsOf({ from: { range: PERSON } }),
		});
		expect(unitParts(WRITE_VERB.merge, { accessLevel: Access.confidential, "@type": "Open", id: "o1", from: "p1" }, undefined, () => closed, undefined).parts[0]?.edges).toEqual([
			expect.objectContaining({ label: PERSON, id: "p1" }),
		]);
		expect(edgeFieldOf(closed, "from"), "the edge a reader of the type's records states the field's target by").toBe(closed.edges.from);
		expect(edgeFieldOf(closed, "id"), "a field alone").toBeUndefined();
	});
});
