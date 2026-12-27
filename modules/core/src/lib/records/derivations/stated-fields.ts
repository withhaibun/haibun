/**
 * Reads what a document states of a record's field as the value the record's type declares there. A document can state one value in several forms: a list of one value as the value, and a term
 * or an address by its IRI, as a reference or as a compact name. The type's declaration alone says which of them a record holds, so each reader of a document that states records reads a
 * value here.
 */
import type { ZodType } from "zod";
import { classFieldOf, classTextOf, nameIn, namespacesOfType, valueVocabOf, type TClassField } from "../../domains/context-terms.js";
import { type THypermediaTopology } from "../../domains/domain-topology.js";
import { holdsList, memberOf, unwrapToShape } from "../../domains/zod-unwrap.js";
import type { TRecordNamespace } from "../../domains/resource-identity.js";
import { isReference, NODE_KEY } from "../domains/unit.js";

export class StatedFields {
	private readonly shape: Readonly<Record<string, ZodType | undefined>>;
	private readonly namespaces: Record<string, string>;
	private readonly classes: TClassField | undefined;

	constructor(
		private readonly topology: THypermediaTopology,
		schema: ZodType,
	) {
		this.shape = unwrapToShape(schema) ?? {};
		this.namespaces = namespacesOfType(topology);
		this.classes = classFieldOf(topology);
	}

	/** Returns whether the type's schema holds `field`. */
	holds = (field: string): boolean => this.shape[field] !== undefined;

	/** Returns whether `field` holds a list. */
	holdsList = (field: string): boolean => {
		const schema = this.shape[field];
		return schema !== undefined && holdsList(schema);
	};

	/** Returns the fields that hold a list and that the type's schema requires. */
	requiredLists = (): string[] => Object.keys(this.shape).filter((field) => this.shape[field]?.isOptional() === false && this.holdsList(field));

	/** Returns the value of `field` that a document states as `stated`: a list where the field holds one, and each value in the form the field's schema takes. A field that the schema doesn't
	 *  hold is as the document states it. `records` names the instance whose records the document states, where it does. */
	read(field: string, stated: unknown, records?: TRecordNamespace): unknown {
		const schema = this.shape[field];
		if (schema === undefined || stated === null || stated === undefined) return stated;
		const values = [stated].flat().map((one: unknown) => this.valueOf(field, schema, one, records));
		return values.length !== 1 || holdsList(schema) || (Array.isArray(stated) && schema.safeParse(values).success) ? values : values[0];
	}

	// C-DECISION: a value a schema takes in more than one form, such as a text that is any IRI, is the IRI the document states, and a term of the field's own vocabulary is its name there. Each
	// form is one IRI, so none changes what the record states.
	/** Returns one value of `field` in the first form its schema takes: a reference as the term of the field's vocabulary, the IRI or its compact name, and a text as itself or its compact name. */
	private valueOf(field: string, schema: ZodType, stated: unknown, records: TRecordNamespace | undefined): unknown {
		const iri = isReference(stated) ? stated[NODE_KEY.id] : stated;
		if (typeof iri !== "string") return stated;
		if (this.classes?.field === field) return classTextOf(this.classes, iri);
		const member = memberOf(schema);
		const vocab = valueVocabOf(this.topology.properties[field], records);
		const term = vocab !== undefined && iri !== stated && iri.startsWith(vocab) ? [iri.slice(vocab.length)] : [];
		return [...(iri === stated ? [] : [stated]), ...term, iri, nameIn(this.namespaces, iri)].find((form) => member.safeParse(form).success) ?? iri;
	}
}
