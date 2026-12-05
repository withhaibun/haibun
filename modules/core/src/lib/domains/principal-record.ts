/**
 * The Principal type: the persisted public descriptor of a DID identity, and the reads that name a principal.
 */
import * as z from "zod";
import type { TRecordType } from "../steps/domains/quad-types.js";
import { PersistedVertexSchema } from "./resource-identity.js";
import { PRINCIPAL_LABEL } from "./record-labels.js";

/**
 * A Principal is a standards-based identity in the graph (W3C DID and the Security `sec:` vocabulary). The acting
 * identity is a DID string, such as a Note's `author` or an artifact's creator. A Principal node is its persisted
 * public descriptor. A principal's permissions aren't a property of it. The delegations that name it as controller
 * grant them, and a consumer records those delegations as its own capabilities.
 *
 * Note→Principal authorship uses a shared DID: `Note.author` (a string) equals `Principal.id`, and
 * a read of the Principal named `note.author` returns it. The Note topology also declares an attributedTo edge to
 * the Principal.
 *
 * Only public material persists, and the schema doesn't have a private-key field.
 */

export const PrincipalSchema = PersistedVertexSchema.extend({
	id: z.string(),
	/** as:name: an optional human-readable name for this Principal, which a DID doesn't carry. It titles a party by a readable name instead of its DID and resolves as the display headline after rdfs:label. The field is `name` and not `label` because `label` is a reserved column name in a graph store, and `name` is a queryable column. */
	name: z.string().optional(),
	controller: z.string().optional(),
	publicKey: z.string().optional(),
	generatedAtTime: z.string(),
});

export type TPrincipal = z.infer<typeof PrincipalSchema>;
/** A Principal record as a typed read reads it: its type, and the schema its domain registers. */
export const PrincipalRecord = { label: PRINCIPAL_LABEL, schema: PrincipalSchema } satisfies TRecordType<z.ZodType>;

/** A principal as a row reads it: its DID, and the key it signs with where it declares one. */
export type TPrincipalRow = { id: string; publicKey?: string };

/** Returns a principal record's row. Throws for a record that isn't a principal's. */
export function principalRow(record: Record<string, unknown>): TPrincipalRow {
	const { id, publicKey } = PrincipalSchema.parse(record);
	return publicKey === undefined ? { id } : { id, publicKey };
}

/** The address of the principal `id` names, which a reference opens. */
export const principalAddress = (id: string): { persistedAs: string; id: string } => ({ persistedAs: PRINCIPAL_LABEL, id });

/** The graph query of the principals actuality holds, apart from its bound, which its reader states. */
export const principalsQuery = (): { label: string } => ({ label: PRINCIPAL_LABEL });
