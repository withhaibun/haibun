/**
 * The specification of a property and an edge that the engine alone writes (`writtenByEngine`), on a store that holds the Principal: its public key and the record that proves a person are
 * written on the engine's path alone, and every other write changes the rest of the record. Core runs it on its stores in memory and in SQLite, and a graph store runs it on each of its engines.
 */
import { MAKER } from "../domains/domain-topology.js";
import { MADE_HERE } from "../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import type { TPartyWorld } from "../domains/acting-party.js";
import { inCall, inStep, runAsInstance, runInCall } from "../domains/capability-context.js";
import { declareDomain } from "../domains/declared-at.js";
import { Access, ACCESS_BROADEST_FIRST, AccessLevelSchema, AccessQuery, LinkRelations, PersistedVertexSchema, PRINCIPAL_LABEL } from "../domains/resources.js";
import type { AccessLevel, TRegisteredDomain } from "../domains/resources.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { ENGINE_WRITE_ISSUE, LEVEL_BEYOND_ISSUE, runImporting, runEngineWrite, runWritingAs, runWritingOf, SIGNER_STATED_ISSUE } from "../records/domains/engine-writes.js";
import { readVersioned } from "../records/pipelines/record-versions.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { referenceTo, WRITE_VERB, type TNode } from "../records/domains/unit.js";
import { PERSON_PROOF_REFUSAL, PRINCIPAL_KIND, PrincipalRecord } from "../domains/principal-record.js";
import type { TMarkedRecordType } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { carriedRefusal } from "../transport/domains/rpc-wire.js";
import { inTestStep, WRITER_DEFINITIONS } from "./declared-types.js";

/** A type whose records state who signs later: its steps alone write `sender` and `operator`, which name the party, and any caller writes `replyTo`, which may name anyone and an actor this instance
 *  hosts among them. */
export const OUTBOX = "Outbox";
const OUTBOX_STEPS = ["Mailer-queue"] as const;
const OutboxSchema = PersistedVertexSchema.extend({ id: z.string(), sender: z.string(), operator: z.string().optional(), replyTo: z.string(), generatedAtTime: z.string() });
export const OutboxRecord = { label: OUTBOX, schema: OutboxSchema, writtenByEngine: OUTBOX_STEPS } satisfies TMarkedRecordType<z.ZodType>;
export const OUTBOX_DEFINITION = declareDomain({
	noun: { singular: "outbox", plural: "outboxes" },
	selectors: ["test-outbox"],
	schema: OutboxSchema,
	description: "A message a later tick signs and sends.",
	topology: {
		persistedAs: OUTBOX,
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		type: "hbn:Outbox",
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			sender: { rel: LinkRelations.TAG.rel, writtenByEngine: OUTBOX_STEPS, signsAs: true },
			replyTo: { rel: LinkRelations.TAG.rel, signsAs: "served" },
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
		edges: {
			operator: {
				range: PRINCIPAL_LABEL,
				rel: LinkRelations.ATTRIBUTED_TO.rel,
				reference: true,
				functional: true,
				writtenByEngine: OUTBOX_STEPS,
				signsAs: true,
				maker: MAKER.signer,
			},
		},
	},
});

/** A type whose records are read no more widely than the level its own steps prepared them for, which they state as `preparedFor`. */
const PICTURE = "Picture";
const PREPARED_FOR = "preparedFor";
const PICTURE_DEFINITION = declareDomain({
	noun: { singular: "picture", plural: "pictures" },
	selectors: ["test-picture"],
	schema: PersistedVertexSchema.extend({ id: z.string(), caption: z.string(), [PREPARED_FOR]: AccessLevelSchema.optional(), generatedAtTime: z.string() }),
	description: "A picture whose copy for wider readers leaves its place out.",
	topology: {
		persistedAs: PICTURE,
		identity: MADE_HERE,
		accessLevel: ACCESS_BROADEST_FIRST,
		type: "hbn:Picture",
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			caption: LinkRelations.NAME.rel,
			[PREPARED_FOR]: { rel: LinkRelations.TAG.rel, writtenByEngine: ["Darkroom-copy"], boundsLevel: true },
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
	},
});

/** The declarations every store under the suite holds: the Principal, the step and the influence a record names as its writers, the message that names who signs it, and the picture that states
 *  the level it was prepared for. */
export const ENGINE_FIELDS_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains([...WRITER_DEFINITIONS, OUTBOX_DEFINITION, PICTURE_DEFINITION], resolveOrigin);

const AT = "2026-12-25T00:00:00.000Z";
/** The software agent whose key the engine records, and the person it records with the registration that proves them. */
export const AGENT = {
	"@type": PRINCIPAL_LABEL,
	id: "did:key:zAgent",
	name: "An agent",
	kind: PRINCIPAL_KIND.softwareAgent,
	publicKey: "zAgent",
	generatedAtTime: AT,
	accessLevel: Access.confidential,
};
/** The record that proves the person, which any type's record stands for here: the id the field reads, and the edge to it. */
const PROOF = [AGENT.id, referenceTo(PRINCIPAL_LABEL, AGENT.id)];
const PERSON = { ...AGENT, id: "did:key:zPerson", name: "A person", kind: PRINCIPAL_KIND.person, publicKey: "zPerson", provenBy: PROOF };

/** Runs the specification against one store. `make` returns an empty store over `ENGINE_FIELDS_DOMAINS`. */
export function describeEngineFields(
	name: string,
	make: () => IQuadStore | Promise<IQuadStore>,
	{ done, run = describe }: { done?: () => Promise<void>; run?: (name: string, suite: () => void) => void } = {},
): void {
	run(`the properties and edges the engine alone writes (${name})`, () => {
		it("keeps a principal's key and proof from every write outside the engine's path, and lets such a write change the rest of the record", async () => {
			const store = await make();
			const write = <T>(within: () => Promise<T>) => inTestStep("1", within);
			for (const principal of [AGENT, PERSON]) await write(() => runWritingOf(PRINCIPAL_LABEL, () => store.merge(principal)));
			const held = (id: string) => recordOf(store, PRINCIPAL_LABEL, id, AccessQuery.all);
			const versionOf = async (id: string) => (await readVersioned(store, PrincipalRecord, id)).version;

			// A page's form sends the whole record it read, and a merge the fields it changes.
			await write(() => store.merge({ ...PERSON, name: "A renamed person" }));
			await write(async () => store.update({ ...AGENT, name: "A renamed agent" }, await versionOf(AGENT.id)));
			await write(() => store.merge({ "@type": PRINCIPAL_LABEL, "@id": AGENT.id, accessLevel: AGENT.accessLevel, controller: AGENT.id }));

			const partial = (stated: Record<string, unknown>, { id }: { id: string } = AGENT): TNode => ({
				"@type": PRINCIPAL_LABEL,
				"@id": id,
				accessLevel: Access.confidential,
				...stated,
			});
			const { publicKey: _, ...keyless } = { ...AGENT, id: "did:key:zAnother" };
			const another = [PERSON.id, referenceTo(PRINCIPAL_LABEL, PERSON.id)];
			const refused: [string, string, () => Promise<unknown>][] = [
				["a merge of another key", "publicKey", () => store.merge(partial({ publicKey: "zForged" }))],
				["a merge that removes the key", "publicKey", () => store.merge(partial({ publicKey: null }))],
				["an update to another key", "publicKey", async () => store.update({ ...AGENT, publicKey: "zForged" }, await versionOf(AGENT.id))],
				["a create with a key", "publicKey", () => store.create({ ...keyless, publicKey: "zForged" })],
				["a merge of another proof", "provenBy", () => store.merge(partial({ provenBy: another }, PERSON))],
				["a merge that removes the proof", "provenBy", () => store.merge(partial({ provenBy: null, kind: PRINCIPAL_KIND.softwareAgent }, PERSON))],
				["a merge that makes an agent a person", "provenBy", () => store.merge(partial({ provenBy: another, kind: PRINCIPAL_KIND.person }))],
				[
					"a removal of the edge to the proof",
					"provenBy",
					() => store.remove({ label: PRINCIPAL_LABEL, id: PERSON.id, edge: { rel: "provenBy", to: { label: PRINCIPAL_LABEL, id: AGENT.id } } }),
				],
				["a removal of the record that holds a key", "publicKey", () => store.remove({ label: PRINCIPAL_LABEL, id: AGENT.id })],
			];
			const before = [await held(AGENT.id), await held(PERSON.id)];
			for (const [said, field, attempt] of refused) {
				const refusal = await write(() => attempt().then(() => "written", carriedRefusal));
				expect(refusal, said).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue: ENGINE_WRITE_ISSUE } });
			}
			const [unit] = await write(() => store.writeMany([{ verb: WRITE_VERB.merge, node: partial({ publicKey: "zForged" }) }]));
			expect(unit, "a unit of a write of several").toMatchObject({ caused: { refused: { field: "publicKey", issue: ENGINE_WRITE_ISSUE } } });
			await expect(
				write(() => store.merge(partial({ kind: PRINCIPAL_KIND.person }))),
				"a write of the kind alone",
			).rejects.toThrow(PERSON_PROOF_REFUSAL);

			expect([await held(AGENT.id), await held(PERSON.id)], "no refused write changed a record").toEqual(before);
			expect(await held(AGENT.id)).toMatchObject({ name: "A renamed agent", controller: AGENT.id, publicKey: AGENT.publicKey, kind: AGENT.kind });
			expect(await held(PERSON.id)).toMatchObject({ name: "A renamed person", publicKey: PERSON.publicKey, provenBy: AGENT.id });
			await write(() => store.create(keyless));
			await write(() => store.remove({ label: PRINCIPAL_LABEL, id: keyless.id }));
			expect(await held(keyless.id), "a record without a marked field is written and removed as any other").toBeUndefined();
			await done?.();
		});

		it("takes a party that a later signature is made as from the party the call acts as, and refuses one stated as text on every path", async () => {
			const store = await make();
			const world = { runtime: { keys: {} }, domains: ENGINE_FIELDS_DOMAINS, shared: { getStore: () => store } } as unknown as TPartyWorld;
			const itself = <T>(within: () => Promise<T>) => runAsInstance(() => inTestStep("1", within));
			const message = (stated: Record<string, unknown>): TNode => ({
				"@type": OUTBOX,
				"@id": "message-1",
				id: "message-1",
				replyTo: AGENT.id,
				generatedAtTime: AT,
				accessLevel: Access.confidential,
				...stated,
			});
			const operator = (did: string) => ({ operator: [did, referenceTo(PRINCIPAL_LABEL, did)] });
			const named = { sender: AGENT.id, ...operator(AGENT.id) };
			await itself(() => runWritingAs(world, { did: AGENT.id }, () => runWritingOf(OUTBOX, () => store.merge(message(named)))));
			const held = () => recordOf(store, OUTBOX, "message-1", AccessQuery.all);
			const before = await held();
			expect(before).toMatchObject({ sender: AGENT.id, operator: AGENT.id });

			const refused: [string, string, () => Promise<unknown>][] = [
				["sender", "the type's own steps", () => runWritingOf(OUTBOX, () => store.merge(message({ sender: PERSON.id })))],
				["operator", "the type's own steps, of an edge", () => runWritingOf(OUTBOX, () => store.merge(message(operator(PERSON.id))))],
				["sender", "the engine", () => runEngineWrite(() => store.merge(message({ sender: PERSON.id })))],
				[
					"sender",
					"a call that acts as another party",
					() => runWritingAs(world, { did: AGENT.id }, () => runWritingOf(OUTBOX, () => store.merge(message({ sender: PERSON.id })))),
				],
			];
			for (const [field, by, attempt] of refused)
				expect(await itself(() => attempt().then(() => "written", carriedRefusal)), by).toMatchObject({
					refused: { cause: REFUSAL_CAUSE.invalid, field, issue: SIGNER_STATED_ISSUE },
				});
			expect(await held(), "no refused write changed the record").toEqual(before);
			await itself(() => store.merge(message({ ...named, replyTo: PERSON.id })));
			expect(await held(), "a write that restates the party as the record holds it").toMatchObject({ sender: AGENT.id, replyTo: PERSON.id });
			await done?.();
		});

		it("has a record read no more widely than the level it was prepared for, whoever writes it, and takes every write that keeps or narrows its level", async () => {
			const store = await make();
			const write = <T>(within: () => Promise<T>) => inTestStep("1", within);
			const picture = (id: string, accessLevel: AccessLevel, stated: Record<string, unknown> = {}): TNode => ({
				"@type": PICTURE,
				"@id": id,
				id,
				caption: "A garden",
				generatedAtTime: AT,
				accessLevel,
				...stated,
			});
			const levelOf = async (id: string) => (await recordOf(store, PICTURE, id, AccessQuery.all))?.accessLevel;
			await write(() => store.merge(picture("original", Access.confidential)));
			await write(() => runWritingOf(PICTURE, () => store.merge(picture("copy", Access.unrestricted, { [PREPARED_FOR]: Access.unrestricted }))));
			await write(() => runWritingOf(PICTURE, () => store.merge(picture("kept", Access.confidential, { [PREPARED_FOR]: Access.confidential }))));

			const refused: [string, () => Promise<unknown>][] = [
				["a merge that opens the original", () => store.merge(picture("original", Access.unrestricted))],
				["an update that opens it", async () => store.update(picture("original", Access.disclosed), await store.versionOf({ label: PICTURE, id: "original" }))],
				["a create above confidential that states no level", () => store.create(picture("another", Access.unrestricted))],
				["a merge that opens a copy further than it was prepared for", () => store.merge(picture("kept", Access.unrestricted))],
				["a document's record that states no level it was prepared for", () => runImporting(() => store.create(picture("another", Access.unrestricted)))],
				["a document's record of the original", () => runImporting(() => store.merge(picture("original", Access.unrestricted)))],
				["the type's own step", () => runWritingOf(PICTURE, () => store.merge(picture("kept", Access.unrestricted, { [PREPARED_FOR]: Access.confidential })))],
			];
			for (const [said, attempt] of refused)
				expect(await write(() => attempt().then(() => "written", carriedRefusal)), said).toMatchObject({
					refused: { cause: REFUSAL_CAUSE.invalid, field: PREPARED_FOR, issue: LEVEL_BEYOND_ISSUE },
				});
			expect([await levelOf("original"), await levelOf("copy"), await levelOf("another")]).toEqual([Access.confidential, Access.unrestricted, undefined]);

			for (const level of [Access.confidential, Access.disclosed, Access.confidential, Access.unrestricted]) {
				await write(() => store.merge(picture("copy", level, { caption: `At ${level}` })));
				expect(await levelOf("copy")).toBe(level);
			}
			await done?.();
		});

		it("takes an address this instance serves from a call that acts as the party there, in a field that may name anyone", async () => {
			const store = await make();
			const world = { runtime: { keys: {} }, domains: ENGINE_FIELDS_DOMAINS, shared: { getStore: () => store } } as unknown as TPartyWorld;
			const [SITE, HOSTED] = ["https://site.example", "https://site.example/actors/group"];
			const inStatement = <T>(within: () => Promise<T>, servedAt: readonly string[] = [SITE]) =>
				runAsInstance(() => runInCall(inStep(inCall(), { seqPath: "1", reportsAt: undefined, servedAt }), within));
			const write = (id: string, replyTo: string) =>
				store.create({ "@type": OUTBOX, "@id": id, id, replyTo, generatedAtTime: AT, accessLevel: Access.confidential, sender: AGENT.id });
			const written = (id: string, replyTo: string) => runWritingAs(world, { did: AGENT.id }, () => runWritingOf(OUTBOX, () => write(id, replyTo)));
			expect(await inStatement(() => written("hosted", HOSTED).then(() => "written", carriedRefusal))).toMatchObject({ refused: { field: "replyTo", issue: SIGNER_STATED_ISSUE } });
			expect(await recordOf(store, OUTBOX, "hosted", AccessQuery.all)).toBeUndefined();
			await inStatement(() => written("elsewhere", "https://elsewhere.example/actors/group"));
			await inStatement(() => runWritingAs(world, { did: HOSTED }, () => written("hosted", HOSTED)));
			expect(await recordOf(store, OUTBOX, "hosted", AccessQuery.all)).toMatchObject({ replyTo: HOSTED });
			// A process that doesn't state where the instance is served can't tell an address of the instance from another's, and a DID isn't an address.
			expect(await inStatement(() => written("unjudged", HOSTED).then(() => "written", carriedRefusal), [])).toMatchObject({
				refused: { field: "replyTo", issue: SIGNER_STATED_ISSUE },
			});
			await inStatement(() => written("by-key", PERSON.id), []);
			await done?.();
		});
	});
}
