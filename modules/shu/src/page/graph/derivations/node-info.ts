/** What the graph scene states of a node and an edge under the pointer, and what a node's depth encodes. */
import { formatInstant, readerZone } from "../../derivations/time-format.js";
import { isSchemaType, schemaHoverText } from "../../../derivations/ontology-projection.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { isReference, revokedAt } from "./node-presenters.js";

/** What separates the essentials a node states: its name, its type and what its depth encodes. */
export const NODE_SEPARATOR = " · ";

/** What a node states in place of its time: a reference, whose record the reader's read didn't return, and a record that states no time. */
export const NO_READABLE_RECORD = "no readable record";
export const TIME_NOT_RECORDED = "time isn't recorded";

/** What a node's depth encodes, in one place so the hover overlay and the "label as z factor" chip can't disagree: under the connections basis its degree;
 *  otherwise its time, labelled by the field `__t` came from. `display` is the full hover form; `chip` is the compact chip form, undefined where the chip reads the name. */
export function zFactorOf(n: FGNode, zBasis: string): { display: string; chip: string | undefined } {
	if (zBasis === "connections") {
		// The pipeline counts a node's degree on the feed under this basis; a node built before that feed shows its name.
		if (n.__degree === undefined) return { display: "connections aren't counted yet", chip: undefined };
		return { display: `${n.__degree} connections`, chip: `${n.__degree}` };
	}
	// A reference stands for a record its reader's read didn't return, so the page holds no time of it, and it states that instead of a time.
	if (isReference(n)) return { display: NO_READABLE_RECORD, chip: undefined };
	// The pipeline sets the time and the field it came from together, from the same subject time.
	if (n.__t === undefined || n.__tField === undefined) return { display: TIME_NOT_RECORDED, chip: undefined };
	const date = formatInstant(new Date(n.__t).toISOString(), new Date(), readerZone());
	return { display: `${n.__tField} ${date}`, chip: date };
}

/** The essentials of the node under the pointer: its name, its type and what its depth encodes, or the vocabulary that declares a schema term, which is timeless;
 *  then its id where the name isn't it, when it was revoked, and its description, on the lines below, where its record states them. */
export function hoverText(n: FGNode, zBasis: string): string {
	const description = n.properties?.[LinkRelations.DESCRIPTION.rel];
	const revoked = revokedAt(n);
	const lines = isSchemaType(n.type)
		? [schemaHoverText(n)]
		: [
				[n.name, n.type, zFactorOf(n, zBasis).display].join(NODE_SEPARATOR),
				...(n.id === n.name ? [] : [n.id]),
				...(n.note?.lines ?? []).map(({ whole }) => whole),
				...(revoked === undefined ? [] : [`${SYMBOLS[BADGE_STATE.revoked].label}: ${String(revoked)}`]),
			];
	return [...lines, ...(typeof description === "string" ? [description] : [])].join("\n");
}

/** An edge as a hover states it: its ends, named by `nameOf` where the graph holds the end, and its predicate. */
export function linkText(l: FGLink, nameOf: (id: string) => string | undefined): string {
	const named = (end: string | FGNode): string => nameOf(linkEndId(end)) ?? linkEndId(end);
	return `${named(l.source)} ${l.predicate} ${named(l.target)}`;
}
