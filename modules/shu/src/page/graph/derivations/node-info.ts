/** What the graph scene states of a node and an edge under the pointer, and what a node's depth encodes. */
import { formatInstant, readerZone } from "../../derivations/time-format.js";
import { isSchemaType, schemaHoverText } from "../../../derivations/ontology-projection.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";

/** What a node's depth encodes, in one place so the hover overlay and the "label as z factor" chip can't disagree: under the connections basis its degree;
 *  otherwise its time, labelled by the field `__t` came from. `display` is the full hover form; `chip` is the compact chip form, undefined where the chip reads the name. */
export function zFactorOf(n: FGNode, zBasis: string): { display: string; chip: string | undefined } {
	if (zBasis === "connections") {
		// The pipeline counts a node's degree on the feed under this basis; a node built before that feed shows its name.
		if (n.__degree === undefined) return { display: "connections aren't counted yet", chip: undefined };
		return { display: `${n.__degree} connections`, chip: `${n.__degree}` };
	}
	// The pipeline sets the time and the field it came from together, from the same subject time.
	if (n.__t === undefined || n.__tField === undefined) return { display: "time isn't recorded", chip: undefined };
	const date = formatInstant(new Date(n.__t).toISOString(), new Date(), readerZone());
	return { display: `${n.__tField} ${date}`, chip: date };
}

/** The essentials of the node under the pointer: its label, its type and what its depth encodes, or the vocabulary that declares a schema term, which is timeless;
 *  then its full DID/URN identifier, email, revocation state, and description, on the lines below, where its record states them. */
export function hoverText(n: FGNode, zBasis: string): string {
	const essentials = isSchemaType(n.type) ? schemaHoverText(n) : `${n.name} · ${n.type} · ${zFactorOf(n, zBasis).display}`;
	const lines = [essentials];
	if (!isSchemaType(n.type)) {
		if (n.id !== n.name && (n.id.startsWith("did:") || n.id.startsWith("urn:"))) lines.push(n.id);
		const email = n.properties?.email;
		if (typeof email === "string" && email.length > 0 && !essentials.includes(email)) lines.push(email);
		const revoked = n.properties?.[LinkRelations.REVOKED.rel];
		if (revoked !== undefined && revoked !== null && revoked !== false && revoked !== "") lines.push(`revoked: ${String(revoked)}`);
	}
	const description = n.properties?.[LinkRelations.DESCRIPTION.rel];
	if (typeof description === "string") lines.push(description);
	return lines.join("\n");
}

/** An edge as a hover states it: its ends, named by `nameOf` where the graph holds the end, and its predicate. */
export function linkText(l: FGLink, nameOf: (id: string) => string | undefined): string {
	const named = (end: string | FGNode): string => nameOf(linkEndId(end)) ?? linkEndId(end);
	return `${named(l.source)} ${l.predicate} ${named(l.target)}`;
}
