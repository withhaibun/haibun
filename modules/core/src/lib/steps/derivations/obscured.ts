/**
 * An event, a record of actuality and a line's values with each secret value they state replaced by the obscured value. The events hub obscures an
 * event once, so every subscriber and every sink receives it obscured, and the store of actuality's own records obscures each record it writes.
 */
import type { TEventKind, THaibunEvent } from "../../domains/protocol.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { relOfProperty, type TEdgeDef, type THypermediaTopology, type TPropertyDef } from "../../domains/domain-topology.js";
import { NODE_KEY, type TMergeNode } from "../../records/domains/unit.js";
import { onOneLine, quotedTerm } from "../domains/quoted-term.js";
import { OBSCURED_VALUE } from "../domains/secrets.js";

/** The texts a secret value is written as: itself, as a form's body and an address encode it, as JSON escapes it, and as a line quotes it. */
function writtenForms(secret: string): string[] {
	// A lone surrogate has no encoding, so it is encoded as the replacement character, as a form's body encodes it.
	const encoded = encodeURIComponent(secret.toWellFormed());
	return [secret, encoded, new URLSearchParams([["", secret]]).toString().slice(1), JSON.stringify(secret).slice(1, -1), quotedTerm(onOneLine(secret)).slice(1, -1)];
}

/** Returns what replaces each secret value a text holds by the obscured value, in every form a secret is written as, longest first so a full
 *  address obscures before its host. An empty value doesn't name a secret. The forms are derived once for every text it obscures. */
function obscuring(secrets: readonly string[]): (text: string) => string {
	const forms = [...new Set(secrets.filter((secret) => secret !== "").flatMap(writtenForms))].sort((left, right) => right.length - left.length);
	return (text) => forms.reduce((obscured, form) => obscured.replaceAll(form, OBSCURED_VALUE), text);
}

/** A text with each secret value it holds replaced by the obscured value. */
export const obscuredText = (text: string, secrets: readonly string[]): string => obscuring(secrets)(text);

/** A value with every text it holds obscured, at any depth of its lists and objects. An object that states its own JSON, such as a URL, is read as
 *  that JSON, which is what an event sends of it. */
function obscuredValue(value: unknown, obscure: (text: string) => string): unknown {
	if (typeof value === "string") return obscure(value);
	if (Array.isArray(value)) return value.map((item) => obscuredValue(item, obscure));
	if (typeof value !== "object" || value === null) return value;
	if ("toJSON" in value && typeof value.toJSON === "function") return obscuredValue(value.toJSON(), obscure);
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, obscuredValue(item, obscure)]));
}

/** Returns `value` with every text it holds obscured, at any depth. */
export const obscuredData = <T>(value: T, secrets: readonly string[]): T => (secrets.length === 0 ? value : (obscuredValue(value, obscuring(secrets)) as T));

/** Whether a property holds what a step stated or produced: a text as its content, or a value whose own term doesn't say what it names, as the
 *  key of a store read does. */
const holdsText = (def: TPropertyDef | undefined): boolean => def !== undefined && (relOfProperty(def) === LinkRelations.CONTENT.rel || def === LinkRelations.VALUE.rel);

/** The type of the records an edge owns, which a node embeds under the edge. */
const ownedType = (edge: TEdgeDef | undefined): string | undefined => (edge?.owns === true && typeof edge.range === "string" ? edge.range : undefined);

/** A record of actuality as a write states it, with each secret value obscured in the content and the values of its type and of the records it owns, as
 *  each type's topology declares them. A name, a time, a status and an edge are left as they are, since a store refuses a record whose status is obscured. */
export function obscuredNode<Node extends TMergeNode>(node: Node, topologyOf: (label: string) => THypermediaTopology | undefined, secrets: readonly string[]): Node {
	if (secrets.length === 0) return node;
	const obscure = obscuring(secrets);
	const within = (held: unknown, label: string | undefined): unknown => {
		if (Array.isArray(held)) return held.map((item) => within(item, label));
		const topology = label === undefined ? undefined : topologyOf(label);
		if (topology === undefined || typeof held !== "object" || held === null) return held;
		const obscuredField = ([field, value]: [string, unknown]) => [
			field,
			holdsText(topology.properties[field]) ? obscuredValue(value, obscure) : within(value, ownedType(topology.edges?.[field])),
		];
		return Object.fromEntries(Object.entries(held).map(obscuredField));
	};
	return within(node, node[NODE_KEY.type]) as Node;
}

/** The fields of an event of the kind `Kind`. */
type TFieldOf<Kind extends TEventKind, Event = Extract<THaibunEvent, { kind: Kind }>> = Event extends unknown ? keyof Event : never;

const NAMES_AN_EVENT = ["id", "source", "emitter", "level", "accessLevel", "kind"] as const;
/** The fields that aren't obscured, by the event's kind: what names the event, what ran it, and what addresses a file or a stored thing. */
// C-DECISION: an address isn't obscured, since a link to an obscured address doesn't open its file, and a feature's trace states store keys and digests
// that a later run compares. Every other field is obscured, so a field added to an event is obscured unless it is named here.
const KEPT: { [Kind in TEventKind]: readonly TFieldOf<Kind>[] } = {
	lifecycle: [...NAMES_AN_EVENT, "type", "stage", "status", "verdict", "stepperName", "actionName", "featurePath", "featureSourcePath", "trace"],
	log: NAMES_AN_EVENT,
	artifact: [...NAMES_AN_EVENT, "artifactType", "mimetype", "path"],
	control: [...NAMES_AN_EVENT, "signal"],
	blip: [...NAMES_AN_EVENT, "name", "seqPath"],
};

/** An event with each secret value obscured in every field but those KEPT names for its kind. It is returned unchanged while actuality doesn't hold a
 *  secret. */
export function obscuredEvent(event: THaibunEvent, secrets: readonly string[]): THaibunEvent {
	if (secrets.length === 0) return event;
	const obscure = obscuring(secrets);
	const kept: readonly string[] = KEPT[event.kind];
	return Object.fromEntries(Object.entries(event).map(([field, value]) => [field, kept.includes(field) ? value : obscuredValue(value, obscure)])) as THaibunEvent;
}
