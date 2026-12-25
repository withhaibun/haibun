/**
 * A reference to what the store holds: an individual by its address, or a type by its name, and the remedy that opens either. Every
 * surface that names a record names it by these, so a link, a pane, a statement, a refusal's remedy and an ask read one form.
 */
import * as z from "zod";
import type { TPart } from "./resources.js";
import type { TOpenRef } from "../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, type TCausedRefusal } from "./refusal-terms.js";
import { PartSchema } from "./web-annotation.js";

/**
 * What a reference denotes: one persisted individual or a type. Every surface that distinguishes the two uses these
 * words, so a link, a pane, a statement and an ask name the distinction the same way.
 */
export const DENOTES = { individual: "individual", type: "type" } as const;
/**
 * The same distinction in rendered documents. `<shu-ref kind>` holds it and the ref navigation reads it. Stored
 * documents already contain these words, so the words don't change. Each place that tests them reads them from here.
 */
export const REF_DENOTES = { individual: "entity", type: "domain" } as const;

/** The name of the remedy that opens a reference. */
export const OPEN_REF = "open";
/** The remedy that opens the reference `ref`. */
const openRemedy = (ref: TOpenedRef): TOpenRef => ({ do: OPEN_REF, ref });

/** The remedy that opens a domain. A refused read of a record that actuality doesn't hold opens the collection of the
 *  record's type, which lists the records actuality holds (CA1G6). A value that a domain rejects opens the domain, which
 *  states the values it takes. */
export const typeCollectionRemedy = (persistedAs: string): TOpenRef => openRemedy({ kind: REF_DENOTES.type, target: { domain: persistedAs } });

/** The refusal of a record that the instance doesn't hold for its caller, with the remedy that opens the collection of its type. */
export const unheldRefusal = ({ label, id }: { readonly label: string; readonly id: string }): TCausedRefusal => ({
	refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: label, id } },
	remedy: typeCollectionRemedy(label),
});

/** The remedy that opens an individual, such as a refusal's witness or a record whose state refused a step. */
export const individualRemedy = (address: { persistedAs: string; id: string }): TOpenRef =>
	openRemedy({ kind: REF_DENOTES.individual, target: { persistedAs: address.persistedAs, id: address.id } });

/** The remedy that opens the individual `address` names with the part `selector` selected, such as a passage of a Body. */
export const partRemedy = (address: { persistedAs: string; id: string }, selector: TPart): TOpenRef =>
	openRemedy({ kind: REF_DENOTES.individual, target: { persistedAs: address.persistedAs, id: address.id, selector } });

export const DOMAIN_INDIVIDUAL_ADDRESS = "individual-address";

/** An individual's address: the type it is persisted as and its id. Every surface names an individual by this pair. A
 *  caller that holds the address reads the individual directly. */
export const IndividualAddressSchema = z.object({
	persistedAs: z.string().describe("The type the individual is persisted as."),
	id: z.string().describe("The individual's id within that type."),
});
export type TIndividualAddress = z.infer<typeof IndividualAddressSchema>;

/** A reference a remedy opens: a type by its name, or an individual by its address, with the part of it selected where one is. */
export const OpenedRefSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal(REF_DENOTES.type), target: z.object({ domain: z.string().min(1) }) }),
	z.object({ kind: z.literal(REF_DENOTES.individual), target: IndividualAddressSchema.extend({ selector: PartSchema.optional() }) }),
]);
export type TOpenedRef = z.infer<typeof OpenedRefSchema>;

/** Returns the words that name what a reference opens: a type's name, or an individual's type and id. */
export const openedRefSaid = ({ kind, target }: TOpenedRef): string => (kind === REF_DENOTES.type ? target.domain : `${target.persistedAs} ${target.id}`);
declare module "./domains.js" {
	interface DomainTypes {
		[DOMAIN_INDIVIDUAL_ADDRESS]: TIndividualAddress;
	}
}
