/**
 * Which types a reader annotates (reactions-and-tags.md, step 4): every persisted type whose records are things a person reads, as
 * the declarations state them, rather than a list. A type is plumbing where it is telemetry (`instrumentation`), as a log line or a run's
 * artifact is, where a protocol or a store keeps its records to do its work (`plumbing`), as a Body or a session's key is, where core or
 * its declarations hold its records (`heldBy`), and where its records annotate another record: a record whose level its target bounds, as a
 * reaction's or a tagging's is, holds content of its own where it is read for itself, as a Note is, and annotates its target otherwise.
 */
// U-DECISION: annotatability is derived from the declarations, replacing the topology's opt-in `annotatable` trait, so every type a
// person reads, an Action, a Person, a Proposal, a credential or an EARL assertion of a test among them, offers its reactions and
// tags without a list to keep. A record of what actuality did is read and discussed, so `observesActuality` alone doesn't exclude it,
// and a record another owns, as an email owns its attachments, is read for itself where it is a File, so owning alone doesn't either.
import type { TDomainDefinition } from "./domain-definition.js";
import { contentFieldsOf, type THypermediaTopology } from "./domain-topology.js";
import { isPersisted } from "./resources.js";

// X-DECISION: naming whoever made a record (`recallBy`) doesn't make it an annotation, since a claim, such as an EARL assertion or an
// extracted relation, names its maker and is read for itself. A reaction and a tagging annotate another record through the target that
// bounds their level.
/** Whether `topology`'s records annotate another record: their target bounds their level and their type declares its content fields empty. */
const annotatesAnother = (topology: THypermediaTopology): boolean =>
	Object.values(topology.edges === undefined ? {} : topology.edges).some((edge) => edge.boundsLevel === true) && contentFieldsOf(topology.properties).length === 0;

/** Returns the labels of the types among `definitions` that a reader annotates, each once. */
export function annotatableTypes(definitions: readonly TDomainDefinition[]): string[] {
	const topologies = definitions.flatMap(({ topology }) => (isPersisted(topology) ? [topology] : []));
	const annotatable = topologies.filter(
		(topology) => topology.instrumentation !== true && topology.plumbing !== true && topology.heldBy === undefined && !annotatesAnother(topology),
	);
	return [...new Set(annotatable.map(({ persistedAs }) => persistedAs))];
}
