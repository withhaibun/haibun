/**
 * The specification of an edit, which each store that holds its records as their record runs: core's store with levels, and a
 * consumer's graph engine. A write that changes a held record of a type that states its edits stamps `updated`, a type named from its
 * text is renamed, a type that keeps its revisions keeps each earlier state as a Revision at the record's level, a write that restates
 * what the store holds isn't an edit, and the later of two edits from one read is refused.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
	Access,
	noteDomainDefinition,
	NOTE_LABEL,
	NoteRecord,
	EDIT_REVISIONS,
	LinkRelations,
	PersistedVertexSchema,
	REVISION_LABEL,
	RevisionSchema,
	SEQ_PATH_LABEL,
	type TDomainDefinition,
	type TRegisteredDomain,
	AccessQuery,
} from "../domains/resources.js";
import { bodyDomainDefinition, revisionDomainDefinition } from "../domains/resource-domains.js";
import { seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import type { IQuadStore } from "../steps/ports.js";
import { readVersioned } from "../records/pipelines/record-versions.js";
import { readUpTo } from "../records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { ChangedSinceRead, referenceTo } from "../records/domains/unit.js";
import { nameMismatchRefusal } from "../records/derivations/unit-parts.js";
import { NOTE_TEXT_FIELD } from "../domains/note-domain.js";
import { declareDomain } from "../domains/declared-at.js";
import { resolveOrigin } from "../adapters/source-files.js";

export const [WRITTEN, EDITED] = ["2026-11-22T08:00:00.000Z", "2026-11-22T09:00:00.000Z"];

/** A type whose edits keep each earlier state. */
export const DRAFT = "Draft";
export const DraftSchema = PersistedVertexSchema.extend({ id: z.string(), title: z.string(), generatedAtTime: z.string(), updated: z.string().optional() });
export const draftDefinition: TDomainDefinition = declareDomain({
	selectors: ["draft"],
	schema: DraftSchema,
	description: "A draft whose earlier states are kept",
	topology: {
		persistedAs: DRAFT,
		id: "id",
		accessLevel: Access.public,
		properties: { id: LinkRelations.IDENTIFIER.rel, title: LinkRelations.NAME.rel, updated: LinkRelations.UPDATED.rel },
		edits: { revisions: EDIT_REVISIONS.kept },
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});
/** The declarations every store under the suite holds: a Note, whose edits replace its text, with its Body; a Draft, whose edits
 *  keep each earlier state; the Revision that keeps it; and the step a Note names as its writer. */
export const EDITS_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[noteDomainDefinition, bodyDomainDefinition, revisionDomainDefinition, seqPathDomainDefinition, draftDefinition],
	resolveOrigin,
);

const DRAFT_TYPE = { label: DRAFT, schema: DraftSchema };
/** The author of a Note the suite writes, the step that writes it, which its key reads, the time it is written at, and its level: public,
 *  which a Note declares and each store under the suite declares for every type. An edit of the Note states the level the suite wrote it at. */
export const WRITER = {
	author: "did:example:a",
	generatedAtTime: WRITTEN,
	accessLevel: Access.public,
	[LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(SEQ_PATH_LABEL, "actuality-1:0.1"),
};

/** The clock of a store under the suite, whose time a case sets. */
export type TEditClock = { now: string };

/** Runs the specification against one store. `make` returns a store over `EDITS_DOMAINS` whose write time reads `clock`, empty. */
export function describeStoreEdits(
	name: string,
	make: (domains: Record<string, TRegisteredDomain>, clock: TEditClock) => IQuadStore | Promise<IQuadStore>,
	done?: () => Promise<void>,
): void {
	describe(`an edit of a record (${name})`, () => {
		const opened = async () => {
			const clock = { now: WRITTEN };
			return { clock, store: await make(EDITS_DOMAINS, clock) };
		};
		const revisionsIn = async (store: IQuadStore) =>
			(await readUpTo(store, { accessLevel: AccessQuery.all, label: REVISION_LABEL }, MAX_PAGE_ROWS)).map((record) => RevisionSchema.parse(record));

		it("stamps a Note's edit and renames it from its text, without keeping the earlier text", async () => {
			const { clock, store } = await opened();
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "The first text" });
			const written = await store.readRecord(NoteRecord, id, AccessQuery.all);
			expect([written?.name, written?.updated], "a written Note is named from its text, and isn't stamped").toEqual(["The first text", undefined]);
			clock.now = EDITED;
			const { version } = await readVersioned(store, NoteRecord, id);
			await store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body: "The edited text" }, version);
			const edited = await store.readRecord(NoteRecord, id, AccessQuery.all);
			expect([edited?.name, edited?.updated, edited?.generatedAtTime]).toEqual(["The edited text", EDITED, WRITTEN]);
			expect(await revisionsIn(store), "a Note's edit replaces its text").toEqual([]);
			await done?.();
		});

		it("doesn't stamp a write that restates what the store holds, or changes the record's level alone", async () => {
			const { store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "Held", generatedAtTime: WRITTEN, accessLevel: Access.public });
			await store.merge({ "@type": DRAFT, id: "d1", title: "Held", accessLevel: Access.public });
			await store.merge({ "@type": DRAFT, id: "d1", accessLevel: Access.public });
			expect((await store.readRecord(DRAFT_TYPE, "d1", AccessQuery.all))?.updated).toBeUndefined();
			expect(await revisionsIn(store)).toEqual([]);
			await done?.();
		});

		it("keeps each earlier state of a type that keeps its revisions, at the record's level, naming the record", async () => {
			const { clock, store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "First", generatedAtTime: WRITTEN, accessLevel: Access.public });
			clock.now = EDITED;
			await store.merge({ "@type": DRAFT, id: "d1", title: "Second", accessLevel: Access.public });
			const revisions = await revisionsIn(store);
			expect(revisions.map(({ accessLevel, generatedAtTime }) => [accessLevel, generatedAtTime])).toEqual([[Access.public, EDITED]]);
			expect(JSON.parse(revisions[0]?.fields ?? "{}")).toMatchObject({ title: "First" });
			const [named] = await store.query({ subject: revisions[0]?.id, predicate: LinkRelations.REVISION_OF.rel, namedGraph: REVISION_LABEL });
			expect(String(named?.object)).toContain("d1");
			expect((await store.readRecord(DRAFT_TYPE, "d1", AccessQuery.all))?.updated).toBe(EDITED);
			await done?.();
		});

		it("refuses the later of two edits from one read", async () => {
			const { store } = await opened();
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "The first text" });
			const { version } = await readVersioned(store, NoteRecord, id);
			await store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body: "One edit" }, version);
			await expect(store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body: "Another edit" }, version)).rejects.toThrow(ChangedSinceRead);
			await done?.();
		});

		it("admits a record that restates the name its text gives, as an export states it, and refuses another name", async () => {
			const { store } = await opened();
			await expect(store.create({ "@type": NOTE_LABEL, ...WRITER, body: "Text", name: "Another name" })).rejects.toThrow(nameMismatchRefusal(NOTE_LABEL, NOTE_TEXT_FIELD));
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "Text", name: "Text" });
			expect((await store.readRecord(NoteRecord, id, AccessQuery.all))?.name).toBe("Text");
			await done?.();
		});
	});
}
