import { HYPERMEDIA } from "../domains/protocol.js";
import { NOTE_LABEL } from "../domains/resources.js";
import { NAMESPACE } from "../domains/vocabularies.js";
import { NODE_KEY, referenceTo } from "../records/domains/unit.js";
import { recordIri } from "../records/derivations/record-iri.js";

/** Values of a field that holds any JSON, each of which a document of records would state otherwise if it read the value as a list, a reference or a record. */
export const JSON_VALUES: readonly unknown[] = [
	["one"],
	[["one"], []],
	[],
	`${NAMESPACE.schema}Monday`,
	{ [NODE_KEY.id]: recordIri(NOTE_LABEL, "a") },
	{ note: referenceTo(NOTE_LABEL, "a"), list: [referenceTo(NOTE_LABEL, "b")] },
	{ [NODE_KEY.type]: NOTE_LABEL, id: "a", inReplyTo: ["b"], [HYPERMEDIA.LINKS]: { self: { method: "Stepper-read" } } },
	{ nested: { none: null, number: 1.5, held: false } },
	0,
	false,
	null,
];
