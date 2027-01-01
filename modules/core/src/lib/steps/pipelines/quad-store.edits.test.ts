/**
 * An edit of a record core's store holds: with levels, the store holds its records as their record and runs the edit specification;
 * without them, it holds each record as it was served, and doesn't stamp it. A type that keeps its revisions or names its records from a
 * text is refused where its schema doesn't hold the fields they write.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	LinkRelations,
	PersistedVertexSchema,
	PRINCIPAL_LABEL,
	REVISION_LABEL,
	type THypermediaTopology,
	AccessQuery,
} from "../../domains/resources.js";
import { editFieldUnheldPhrase, mapDefinitionsToDomains, nameFieldUnheldPhrase, nameFromUnheldPhrase, openAuthorityRefusal, schemaMissingRefusal } from "../../domains/domains.js";
import { OPEN_TEST_LEVELS, TEST_LEVELS } from "../../test/declared-types.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { NAMED_INFORMATION_SHA256 } from "../../domains/content-address.js";
import { carriedRefusal } from "../../transport/domains/rpc-wire.js";
import { ENGINE_WRITE_ISSUE, runWritingOf } from "../../records/domains/engine-writes.js";
import { revisionIdOf, UPDATED } from "../../records/derivations/record-edits.js";
import { DRAFT, DraftSchema, draftDefinition, EDITED, EDITS_DOMAINS, describeStoreEdits, WRITTEN, type TEditClock } from "../../test/store-edits-conformance.js";
import { describeStoreWriters } from "../../test/store-writers-conformance.js";
import { AGENT, describeEngineFields, ENGINE_FIELDS_DOMAINS, OUTBOX, OUTBOX_DEFINITION } from "../../test/engine-fields-conformance.js";
import type { TStoreLevels } from "../ports.js";
import { newStoreChain, QuadStore } from "./quad-store.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain } from "../../domains/declared-at.js";

/** Each type a case writes, at any level. */
const declared = (type: string) => ({ type, levels: ACCESS_BROADEST_FIRST });
/** A store's levels whose clock reads `clock`, so each write's time is the one a case states. */
const levelsAt = (clock: TEditClock): TStoreLevels => ({ ...TEST_LEVELS, declared, recordTime: () => clock.now });

describeStoreEdits("in memory, with levels", (domains, clock) => new QuadStore(newStoreChain(), levelsAt(clock), () => readDeclarationsOf(domains)));
describeStoreWriters("in memory, with levels", (domains) => new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(domains)));
const engineFieldsStore = () => new QuadStore(newStoreChain(), levelsAt({ now: WRITTEN }), () => readDeclarationsOf(ENGINE_FIELDS_DOMAINS));
describeEngineFields("in memory", engineFieldsStore);

describe("a clear of a store's own layer", () => {
	it("is refused outside the engine's path where a record holds a field the engine alone writes", async () => {
		const store = engineFieldsStore();
		await runWritingOf(PRINCIPAL_LABEL, () => store.merge(AGENT));
		for (const graph of [PRINCIPAL_LABEL, undefined]) {
			const refusal = await store.clear(graph).then(() => "cleared", carriedRefusal);
			expect(refusal, graph).toMatchObject({ refused: { field: "publicKey", issue: ENGINE_WRITE_ISSUE } });
		}
		await runWritingOf(PRINCIPAL_LABEL, () => store.clear(PRINCIPAL_LABEL));
		expect(await store.query({ namedGraph: PRINCIPAL_LABEL })).toEqual([]);
	});
});

describe("a record a store without levels holds", () => {
	it("is held as it was served, without a stamp or a Revision", async () => {
		const store = new QuadStore(newStoreChain(), undefined, () => readDeclarationsOf(EDITS_DOMAINS));
		await store.merge({ "@type": DRAFT, id: "d1", title: "First", generatedAtTime: WRITTEN, accessLevel: Access.confidential });
		await store.merge({ accessLevel: Access.confidential, "@type": DRAFT, id: "d1", title: "Second" });
		expect((await store.readRecord({ label: DRAFT, schema: DraftSchema }, "d1", AccessQuery.all))?.updated).toBeUndefined();
		expect(await store.query({ namedGraph: REVISION_LABEL })).toEqual([]);
	});
});

describe("a type that keeps its revisions or names its records from a text", () => {
	const shaped = (fields: z.ZodRawShape, topology: Pick<THypermediaTopology, "keepsRevisions" | "nameFrom">) =>
		declareDomain({
			...draftDefinition,
			schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), ...fields }),
			topology: { persistedAs: DRAFT, identity: MADE_HERE, id: "id", accessLevel: Access.unrestricted, properties: { id: LinkRelations.IDENTIFIER.rel }, ...topology },
		});

	it("is refused where its schema doesn't hold the field an edit is stamped on, or the fields a name is read from and written to", () => {
		expect(() => mapDefinitionsToDomains([shaped({}, { keepsRevisions: true })], resolveOrigin)).toThrow(schemaMissingRefusal(DRAFT, [editFieldUnheldPhrase(UPDATED)]));
		expect(() => mapDefinitionsToDomains([shaped({ text: z.string() }, { nameFrom: "text" })], resolveOrigin)).toThrow(
			schemaMissingRefusal(DRAFT, [nameFieldUnheldPhrase("text")]),
		);
		expect(() => mapDefinitionsToDomains([shaped({ name: z.string() }, { nameFrom: "text" })], resolveOrigin)).toThrow(schemaMissingRefusal(DRAFT, [nameFromUnheldPhrase("text")]));
	});
	it("refuses a type that lets any caller write the party a later signature is made as", () => {
		const { properties, edges, ...topology } = OUTBOX_DEFINITION.topology as THypermediaTopology;
		const open = { ...topology, properties: { ...properties, sender: { rel: LinkRelations.TAG.rel, signsAs: true as const } }, edges };
		expect(() => mapDefinitionsToDomains([{ ...OUTBOX_DEFINITION, topology: open }], resolveOrigin)).toThrow(openAuthorityRefusal(OUTBOX, ["sender"]));
		expect(() => mapDefinitionsToDomains([{ ...OUTBOX_DEFINITION, topology: { ...open, writtenByEngine: true } }], resolveOrigin)).not.toThrow();
	});

	it("states a Revision's id as a content address regardless of the held fields' key order", () => {
		const first = revisionIdOf({ label: DRAFT, id: "d1" }, { title: "First", generatedAtTime: WRITTEN }, EDITED);
		const reordered = revisionIdOf({ label: DRAFT, id: "d1" }, { generatedAtTime: WRITTEN, title: "First" }, EDITED);
		expect(first.startsWith(NAMED_INFORMATION_SHA256)).toBe(true);
		expect(first).toBe(reordered);
	});
});
