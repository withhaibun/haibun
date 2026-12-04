/**
 * Who may remove a record its type attributes through an edge declared `recallBy` (reactions-and-tags.md, security 3): the principal
 * the edge reaches, as a tagger recalls their own tag, or the instance acting as itself. Another caller recalls the record by stating
 * when it stopped holding, `invalidatedAtTime`, which keeps it, so an agent doesn't propose it again.
 *
 * The same edge states who wrote the record, so a store attributes a write as it attributes a removal: a write that leaves the edge out
 * is attributed to its writer, and a write that states another principal there is refused, apart from the instance acting as itself, as
 * an inbox writes a reaction its verified sender sent.
 */
import { PRINCIPAL_LABEL } from "../../domains/record-labels.js";
import type { TEdgeDeclaration } from "./edge-declarations.js";
import type { TActingFor } from "../../domains/authority-types.js";
import { NODE_KEY, referencedIds, referenceTo, WRITE_VERB, type TNode, type TRecordName, type TWriteVerb } from "../domains/unit.js";

/** States why `acting` may not remove `name`, which `attributed` made; undefined where it may. A record without an attribution is
 *  removed as any record is. */
export function recallRefusal(name: TRecordName, attributed: readonly string[], acting: TActingFor | undefined): string | undefined {
	if (attributed.length === 0 || acting?.root === true) return undefined;
	if (acting !== undefined && attributed.includes(acting.controller)) return undefined;
	const caller = acting === undefined ? "a caller that didn't prove a key" : acting.controller;
	return `${name.label} "${name.id}" is attributed to ${attributed.join(", ")}, so ${caller} doesn't remove it: only whoever made it does. Recall it by stating its invalidatedAtTime`;
}

/** Returns the edges of `edges` that attribute a record to whoever made it, declared `recallBy`. */
export const recallRelsOf = (edges: Readonly<Record<string, { readonly recallBy?: boolean }>> | undefined): string[] =>
	edges === undefined ? [] : Object.entries(edges).flatMap(([rel, { recallBy }]) => (recallBy === true ? [rel] : []));

/** Who writes: whether the instance acts as itself, and the principal that a write leaving its attribution out names. The instance
 *  acting as itself names the principal it acts as, where it has one, and a caller that proved its key names that key; for an outside
 *  caller that didn't prove a key it is undefined. */
export type TWriter = { readonly asItself: boolean; readonly principal: string | undefined };

/** Returns the writer `acting` names, where the instance acting as itself is attributed to the principal `instancePrincipal` returns. */
export const writerOf = (acting: TActingFor | undefined, instancePrincipal: () => string | undefined): TWriter =>
	acting === undefined
		? { asItself: false, principal: undefined }
		: acting.root
			? { asItself: true, principal: instancePrincipal() }
			: { asItself: false, principal: acting.controller };

/** The edges of a type's declaration that a write's attribution reads: the types each reaches, and whether it names whoever made the record. */
type TAttributingEdges = Readonly<Record<string, Pick<TEdgeDeclaration, "ranges" | "recallBy">>>;
/** What a write's attribution reads of a type's declaration: the field that identifies a record, and its edges. */
type TAttributingDeclaration = { readonly id: string; readonly edges: TAttributingEdges };

/** Whether `node` names its record by its id, so it writes a record the store may hold rather than one its write creates. */
export const namesItsRecord = (node: TNode, declaration: { readonly id: string } | undefined): boolean =>
	(declaration !== undefined && node[declaration.id] !== undefined) || node[NODE_KEY.id] !== undefined;

/** Returns the edges of `edges` that name whoever made the record, each with what it reaches. */
const attributingOf = (edges: TAttributingEdges | undefined) => (edges === undefined ? [] : Object.entries(edges).filter(([, { recallBy }]) => recallBy));

/** Whether an edge that reaches `ranges` reaches a principal, so the store states the writer there: an edge to any record, whose
 *  declaration's ranges are empty, or one whose ranges include a principal. */
const reachesPrincipal = (ranges: readonly string[]): boolean => ranges.length === 0 || ranges.includes(PRINCIPAL_LABEL);

/**
 * Returns `node` attributed to `writer` through each edge its type's `declaration` declares `recallBy` that the node leaves out and that
 * reaches a principal, as a create or a merge of a record the node doesn't name by its id states it. A node that names its record by its
 * id writes a record the store may hold, whose maker the store keeps, and an update changes the fields it names; the store refuses a new
 * record that doesn't name its maker (`unattributedRefusal`). Throws where the node states a principal other than the writer through one
 * of the edges, apart from the instance acting as itself, and where it leaves one out that the store doesn't state for the writer, apart
 * from the instance acting as itself, which writes it as the node states it.
 */
export function attributedNode(node: TNode, verb: TWriteVerb, declaration: TAttributingDeclaration | undefined, writer: TWriter): TNode {
	const attributing = attributingOf(declaration?.edges);
	if (attributing.length === 0) return node;
	const label = node["@type"];
	for (const [rel] of attributing) {
		const stated = referencedIds(node[rel]);
		if (stated.length === 0 || writer.asItself || stated.every((id) => id === writer.principal)) continue;
		const caller = writer.principal === undefined ? "a caller that didn't prove a key" : writer.principal;
		throw new Error(
			`a ${label} attributes its writer through ${rel}, which this write states as ${stated.join(", ")}, so ${caller} doesn't write it. Leave ${rel} out, and the store states its writer`,
		);
	}
	const namesRecord = namesItsRecord(node, declaration);
	const absent = verb === WRITE_VERB.update || namesRecord ? [] : attributing.filter(([rel]) => referencedIds(node[rel]).length === 0);
	const { principal } = writer;
	const stated = principal === undefined ? [] : absent.filter(([, { ranges }]) => reachesPrincipal(ranges));
	const unstated = absent.filter((edge) => !stated.includes(edge));
	if (unstated.length > 0 && !writer.asItself) {
		const reached = unstated.map(([rel, { ranges }]) => `${rel} reaches ${ranges.join(" or ")}`).join(", and ");
		throw new Error(
			`a ${label} attributes its writer through an edge this write leaves out: ${reached}. The store states a writer that proved its key where the edge reaches a principal; write it as the actor the edge names`,
		);
	}
	return principal === undefined || stated.length === 0 ? node : { ...node, ...Object.fromEntries(stated.map(([rel]) => [rel, referenceTo(PRINCIPAL_LABEL, principal)])) };
}

/** States why `acting` may not change the attribution of `name` from `held` to `written`, the principals a write states through an edge
 *  declared `recallBy`; undefined where it may, or where the write leaves the attribution as it is. A change of who made a record
 *  recalls it from whoever made it, so the recall's rule holds. */
export function reattributionRefusal(name: TRecordName, held: readonly string[], written: readonly string[], acting: TActingFor | undefined): string | undefined {
	if (written.length === 0 || held.length === 0 || (written.length === held.length && written.every((id) => held.includes(id)))) return undefined;
	return recallRefusal(name, held, acting);
}

/** States why `writer` may not write `name`, a record the store doesn't hold, whose part writes the edges `written`: its type names
 *  whoever made it through an edge that reaches a principal, and the part leaves that edge out. The instance acting as itself writes it
 *  as the part states it. Undefined where the writer may. */
export function unattributedRefusal(name: TRecordName, edges: TAttributingEdges | undefined, written: readonly string[], writer: TWriter): string | undefined {
	if (writer.asItself) return undefined;
	const missing = attributingOf(edges).filter(([rel, { ranges }]) => reachesPrincipal(ranges) && !written.includes(rel));
	if (missing.length === 0) return undefined;
	return `${name.label} "${name.id}" names whoever made it through ${missing.map(([rel]) => rel).join(", ")}, which this write of a new record leaves out. Leave its id out, and the store states its maker`;
}
