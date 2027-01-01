/**
 * The groups that state what a kept response was made from, as HTTP Cache Groups name them (RFC 9875): one of each record the response states,
 * and one of the type whose records it lists. A change of a record drops the responses in the groups it changes.
 */
import { Access, visibilityOf } from "../../domains/access-levels.js";
import { contentHash } from "../../domains/content-address.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { CHANGES_ANNOUNCED, type TChangesAnnounced, type TQuad, type TQuadEdge, type TRemoved } from "../../steps/domains/quad-types.js";
import { DOMAIN_LABEL } from "../domains/domain-record.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { readIdOf } from "./record-iri.js";

/** The most groups that state what one response was made from, which leaves one of the 32 a response may name for the group of its instance. Every cache that implements the groups supports 32, each of up to 32 characters (RFC 9875, section 2). */
export const MOST_GROUPS = 31;
/** The characters of a hash that name a group, which hold 132 bits of it. */
const GROUP_CHARACTERS = 22;

const groupOf = (kind: string, named: string): string => contentHash(`${kind} ${named}`).slice(0, GROUP_CHARACTERS);
/** The group of the responses that state the record `name`. */
export const recordGroup = (name: TRecordName): string => groupOf("record", curieOf(name));
/** The group of the responses that list the records of the type `label`. */
export const typeGroup = (label: string): string => groupOf("type", label);

/** The group of the responses that state which types have a record that every reader reads. */
export const TYPES_GROUP = groupOf("types", "");

/** The group of the responses that state a record derived from the declarations. */
export const DECLARED_GROUP = groupOf("declared", "");

/** The group of every response that the instance at `origin` lets a shared cache keep. */
export const instanceGroup = (origin: string): string => groupOf("instance", origin);

/** Returns the groups of a response that states `records`, and that is of the record `of` or lists the records of the type `listed` where it names one, or undefined where no groups cover it: the events don't announce
 *  each change of one of its types, as `announced` states, or it states more records than a response may name. */
// C-DECISION: one group names every record derived from the declarations, since a declaration changes records beside the one it adds: a property states each type that declares it. The record a response is of has its
// own group too, which the change of a stored record that links it drops.
export function groupsOfRecords(
	records: readonly TRecordName[],
	announced: (label: string) => TChangesAnnounced | undefined,
	{ of, listed }: { of?: TRecordName; listed?: string } = {},
): string[] | undefined {
	const groups = new Set(of === undefined ? [] : [recordGroup(of)]);
	const named = [...(listed === undefined ? [] : [{ label: listed, group: typeGroup(listed) }]), ...records.map((record) => ({ label: record.label, group: recordGroup(record) }))];
	for (const { label, group } of named) {
		const by = announced(label);
		if (by === undefined) return undefined;
		groups.add(by === CHANGES_ANNOUNCED.each ? group : DECLARED_GROUP);
	}
	return groups.size <= MOST_GROUPS ? [...groups] : undefined;
}

/** Returns the records that a read of `name` with its `edges` states: the record, and each that an edge reaches. */
export const recordsStated = (name: TRecordName, edges: readonly TQuadEdge[]): TRecordName[] => [
	name,
	...edges.flatMap(({ target }) => (typeof target["@type"] === "string" ? [{ label: target["@type"], id: readIdOf(target) }] : [])),
];

/** What a change drops: the groups it changes, and whether a reader of a kept response could no longer read what it states. */
export type TDropped = { readonly groups: ReadonlySet<string>; readonly withdraws: boolean };

/** Returns what the change that `quads` state drops: each record they state that every reader may read, the lists of its type, the list of types and each record its edges reach, each response of derived records where they state a declared domain, and each record they make confidential. */
// C-DECISION: a change of a confidential record drops no list. A kept response doesn't state such a record, and a list that the cache asks for again would tell every reader when one changed. A
// record made confidential drops each response that named it, a list too, since a list names each record it states.
export function droppedByQuads(quads: readonly TQuad[]): TDropped {
	const withdrawn = quads.filter(({ predicate, object }) => predicate === LinkRelations.ACCESS_LEVEL.rel && object === Access.confidential);
	const readByAll = quads.filter(({ accessLevel }) => visibilityOf(accessLevel) !== Access.confidential);
	const groups = [
		...withdrawn.map(({ subject, namedGraph }) => recordGroup({ label: namedGraph, id: subject })),
		...readByAll.flatMap(({ subject, namedGraph, object, objectType }) => [
			recordGroup({ label: namedGraph, id: subject }),
			typeGroup(namedGraph),
			TYPES_GROUP,
			...(namedGraph === DOMAIN_LABEL ? [DECLARED_GROUP] : []),
			...(objectType === undefined ? [] : [recordGroup({ label: objectType, id: String(object) })]),
		]),
	];
	return { groups: new Set(groups), withdraws: withdrawn.length > 0 };
}

/** Returns what a removal of `removed` drops: each record, which a list that states it names too, and the record that a removed edge reached. */
export const droppedByRemoval = (removed: readonly TRemoved[]): TDropped => ({
	groups: new Set(removed.flatMap(({ edge, ...name }) => [recordGroup(name), ...(edge === undefined ? [] : [recordGroup(edge)])])),
	withdraws: removed.some(({ edge }) => edge === undefined),
});
