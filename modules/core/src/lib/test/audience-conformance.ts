/**
 * The specification of a call confined to an audience, which each store that holds records by their level runs: core's store with levels,
 * and a consumer's graph engine. A confined call reads the private Notes posted in its audience, with the Bodies they own, and each public
 * and opened record. It writes into those records and creates new ones. It is refused a write into, or a removal of, a private record
 * outside its audience, a record of another audience at any level, and an owning edge to a private record outside it. An update or a
 * removal of a record the store doesn't hold reads the same refusal, so the refusal doesn't reveal whether a record outside the audience
 * exists. Every caller is refused a write that opens a private record of an audience, and opens it once its audience edge is removed.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	BODY_LABEL,
	HAS_BODY_EDGE,
	LinkRelations,
	NOTE_LABEL,
	noteDomainDefinition,
	PersistedVertexSchema,
	SEQ_PATH_LABEL,
	type AccessLevel,
	type TDomainDefinition,
	type TRegisteredDomain,
	AccessQuery,
} from "../domains/resources.js";
import { bodyDomainDefinition } from "../domains/resource-domains.js";
import { seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { actionsToReadAndWrite, heldOutsideAudience, outsideAudience, readAction, widenedInAudience } from "../domains/actions.js";
import { writeOnlyToAudience } from "../records/derivations/audience-writes.js";
import { notRecordOf } from "../domains/refusal-terms.js";
import { callerAt, runInCall } from "../domains/capability-context.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { referenceTo } from "../records/domains/unit.js";
import { readUpTo } from "../records/pipelines/record-reads.js";
import type { IQuadStore } from "../steps/ports.js";
import { declareDomain } from "../domains/declared-at.js";
import { resolveOrigin } from "../adapters/source-files.js";

/** A record kept at any level outside every audience. A Note's audience edge names its audience as a Ledger. */
export const LEDGER = "Ledger";
const LedgerSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string(), generatedAtTime: z.string() });
const ledgerDefinition: TDomainDefinition = declareDomain({
	selectors: ["ledger"],
	schema: LedgerSchema,
	description: "A record kept outside every audience",
	topology: {
		persistedAs: LEDGER,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});

/** The declarations every store under the suite holds: a Note with the Body it owns, the step a Note names as its writer, and a Ledger. */
export const AUDIENCE_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[noteDomainDefinition, bodyDomainDefinition, seqPathDomainDefinition, ledgerDefinition],
	resolveOrigin,
);

const CIRCLE = "https://a.example/actors/circle";
const OTHER = "https://a.example/actors/other";
const SECRET = "secret";
/** The time each Ledger and each Note states it was written. */
const WRITTEN = "2026-11-27T08:00:00.000Z";

/** Runs `within` as a caller that reads private records and writes at each level, confined to `audience` where it is stated. */
const callingAs = <T>(audience: string | undefined, within: () => Promise<T>): Promise<T> =>
	runInCall(
		callerAt({
			held: [readAction(Access.private), ...actionsToReadAndWrite(Access.private, [Access.public, Access.private])],
			principal: undefined,
			...(audience === undefined ? {} : { audience }),
		}),
		within,
	);

/** A Note's fields: its text, its level and the audience it is posted in, where it is posted in one. */
const noteOf = (body: string, accessLevel: AccessLevel, audience: string | undefined, extra: Record<string, unknown>) => ({
	"@type": NOTE_LABEL,
	author: "https://a.example/actors/alice",
	body,
	accessLevel,
	generatedAtTime: WRITTEN,
	[LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(SEQ_PATH_LABEL, `audience.0.${body.length}`),
	...(audience === undefined ? {} : { [LinkRelations.AUDIENCE.rel]: referenceTo(LEDGER, audience) }),
	...extra,
});

/**
 * Runs the specification against one store. `make` returns a store over `AUDIENCE_DOMAINS` that reads the caller's bound from the call
 * in progress. `done` runs after each case, for a store that holds an engine.
 */
export function describeAudience(name: string, make: (domains: Record<string, TRegisteredDomain>) => Promise<IQuadStore>, done: () => Promise<void> | void): void {
	describe(`a call confined to an audience (${name})`, () => {
		afterEach(done);
		/** A store that holds a private Note in `CIRCLE`, a private Note in `OTHER`, a public and an opened Note, and a private Ledger. */
		async function held() {
			const store = await make(AUDIENCE_DOMAINS);
			const ids = {
				inCircle: await store.merge(noteOf("in the circle", Access.private, CIRCLE, {})),
				inOther: await store.merge(noteOf("in another group", Access.private, OTHER, {})),
				public: await store.merge(noteOf("for everyone", Access.public, undefined, {})),
				opened: await store.merge(noteOf("widened", Access.opened, undefined, {})),
			};
			await store.merge({ "@type": LEDGER, id: SECRET, name: "Secret", generatedAtTime: WRITTEN, accessLevel: Access.private });
			return { store, ids };
		}
		/** Writes `body` into the Note `id` held at `accessLevel`, from the version a read without an audience returns, as the caller in progress. */
		const edit = async (store: IQuadStore, id: string, accessLevel: AccessLevel, body: string) =>
			store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel, body }, await store.versionOf({ label: NOTE_LABEL, id }));
		/** The ids of the records of `label` a read as `audience` returns. */
		const idsOf = async (store: IQuadStore, label: string, audience: string | undefined): Promise<string[]> =>
			(await callingAs(audience, () => readUpTo(store, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS))).map((record) => String(record.id)).sort();
		/** The private Bodies a read as `audience` returns. */
		const privateBodies = async (store: IQuadStore, audience: string | undefined) =>
			(await callingAs(audience, () => readUpTo(store, { accessLevel: AccessQuery.all, label: BODY_LABEL }, MAX_PAGE_ROWS))).filter((body) => body.accessLevel === Access.private);

		it("reads the private Notes posted in its audience with the Bodies they own, and each public and opened record", async () => {
			const { store, ids } = await held();
			expect(await idsOf(store, NOTE_LABEL, CIRCLE)).toEqual([ids.inCircle, ids.opened, ids.public].sort());
			expect(await privateBodies(store, CIRCLE), "the Body the Note in the audience owns").toHaveLength(1);
			expect(await idsOf(store, LEDGER, CIRCLE), "a private record outside any audience").toEqual([]);
		});

		it("leaves a caller without an audience reading each record within its ceiling", async () => {
			const { store, ids } = await held();
			expect(await idsOf(store, NOTE_LABEL, undefined)).toEqual(Object.values(ids).sort());
			expect(await idsOf(store, LEDGER, undefined)).toEqual([SECRET]);
		});

		it("writes into the records of its audience and public records, creates records, and removes a Note with the Body it owns", async () => {
			const { store, ids } = await held();
			await callingAs(CIRCLE, async () => {
				await edit(store, ids.inCircle, Access.private, "edited in the circle");
				await edit(store, ids.public, Access.public, "edited for everyone");
				await store.merge({ "@type": LEDGER, id: "new", name: "New", generatedAtTime: WRITTEN, accessLevel: Access.private });
			});
			expect(await idsOf(store, LEDGER, undefined), "the new record").toEqual(["new", SECRET]);
			await callingAs(CIRCLE, () => store.remove({ label: NOTE_LABEL, id: ids.inCircle }));
			expect(await idsOf(store, NOTE_LABEL, undefined), "the Notes after the removal").toEqual([ids.inOther, ids.opened, ids.public].sort());
			expect(await privateBodies(store, undefined), "the private Body the removed Note owned").toHaveLength(1);
			// A new private Note posted in the audience holds an edge to the Body it owns, which its unit writes.
			const posted = await callingAs(CIRCLE, () => store.merge(noteOf("posted in the circle", Access.private, CIRCLE, {})));
			expect(await idsOf(store, NOTE_LABEL, CIRCLE), "the new Note of the audience").toContain(posted);
		});

		it("refuses a private record outside its audience and a record the store doesn't hold with one refusal", async () => {
			const { store, ids } = await held();
			const refused = (label: string, id: string) => outsideAudience(label, id, CIRCLE);
			await expect(
				callingAs(CIRCLE, () => store.merge({ "@type": LEDGER, id: SECRET, name: "Overwritten", generatedAtTime: WRITTEN, accessLevel: Access.private })),
			).rejects.toThrow(refused(LEDGER, SECRET));
			const version = await store.versionOf({ label: NOTE_LABEL, id: ids.inOther });
			// An edit writes the Note and the Body it owns, and the refusal names the first of them that the audience doesn't hold.
			await expect(callingAs(CIRCLE, () => store.update({ "@type": NOTE_LABEL, "@id": ids.inOther, accessLevel: Access.private, body: "overwritten" }, version))).rejects.toThrow(
				notRecordOf(CIRCLE),
			);
			await expect(callingAs(CIRCLE, () => store.remove({ label: LEDGER, id: SECRET }))).rejects.toThrow(refused(LEDGER, SECRET));
			const absentVersion = await store.versionOf({ label: LEDGER, id: "absent" });
			await expect(
				callingAs(CIRCLE, () => store.remove({ label: LEDGER, id: "absent" })),
				"a removal of a record the store doesn't hold",
			).rejects.toThrow(refused(LEDGER, "absent"));
			await expect(
				callingAs(CIRCLE, () => store.update({ "@type": LEDGER, "@id": "absent", accessLevel: Access.private, name: "Absent" }, absentVersion)),
				"an update of one",
			).rejects.toThrow(refused(LEDGER, "absent"));
			expect(await idsOf(store, LEDGER, undefined), "the records after the refusals").toEqual([SECRET]);
		});

		it("refuses a Note posted in another audience, and an owning edge to a Body outside its audience", async () => {
			const { store, ids } = await held();
			await expect(callingAs(CIRCLE, () => store.merge(noteOf("a member's Note", Access.private, OTHER, {})))).rejects.toThrow(writeOnlyToAudience(CIRCLE));
			const [elsewhere] = (await callingAs(undefined, () => readUpTo(store, { accessLevel: AccessQuery.all, label: BODY_LABEL }, MAX_PAGE_ROWS))).filter((body) =>
				String(body.id).includes(ids.inOther),
			);
			if (elsewhere === undefined) throw new Error("the store holds the Body of the Note in another group");
			await expect(
				callingAs(CIRCLE, () => store.merge(noteOf("a member's Note", Access.private, CIRCLE, { [HAS_BODY_EDGE]: referenceTo(BODY_LABEL, String(elsewhere.id)) }))),
			).rejects.toThrow(outsideAudience(BODY_LABEL, String(elsewhere.id), CIRCLE));
			expect(await privateBodies(store, CIRCLE), "the private Bodies the audience reads after the refusals").toHaveLength(1);
		});

		it("refuses a write into, and a removal of, a public or an opened Note of another audience", async () => {
			const { store } = await held();
			const notes: string[] = [];
			for (const accessLevel of [Access.public, Access.opened]) {
				const id = await store.merge(noteOf(`${accessLevel} in another group`, accessLevel, OTHER, {}));
				notes.push(id);
				const version = await store.versionOf({ label: NOTE_LABEL, id });
				await expect(
					callingAs(CIRCLE, () => store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel, body: "overwritten" }, version)),
					id,
				).rejects.toThrow(notRecordOf(CIRCLE));
				// A store refuses the Note or the Body it owns, as the store removes them.
				await expect(
					callingAs(CIRCLE, () => store.remove({ label: NOTE_LABEL, id })),
					id,
				).rejects.toThrow(notRecordOf(CIRCLE));
			}
			expect(await idsOf(store, NOTE_LABEL, OTHER), "the Notes of the other audience after the refusals").toEqual(expect.arrayContaining(notes));
		});

		it("refuses to open a private Note of an audience, within the audience or without one, and opens it once its audience edge is removed", async () => {
			const { store, ids } = await held();
			const open = async (audience: string | undefined) =>
				callingAs(audience, async () =>
					store.update({ "@type": NOTE_LABEL, "@id": ids.inCircle, accessLevel: Access.public }, await store.versionOf({ label: NOTE_LABEL, id: ids.inCircle })),
				);
			for (const audience of [CIRCLE, undefined]) await expect(open(audience), String(audience)).rejects.toThrow(widenedInAudience(NOTE_LABEL, ids.inCircle, Access.public));
			expect(await idsOf(store, NOTE_LABEL, OTHER), "the Notes another audience reads after the refusals").not.toContain(ids.inCircle);
			await callingAs(undefined, () => store.remove({ label: NOTE_LABEL, id: ids.inCircle, edge: { rel: LinkRelations.AUDIENCE.rel, to: { label: LEDGER, id: CIRCLE } } }));
			await open(undefined);
			expect(await idsOf(store, NOTE_LABEL, OTHER), "the Notes another audience reads once the Note is opened").toContain(ids.inCircle);
		});

		it("refuses to remove a Note that a private record outside its audience targets, without naming that record", async () => {
			const { store, ids } = await held();
			const foreign = await store.merge(noteOf("a reply in another group", Access.private, OTHER, { [LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, ids.inCircle) }));
			const refused = await callingAs(CIRCLE, () => store.remove({ label: NOTE_LABEL, id: ids.inCircle })).then(
				() => "removed",
				(err: unknown) => String(err),
			);
			expect(refused).toContain(heldOutsideAudience(NOTE_LABEL, ids.inCircle, CIRCLE));
			expect(refused, "the refusal doesn't name the record outside the audience").not.toContain(foreign);
		});
	});
}
