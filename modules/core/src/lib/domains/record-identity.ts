/**
 * What identifies the records of a type, as its topology declares it (`THypermediaTopology.identity`). A type states one form or several, in the order a store tries
 * them, and `records/derivations/record-id.ts` makes every id from them, so no step or import writes an id's text.
 */
import * as z from "zod";

/** States that an outside name is its own source: whoever holds the mailbox, the web address or the DID that it is states it, so two sources can't give it to two things. */
export const ITSELF = "itself";

const FieldsSchema = z.array(z.string()).min(1).readonly();

/** The fields whose values together identify a record. Its id is the content address of its type and those values. */
const KeyFormSchema = z.strictObject({ key: FieldsSchema });
/** An id this instance makes, which nothing else in the record states. */
const MadeFormSchema = z.strictObject({ made: z.literal(true) });
/**
 * A name from outside in the field `named`, with the source that states it. Where the name is its own source (`ITSELF`), the id is the name. Otherwise `by` lists the fields and edges that can
 * state the source, the first that a record states being its source, and the id is the content address of the type, the source and the name. `apart` lists the fields that set records of one
 * name from one source apart where a record states them, such as an occurrence of an event, or a digest where one name has two contents. A record that states one of those needn't state a name.
 */
const NamedFormSchema = z.strictObject({ named: z.string(), by: z.union([z.literal(ITSELF), FieldsSchema]), apart: FieldsSchema.optional() });
/** A part of another record. Its id is the content address of its type, the other record's type and id, and what sets it apart from the other parts of that record (`idFromRecord`). */
const PartFormSchema = z.strictObject({ part: z.literal(true) });

export const IdentityFormSchema = z.union([KeyFormSchema, MadeFormSchema, NamedFormSchema, PartFormSchema]);
export type TIdentityForm = z.infer<typeof IdentityFormSchema>;
export type TNamedForm = z.infer<typeof NamedFormSchema>;
/** The forms of a type's identity, at least one. */
export type TRecordIdentity = readonly [TIdentityForm, ...TIdentityForm[]];

/** The identity of a type whose records' ids this instance makes. */
export const MADE_HERE: TRecordIdentity = [{ made: true }];
/** The identity of a type whose records are parts of other records. */
export const PART_OF_RECORD: TRecordIdentity = [{ part: true }];
/** Returns the identity of a type whose record is named by `field`, which is its own source. */
export const namedByItself = (field: string): TRecordIdentity => [{ named: field, by: ITSELF }];

/** Returns the fields and edges that a form reads. */
export function fieldsOfForm(form: TIdentityForm): readonly string[] {
	if ("key" in form) return form.key;
	if ("named" in form) return [form.named, ...(form.by === ITSELF ? [] : form.by), ...(form.apart ?? [])];
	return [];
}

/** Returns the forms by which a record's fields give its id, which a store derives and compares with an id that a write states. */
export const derivingForms = (identity: TRecordIdentity): readonly TIdentityForm[] => identity.filter((form) => "key" in form || "named" in form);

/** Returns the fields whose value alone names a record, a name that is its own source. */
export const selfNamedFields = (identity: TRecordIdentity): string[] => identity.flatMap((form) => ("named" in form && form.by === ITSELF ? [form.named] : []));

/** Returns a form in words. */
function formSaid(form: TIdentityForm): string {
	if ("key" in form) return form.key.join(" and ");
	if ("made" in form) return "an id this instance makes";
	if ("part" in form) return "the record it is a part of";
	const apart = form.apart === undefined ? "" : `, with ${form.apart.join(" and ")} where stated`;
	return form.by === ITSELF ? `${form.named}${apart}` : `${form.named} as ${form.by.join(" or ")} states it${apart}`;
}

/** Returns what identifies a type's records in words, the forms apart. */
export const identitySaid = (forms: readonly TIdentityForm[]): string => forms.map(formSaid).join(", or ");
