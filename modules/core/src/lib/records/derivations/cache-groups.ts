/**
 * The groups that state what a kept response was made from, as HTTP Cache Groups name them (RFC 9875): one of each record the response states,
 * and one of each type whose records it lists. A change of a record drops the responses in the groups it changes.
 */
import { Access } from "../../domains/access-levels.js";
import { contentHash } from "../../domains/content-address.js";
import { LinkRelations } from "../../domains/link-relations.js";
import type { TQuad, TQuadEdge, TRemoved } from "../../steps/domains/quad-types.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { readIdOf } from "./record-iri.js";

/** The most groups that state what one response was made from, which leaves one of the 32 a response may name for the group of its instance. Every cache that implements the groups supports 32, each of up to 32 characters (RFC 9875, section 2). */
export const MOST_GROUPS = 31;
/** The characters of a hash that name a group, which hold 132 bits of it. */
const GROUP_CHARACTERS = 22;

const groupOf = (kind: string, named: string): string => contentHash(`${kind} ${named}`).slice(0, GROUP_CHARACTERS);
/** The group of the responses that state the record `name`. */
export const recordGroup = (name: TRecordName): string => groupOf("record", curieOf(name));
/** The group of the responses that a change of any record of the type `label` changes. */
export const typeGroup = (label: string): string => groupOf("type", label);

/** The group of every response that the instance at `origin` lets a shared cache keep. */
export const instanceGroup = (origin: string): string => groupOf("instance", origin);

/** Returns the groups of a response that states `records`, or undefined where no set of groups covers it: a change of one of its types isn't
 *  announced, as `announces` states, or its records are of more types than a response may name. A type with more records than fit is named by its type. */
export function groupsOfRecords(records: readonly TRecordName[], announces: (label: string) => boolean): string[] | undefined {
	const named = [...new Map(records.map((name) => [curieOf(name), name] as const)).values()];
	if (named.some(({ label }) => !announces(label))) return undefined;
	const groups = named.length <= MOST_GROUPS ? named.map(recordGroup) : [...new Set(named.map(({ label }) => label))].map(typeGroup);
	return groups.length <= MOST_GROUPS ? groups : undefined;
}

/** Returns the records that a read of `name` with its `edges` states: the record, and each that an edge reaches. */
export const recordsStated = (name: TRecordName, edges: readonly TQuadEdge[]): TRecordName[] => [
	name,
	...edges.flatMap(({ target }) => (typeof target["@type"] === "string" ? [{ label: target["@type"], id: readIdOf(target) }] : [])),
];

/** What a change drops: the groups it changes, and whether a reader of a kept response could no longer read what it states. */
export type TDropped = { readonly groups: ReadonlySet<string>; readonly withdraws: boolean };

/** Returns what the change that `quads` state drops: each record they state, its type, and each record their edges reach. */
export function droppedByQuads(quads: readonly TQuad[]): TDropped {
	const groups = quads.flatMap(({ subject, namedGraph, object, objectType }) => [
		recordGroup({ label: namedGraph, id: subject }),
		typeGroup(namedGraph),
		...(objectType === undefined ? [] : [recordGroup({ label: objectType, id: String(object) })]),
	]);
	return { groups: new Set(groups), withdraws: quads.some(({ predicate, object }) => predicate === LinkRelations.ACCESS_LEVEL.rel && object === Access.confidential) };
}

/** Returns what a removal of `removed` drops: each record, its type, and the record that a removed edge reached. */
export const droppedByRemoval = (removed: readonly TRemoved[]): TDropped => ({
	groups: new Set(removed.flatMap(({ edge, ...name }) => [recordGroup(name), typeGroup(name.label), ...(edge === undefined ? [] : [recordGroup(edge)])])),
	withdraws: removed.some(({ edge }) => edge === undefined),
});
