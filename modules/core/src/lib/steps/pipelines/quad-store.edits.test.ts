/**
 * An edit of a record core's store holds: with levels, the store holds its records as their record and runs the edit specification;
 * without them, it holds each record as it was served, and doesn't stamp it. A type that states its edits or names its records from a
 * text is refused where its schema doesn't hold the fields they write.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
	Access,
	EDIT_REVISIONS,
	HAIBUN_RECORD_NAMESPACE,
	LinkRelations,
	PersistedVertexSchema,
	REVISION_LABEL,
	type THypermediaTopology,
	AccessQuery,
} from "../../domains/resources.js";
import { editFieldUnheldPhrase, mapDefinitionsToDomains, nameFieldUnheldPhrase, nameFromUnheldPhrase, schemaMissingRefusal } from "../../domains/domains.js";
import { accessBound, writeBound } from "../../domains/capability-context.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { NAMED_INFORMATION_SHA256 } from "../../domains/content-address.js";
import { revisionIdOf, UPDATED } from "../../records/derivations/record-edits.js";
import { DRAFT, DraftSchema, draftDefinition, EDITS_DOMAINS, describeStoreEdits, WRITTEN, type TEditClock } from "../../test/store-edits-conformance.js";
import type { TStoreLevels } from "../ports.js";
import { newStoreChain, QuadStore } from "./quad-store.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain } from "../../domains/declared-at.js";

/** Each type a case writes, written at public. */
const declared = (type: string) => ({ type, levels: [Access.public] });
/** A store's levels whose clock reads `clock`, so each write's time is the one a case states. */
/** The step a case's write runs in, and the writes it may make, each unstated, since a case writes outside a step. */
const outsideStep = () => undefined;
const levelsAt = (clock: TEditClock): TStoreLevels => ({
	bound: accessBound,
	writeBound,
	declared,
	stepWrites: outsideStep,
	currentStep: outsideStep,
	recordTime: () => clock.now,
	instancePrincipal: () => undefined,
});

describeStoreEdits("in memory, with levels", (domains, clock) => new QuadStore(newStoreChain(), levelsAt(clock), () => readDeclarationsOf(domains, HAIBUN_RECORD_NAMESPACE)));

describe("a record a store without levels holds", () => {
	it("is held as it was served, without a stamp or a Revision", async () => {
		const store = new QuadStore(newStoreChain(), undefined, () => readDeclarationsOf(EDITS_DOMAINS, HAIBUN_RECORD_NAMESPACE));
		await store.merge({ "@type": DRAFT, id: "d1", title: "First", generatedAtTime: WRITTEN, accessLevel: Access.private });
		await store.merge({ accessLevel: Access.private, "@type": DRAFT, id: "d1", title: "Second" });
		expect((await store.readRecord({ label: DRAFT, schema: DraftSchema }, "d1", AccessQuery.all))?.updated).toBeUndefined();
		expect(await store.query({ namedGraph: REVISION_LABEL })).toEqual([]);
	});
});

describe("a type that states its edits or names its records from a text", () => {
	const shaped = (fields: z.ZodRawShape, topology: Pick<THypermediaTopology, "edits" | "nameFrom">) =>
		declareDomain({
			...draftDefinition,
			schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), ...fields }),
			topology: { persistedAs: DRAFT, id: "id", accessLevel: Access.public, properties: { id: LinkRelations.IDENTIFIER.rel }, ...topology },
		});

	it("is refused where its schema doesn't hold the field an edit is stamped on, or the fields a name is read from and written to", () => {
		expect(() => mapDefinitionsToDomains([shaped({}, { edits: { revisions: EDIT_REVISIONS.replaced } })], resolveOrigin)).toThrow(
			schemaMissingRefusal(DRAFT, [editFieldUnheldPhrase(UPDATED)]),
		);
		expect(() => mapDefinitionsToDomains([shaped({ text: z.string() }, { nameFrom: "text" })], resolveOrigin)).toThrow(
			schemaMissingRefusal(DRAFT, [nameFieldUnheldPhrase("text")]),
		);
		expect(() => mapDefinitionsToDomains([shaped({ name: z.string() }, { nameFrom: "text" })], resolveOrigin)).toThrow(schemaMissingRefusal(DRAFT, [nameFromUnheldPhrase("text")]));
	});

	it("states a Revision's id as a content address regardless of the held fields' key order", () => {
		const first = revisionIdOf({ label: DRAFT, id: "d1" }, { title: "First", generatedAtTime: WRITTEN });
		const reordered = revisionIdOf({ label: DRAFT, id: "d1" }, { generatedAtTime: WRITTEN, title: "First" });
		expect(first.startsWith(NAMED_INFORMATION_SHA256)).toBe(true);
		expect(first).toBe(reordered);
	});
});
