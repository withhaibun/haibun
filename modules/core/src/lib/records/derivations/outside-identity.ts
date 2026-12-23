/**
 * The identities a record states outside the store, under `sameAs`. Each is an IRI that any reader of the record can use, so the
 * address of a file on one computer isn't one: a reader elsewhere can't open it, and it names a path of the computer that wrote it.
 */
// C-DECISION: the stores refuse the write, and the schema of `sameAs` doesn't, so a record a store already holds with such an address still
// reads, and a write that leaves its `sameAs` out still updates it.
import { LinkRelations } from "../../domains/link-relations.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { isLocalFileAddress } from "../../domains/web-address.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import type { TStatedPart } from "./unit-parts.js";

const SAME_AS = LinkRelations.SAME_AS.rel;

/** Why a write that states the address of a local file as an identity of its record is refused. */
export const LOCAL_FILE_ISSUE = "local-file";

/** Throws for a part whose `sameAs` states the address of a local file, as a field's value or as the id of the record an edge reaches. */
export function refuseLocalFileIdentity({ label, id, fields, edges }: Pick<TStatedPart, "label" | "id" | "fields" | "edges">): void {
	const stated = [fields[SAME_AS], edges.filter(({ rel }) => rel === SAME_AS).map((edge) => edge.id)].flat(2);
	const local = stated.find((value) => typeof value === "string" && isLocalFileAddress(value));
	if (local === undefined) return;
	throw new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: SAME_AS, issue: LOCAL_FILE_ISSUE },
		{ do: REMEDY.edit, field: SAME_AS },
		`${label} ${id} gives ${JSON.stringify(local)} as its ${SAME_AS}, the address of a file on one computer, which other readers can't open. Give an address the resource is hosted at, or leave ${SAME_AS} out`,
	);
}
