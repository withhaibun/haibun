/**
 * The check a store makes of what a unit's parts change: against the properties and edges that a type's own steps write alone, and against the writes the contract of the
 * step in progress allows. A write outside the contract is added to the step's refused writes, which the step's record lists, and the unit isn't written. Each part of a
 * unit within the contract is added to the step's written records, except a record of what actuality did.
 */
import type { TStepWrites } from "../../steps/domains/contract.js";
import { writesOutside, type TPartChanges } from "../derivations/contract-writes.js";
import type { TPartDeclaration } from "../derivations/edge-declarations.js";
import { levelMovedRefusal, refuseEngineWrite, refuseLevelBeyond, refuseUnderivedId, refuseUnprovedSigner } from "../domains/engine-writes.js";
import { WriteOutsideContract } from "../domains/unit.js";

/** Refuses a unit whose parts change a property or an edge that its type's own steps write alone (`refuseEngineWrite`) or name a party to sign as that the call doesn't act as (`refuseUnprovedSigner`), or have a record read more widely than it was prepared for (`refuseLevelBeyond`), or move a record whose id states its level (`levelMovedRefusal`), by the declarations that `declarationOf` returns, or take an id the store derives (`refuseUnderivedId`), or change what `writes`
 *  doesn't allow, and adds each change outside them to the step's refused writes.
 *  A step that writes the types of the units it gives the store reads those types from the unit's parts. A unit within them adds
 *  each of its parts to the step's written records, except a record whose type records what actuality did, such as a LogMessage the
 *  step logs. Actuality writes such records during every step. An assumed step's claims reason over every record of each written type.
 *  A write outside a step, or in a step on the contracts baseline, isn't checked. */
export function assertWritesWithin(parts: readonly TPartChanges[], writes: TStepWrites | undefined, declarationOf: (label: string) => TPartDeclaration | undefined): void {
	for (const { label, id, changed, signers = [], beyond, moved, underived } of parts) {
		refuseEngineWrite(declarationOf(label), label, id, changed);
		if (underived === true) refuseUnderivedId(label, id);
		for (const signer of signers) refuseUnprovedSigner(label, id, signer);
		if (beyond !== undefined) refuseLevelBeyond(label, id, beyond);
		if (moved !== undefined) throw levelMovedRefusal(label, id, moved);
	}
	if (writes === undefined) return;
	// A step that writes the types of the units it gives the store writes each part's type whole, as it writes a product.
	const allowed = writes.unitsGiven ? { ...writes, products: [...writes.products, ...parts.map(({ label }) => label)] } : writes;
	const outside = parts.flatMap((part) => writesOutside(part, allowed));
	if (outside.length === 0) {
		writes.written.push(...parts.filter((part) => part.observesActuality !== true).map(({ label, id }) => ({ label, id })));
		return;
	}
	writes.refused.push(...outside);
	throw new WriteOutsideContract(writes.step, outside);
}
