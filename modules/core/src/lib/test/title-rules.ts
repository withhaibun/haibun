/**
 * The rule of a record's title: a type states which of its fields or edges titles its records, so a graph, a list, a picker and a link show each record in
 * words a reader knows rather than by its id.
 */
import { contentFieldsOf, SIGNED_BODY_KIND, type THypermediaTopology } from "../domains/domain-topology.js";
import { LinkRelations } from "../domains/link-relations.js";
import { HAS_BODY_EDGE } from "../domains/record-labels.js";
import { isPersisted, type TDomainDefinition } from "../domains/resources.js";
import { titledByOf } from "../domains/title-sources.js";

/** The start of the media types a reader reads as text. */
const TEXT_MEDIA = "text/";

/** Whether a type holds text a reader reads, which titles a record that states no other title: content of a text media type, or content that states none, apart from a signed document. */
const holdsText = (properties: THypermediaTopology["properties"]): boolean =>
	contentFieldsOf(properties).some(({ mediaType, kind }) => kind !== SIGNED_BODY_KIND && mediaType.startsWith(TEXT_MEDIA)) ||
	Object.values(properties).includes(LinkRelations.CONTENT.rel);

/** Whether a type owns a part whose text titles its owner: any owned part, apart from the Bodies that hold a content field's own text. */
const ownsTitlingPart = ({ properties, edges = {} }: THypermediaTopology): boolean =>
	Object.entries(edges).some(([edge, { owns }]) => owns === true && !(edge === HAS_BODY_EDGE && contentFieldsOf(properties).length > 0));

/** The label of each type of `definitions` that states nothing that titles its records: no `displayLabel`, no name, no text of its own, and no owned part, whose text titles its owner. */
export function untitledTypes(definitions: readonly TDomainDefinition[]): string[] {
	const untitled = definitions.flatMap(({ topology }) =>
		!isPersisted(topology) || titledByOf(topology) !== undefined || holdsText(topology.properties) || ownsTitlingPart(topology) ? [] : [topology.persistedAs],
	);
	return [...new Set(untitled)].sort();
}
