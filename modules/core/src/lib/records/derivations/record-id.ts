/**
 * The ids of records. Every id a store holds is made here from the identity its type declares (`TRecordIdentity`), so a write in a page, a step, an import and an update of stored records
 * give one thing one id, and two sources can't give two things one. An id states no store, no path of a host's own and no level, so two stores make the same id for the same thing.
 */
import { contentAddress } from "../../domains/content-address.js";
import { identitySaid, ITSELF, type TIdentityForm, type TNamedForm, type TRecordIdentity } from "../../domains/record-identity.js";
import { isReference, NODE_KEY, recordOfCurie, referenceTo, type TNode, type TRecordName, type TReference } from "../domains/unit.js";

type TFields = Readonly<Record<string, unknown>>;

/** Returns a value of a field as a content address reads it, and as a write compares it with the held one: a reference as the typed CURIE it states, which names the record's type and its id, a list of one value as that value, as a read
 *  states an edge's one target in a list, and a list of values each so. */
export const statedValueOf = (value: unknown): unknown =>
	Array.isArray(value) ? (value.length === 1 ? statedValueOf(value[0]) : value.map(statedValueOf)) : isReference(value) ? value[NODE_KEY.id] : value;

const states = (node: TFields, field: string): boolean => node[field] !== undefined && node[field] !== null;

/** Returns the name in `field` that is its own source, as the id of its record. */
function ownName(label: string, field: string, node: TFields): string {
	const stated = [node[field]].flat();
	const [only] = stated;
	const value = stated.length > 1 ? stated : isReference(only) ? recordOfCurie(only[NODE_KEY.id])?.id : only;
	if (typeof value !== "string" || value.trim() === "")
		throw new Error(`a ${label} record's id comes from its ${field} field, which must be non-empty text, and this record has ${JSON.stringify(value)}`);
	return value;
}

/** The id that a node's fields give, with the fields it is made of. */
type TGivenId = { readonly id: string; readonly fields: readonly string[] };

/** Returns the content address of a `label` record by `fields`, after the texts `before`. */
const addressBy = (label: string, node: TFields, fields: readonly string[], before: readonly string[] = []): TGivenId => ({
	id: contentAddress(label, [...before, ...fields.map((field) => (states(node, field) ? statedValueOf(node[field]) : null))]),
	fields: fields.filter((field) => states(node, field)),
});

/** Returns the id an outside name gives, or undefined where the node doesn't state the name or what sets it apart, or states no source of it. */
function namedId(label: string, { named, by, apart = [] }: TNamedForm, node: TFields): TGivenId | undefined {
	if (![named, ...apart].some((field) => states(node, field))) return undefined;
	if (by === ITSELF) return { id: ownName(label, named, node), fields: [named] };
	const source = by.find((field) => states(node, field));
	return source === undefined ? undefined : addressBy(label, node, [source, named, ...apart], [source]);
}

/** Returns the id a form gives, or undefined where the node doesn't state what the form reads. */
function idByForm(label: string, form: TIdentityForm, node: TFields): TGivenId | undefined {
	if ("named" in form) return namedId(label, form, node);
	if (!("key" in form) || !form.key.every((field) => states(node, field))) return undefined;
	return addressBy(label, node, [...form.key, ...(form.apart ?? [])]);
}

/** Returns the id that the fields of a `label` record give, by the first form of its identity whose fields the node states, with those fields, or undefined where it states those of none. */
export function givenId(label: string, identity: readonly TIdentityForm[], node: TFields): TGivenId | undefined {
	for (const form of identity) {
		const id = idByForm(label, form, node);
		if (id !== undefined) return id;
	}
	return undefined;
}

/** Returns the id of `givenId` alone. */
export const identifiedBy = (label: string, identity: readonly TIdentityForm[], node: TFields): string | undefined => givenId(label, identity, node)?.id;

/** Returns the id that the fields of a `label` record give, as `identifiedBy` does, for a writer that names the record before it writes it. Throws where the node doesn't state the fields of any
 *  form. */
export function derivedId(label: string, identity: TRecordIdentity, node: TFields): string {
	const id = identifiedBy(label, identity, node);
	if (id === undefined) throw new Error(identityMissingRefusal(label, identitySaid(identity)));
	return id;
}

/** Returns the id that `record` takes once each record its identity reads has the name that `renamed` holds by its earlier typed CURIE, or undefined where its fields don't give the id it has, as those of
 *  a record whose own update hasn't named it don't. `linked` holds the references of each of its edges: a writer can state a record that identifies another as a reference or as its id alone. */
export function idOnceRenamed(
	record: TNode,
	linked: Readonly<Record<string, readonly TReference[]>>,
	held: string,
	identity: TRecordIdentity,
	renamed: ReadonlyMap<string, TRecordName>,
): string | undefined {
	const label = String(record[NODE_KEY.type]);
	const statedBy = (state: (reference: TReference) => unknown, names: ReadonlyMap<string, TRecordName>): TFields => {
		const named = (each: TReference): TReference => {
			const name = names.get(each[NODE_KEY.id]);
			return name === undefined ? each : referenceTo(name.label, name.id);
		};
		return { ...record, ...Object.fromEntries(Object.entries(linked).map(([field, references]) => [field, references.map((each) => state(named(each)))])) };
	};
	const forms = [(each: TReference): unknown => each, (each: TReference): unknown => recordOfCurie(each[NODE_KEY.id])?.id];
	const given = forms.find((state) => identifiedBy(label, identity, statedBy(state, new Map())) === held);
	return given === undefined ? undefined : identifiedBy(label, identity, statedBy(given, renamed));
}

/**
 * Returns the id of the `label` record that is a part of another record, such as the Body of a File or the Schedule of an Event: the content address of the other record's type and id, and of what
 * sets the part apart from the others of that record. Records of two types can have one id, so the id of a part states its owner's type too.
 */
export const idFromRecord = (label: string, { label: of, id }: TRecordName, ...apart: readonly unknown[]): string => contentAddress(label, [of, id, ...apart]);

/** Returns a new id, for a record that nothing it states identifies: a UUID URN (RFC 9562). */
export const madeId = (): string => `urn:uuid:${crypto.randomUUID()}`;

/** The refusal of a record that doesn't state what identifies it. */
export const identityMissingRefusal = (label: string, said: string): string => `a ${label} record is identified by ${said}, and this record doesn't state it. Set those fields.`;
/** The refusal of a write that doesn't state what identifies its record, naming the write's verb. */
export const identityMissingWriteRefusal = (label: string, said: string, verb: string): string =>
	`a ${label} record is identified by ${said}, and this ${verb} doesn't state it. Include those fields, and the store makes the id.`;
/** The refusal of a stated id that isn't the one a record's fields give. */
export const derivedIdMismatchRefusal = (label: string, said: string, derived: string, stated: string): string =>
	`a ${label} record is identified by ${said}, which gives the id ${derived}, but this record gives the id ${stated}. Leave the id out.`;
