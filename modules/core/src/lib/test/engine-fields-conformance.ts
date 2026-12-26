/**
 * The specification of a property and an edge that the engine alone writes (`writtenByEngine`), on a store that holds the Principal: its public key and the record that proves a person are
 * written on the engine's path alone, and every other write changes the rest of the record. Core runs it on its stores in memory and in SQLite, and a graph store runs it on each of its engines.
 */
import { describe, expect, it } from "vitest";
import { Access, AccessQuery, PRINCIPAL_LABEL } from "../domains/resources.js";
import type { TRegisteredDomain } from "../domains/resources.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { ENGINE_WRITE_ISSUE, runWritingOf } from "../records/domains/engine-writes.js";
import { readVersioned } from "../records/pipelines/record-versions.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { referenceTo, WRITE_VERB, type TNode } from "../records/domains/unit.js";
import { PERSON_PROOF_REFUSAL, PRINCIPAL_KIND, PrincipalRecord } from "../domains/principal-record.js";
import type { IQuadStore } from "../steps/ports.js";
import { carriedRefusal } from "../transport/domains/rpc-wire.js";
import { inTestStep, WRITER_DEFINITIONS } from "./declared-types.js";

/** The declarations every store under the suite holds: the Principal, and the step and the influence a record names as its writers. */
export const ENGINE_FIELDS_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains([...WRITER_DEFINITIONS], resolveOrigin);

const AT = "2026-12-25T00:00:00.000Z";
/** The software agent whose key the engine records, and the person it records with the registration that proves them. */
export const AGENT = {
	"@type": PRINCIPAL_LABEL,
	id: "did:key:zAgent",
	name: "An agent",
	kind: PRINCIPAL_KIND.softwareAgent,
	publicKey: "zAgent",
	generatedAtTime: AT,
	accessLevel: Access.private,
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

			const partial = (stated: Record<string, unknown>, { id }: { id: string } = AGENT): TNode => ({ "@type": PRINCIPAL_LABEL, "@id": id, accessLevel: Access.private, ...stated });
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
	});
}
