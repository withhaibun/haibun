/**
 * Who may remove a record its type attributes through an edge declared `removedByMaker` (reactions-and-tags.md, security 3): the principal
 * the edge reaches, as a tagger recalls their own tag, or the instance acting as itself. Another caller recalls the record by stating
 * when it stopped holding, `invalidatedAtTime`, which keeps it, so an agent doesn't propose it again.
 *
 * The same edge states who wrote the record, so a store attributes a write as it attributes a removal: a write that leaves the edge out
 * is attributed to its writer, and a write that states another principal there is refused, apart from the instance acting as itself, as
 * an inbox writes a reaction its verified sender sent. An edge whose maker is the writer states who wrote the record by the same rules,
 * where any type declares it, and leaves its removal and a record whose writer the store can't state as any record's.
 */
import { MAKER, type TMaker } from "../../domains/domain-topology.js";
import { PRINCIPAL_LABEL } from "../../domains/record-labels.js";
import type { TEdgeDeclaration } from "./edge-declarations.js";
import { unreadLevelRefused } from "./write-levels.js";
import type { TActingFor } from "../../domains/authority-types.js";
import {
	curieOf,
	NODE_KEY,
	referencedIds,
	referencedNames,
	referenceTo,
	WRITE_VERB,
	type TLeveledFields,
	type TMergeNode,
	type TRecordName,
	type TWriteVerb,
} from "../domains/unit.js";
import { ASSERTION_SET_EDGE, ASSERTION_SET_FIELD, attestationId, EARL_ASSERTION_EDGE, EARL_LABEL, EARL_MODE, isQuorumTest } from "../../domains/earl.js";
import { copiesRecords } from "../domains/engine-writes.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { refusalError, CausedRefusal, PROVE_KEY, REMEDY } from "../../transport/domains/rpc-wire.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { actingFor, attributedFor, CALLER_KIND, callAttribution, inCall, type TCallAttribution } from "../../domains/capability-context.js";

/** Why the store refuses an attribution a write states: an edge declared `removedByMaker` that the write leaves out and the store doesn't state
 *  for the writer, and an assertion that states the assertion set whose member it is, which a stored assertion never is. */
export const ATTRIBUTION_ISSUE = { unstated: "unstated" } as const;

/** The remedy of a caller that isn't whoever made a record: it recalls the record by stating when the record stopped holding. */
export const RECALL_REMEDY = "Recall it by stating its invalidatedAtTime";

/** The part of a refusal that says whoever made a record is the only caller that removes it. */
export const ONLY_WHOEVER_MADE_IT = "only whoever made it does";

/** The refusal of a caller that didn't prove a key, where `name` names whoever made it and the store states that from the key. */
const unprovenRefusal = (detail: string): CausedRefusal => new CausedRefusal({ cause: REFUSAL_CAUSE.unproven }, PROVE_KEY, detail);

/** The refusal of `caller`'s removal of the record `name`, which the principals `attributed` made, with the remedy that recalls it. */
export const unremovableRefusal = (name: TRecordName, attributed: readonly string[], caller: string): string =>
	`${name.label} "${name.id}" is attributed to ${attributed.join(", ")}, so ${caller} doesn't remove it: ${ONLY_WHOEVER_MADE_IT}. ${RECALL_REMEDY}`;

/** The refusal of a write that states an attribution through `rel` other than its writer's, where `caller` is the writer and `stated` the
 *  principals the write states. */
export const attributionWriteRefusal = (label: string, rel: string, stated: readonly string[], caller: string): string =>
	`a ${label} attributes its writer through ${rel}, which this write states as ${stated.join(", ")}, so ${caller} doesn't write it. Leave ${rel} out, and the store states its writer`;

/** Returns the refusal of `acting`'s removal of `name`, which `attributed` made, or undefined where it may remove it. A record without an
 *  attribution is removed as any record is. A caller that didn't prove a key is refused as `unproven`, and another caller as `unheld` by
 *  the principals that hold the record, with the remedy that recalls it by stating its invalidatedAtTime. */
export function recallRefusal(name: TRecordName, attributed: readonly string[], acting: TActingFor | undefined): CausedRefusal | undefined {
	if (attributed.length === 0 || acting?.root === true) return undefined;
	if (acting !== undefined && attributed.includes(acting.controller)) return undefined;
	const detail = (caller: string) => unremovableRefusal(name, attributed, caller);
	if (acting === undefined) return unprovenRefusal(detail("a caller that didn't prove a key"));
	return new CausedRefusal(
		{ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: name.label, id: name.id }, holder: attributed.join(", ") },
		{ do: REMEDY.edit, field: LinkRelations.INVALIDATED_AT_TIME.rel },
		detail(acting.controller),
	);
}

/** Returns the edges of `edges` that only whoever made a record may remove it by, declared `removedByMaker`. */
export const recallRelsOf = (edges: Readonly<Record<string, { readonly removedByMaker?: boolean }>> | undefined): string[] =>
	edges === undefined ? [] : Object.entries(edges).flatMap(([rel, { removedByMaker }]) => (removedByMaker === true ? [rel] : []));

/** Returns the edges of `edges` that name whoever made a record, whose maker is the writer. */
export const attributingRelsOf = (edges: Readonly<Record<string, { readonly maker?: TMaker | undefined }>> | undefined): string[] =>
	edges === undefined ? [] : Object.entries(edges).flatMap(([rel, edge]) => (edge.maker === MAKER.writer ? [rel] : []));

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

/** Returns the writer that a store attributes the write in progress to, or undefined where the write copies a record of another store of this instance (`copiesRecords`): a copy states who made the
 *  record and how, as that store holds it, so it isn't attributed to whoever has it copied, and no rule about its maker refuses it. */
export const attributedWriter = (instancePrincipal: () => string | undefined): TWriter | undefined => (copiesRecords() ? undefined : writerOf(attributedFor(), instancePrincipal));

/** The edges of a type's declaration that a write's attribution reads: the types each reaches, and whether it names whoever made the record. */
type TAttributingEdges = Readonly<Record<string, Pick<TEdgeDeclaration, "ranges" | "maker" | "removedByMaker">>>;
/** What a write's attribution reads of a type's declaration: the field that identifies a record, and its edges. */
type TAttributingDeclaration = { readonly id: string; readonly edges: TAttributingEdges };

/** Whether `node` names its record by its id, so it writes a record the store may hold rather than one its write creates. */
export const namesItsRecord = (node: TMergeNode, declaration: { readonly id: string } | undefined): boolean =>
	(declaration !== undefined && node[declaration.id] !== undefined) || node[NODE_KEY.id] !== undefined;

/** Returns the edges of `edges` that name whoever made the record, each with what it reaches. */
const attributingOf = (edges: TAttributingEdges | undefined) => (edges === undefined ? [] : Object.entries(edges).filter(([, { maker }]) => maker === MAKER.writer));

/** Whether an edge that reaches `ranges` reaches a principal, so the store states the writer there: an edge to any record, whose
 *  declaration's ranges are empty, or one whose ranges include a principal. */
const reachesPrincipal = (ranges: readonly string[]): boolean => ranges.length === 0 || ranges.includes(PRINCIPAL_LABEL);

/**
 * Returns `node` attributed to `writer` through each edge its type's `declaration` declares to name its writer that the
 * node leaves out and that reaches a principal, as a create, or a merge of a record the node doesn't name by its id, states it. A merge of
 * a record the node names by its id writes a record the store may hold, whose maker the store keeps, and an update changes the fields it
 * names; the store refuses a new record that doesn't name its maker through a `removedByMaker` edge (`unattributedRefusal`). Throws where the
 * node states a principal other than the writer through one of the edges, apart from the instance acting as itself, and where it leaves
 * a `removedByMaker` edge out that the store doesn't state for the writer, apart from the instance acting as itself, which writes it as the node
 * states it.
 */
export function attributedNode(node: TMergeNode, verb: TWriteVerb, declaration: TAttributingDeclaration | undefined, writer: TWriter): TMergeNode {
	const attributing = attributingOf(declaration?.edges);
	if (attributing.length === 0) return node;
	const label = node["@type"];
	for (const [rel] of attributing) {
		const stated = referencedIds(node[rel]);
		if (stated.length === 0 || writer.asItself || stated.every((id) => id === writer.principal)) continue;
		const detail = (caller: string) => attributionWriteRefusal(label, rel, stated, caller);
		if (writer.principal === undefined) throw unprovenRefusal(detail("a caller that didn't prove a key"));
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.mismatch, field: rel, expected: writer.principal, stated: stated.join(", ") },
			{ do: REMEDY.edit, field: rel },
			detail(writer.principal),
		);
	}
	const namesRecord = namesItsRecord(node, declaration);
	const absent = verb === WRITE_VERB.update || (namesRecord && verb !== WRITE_VERB.create) ? [] : attributing.filter(([rel]) => referencedIds(node[rel]).length === 0);
	const { principal } = writer;
	const stated = principal === undefined ? [] : absent.filter(([, { ranges }]) => reachesPrincipal(ranges));
	const unstated = absent.filter((edge) => !stated.includes(edge) && edge[1].removedByMaker);
	const [first] = unstated;
	if (first !== undefined && !writer.asItself) {
		const reached = unstated.map(([rel, { ranges }]) => `${rel} reaches ${ranges.join(" or ")}`).join(", and ");
		const [rel] = first;
		throw refusalError(
			fieldRefusal(rel, ATTRIBUTION_ISSUE.unstated),
			`a ${label} attributes its writer through an edge this write leaves out: ${reached}. The store states a writer that proved its key where the edge reaches a principal; write it as the actor the edge names`,
		);
	}
	return principal === undefined || stated.length === 0 ? node : { ...node, ...Object.fromEntries(stated.map(([rel]) => [rel, referenceTo(PRINCIPAL_LABEL, principal)])) };
}

/** Returns the refusal of `acting`'s change of the attribution of `name` from `held` to `written`, the principals a write states through
 *  an edge declared `removedByMaker`; undefined where it may, or where the write leaves the attribution as it is. A change of who made a record
 *  recalls it from whoever made it, so the recall's refusal (`recallRefusal`) is its refusal. */
export function reattributionRefusal(name: TRecordName, held: readonly string[], written: readonly string[], acting: TActingFor | undefined): CausedRefusal | undefined {
	if (written.length === 0 || held.length === 0 || (written.length === held.length && written.every((id) => held.includes(id)))) return undefined;
	return recallRefusal(name, held, acting);
}

/** Returns the refusal of `writer`'s write of `name`, a record the store doesn't hold, whose part writes the edges `written`: its type
 *  names whoever made it through a `removedByMaker` edge that reaches a principal, and the part leaves that edge out, so it is refused as `invalid` at
 *  that edge. The instance acting as itself writes it as the part states it. Undefined where the writer may. */
export function unattributedRefusal(name: TRecordName, edges: TAttributingEdges | undefined, written: readonly string[], writer: TWriter): CausedRefusal | undefined {
	if (writer.asItself) return undefined;
	const missing = attributingOf(edges).filter(([rel, { ranges, removedByMaker }]) => removedByMaker && reachesPrincipal(ranges) && !written.includes(rel));
	const [first] = missing;
	if (first === undefined) return undefined;
	const [rel] = first;
	return refusalError(
		fieldRefusal(rel, ATTRIBUTION_ISSUE.unstated),
		`${name.label} "${name.id}" names whoever made it through ${missing.map(([r]) => r).join(", ")}, which this write of a new record leaves out. Leave its id out, and the store states its maker`,
	);
}

/** Returns the refusal of the attribution that the edges `written` of a write of `name` state, or undefined where the writer may state it: of a held record,
 *  which names the principals `held`, a change that `acting` may not make (`reattributionRefusal`), and of a record the store doesn't hold, where `held` is
 *  undefined, one that `writer` leaves out (`unattributedRefusal`). A writer that doesn't read the held record (`read`) states its attribution only as its maker, whoever it states, and the refusal
 *  names no maker. */
export function misattributionRefusal(
	name: TRecordName,
	edges: TAttributingEdges | undefined,
	written: readonly { readonly rel: string; readonly id: string }[],
	held: readonly string[] | undefined,
	{ acting, writer, read }: { readonly acting: TActingFor | undefined; readonly writer: TWriter; readonly read: boolean },
): CausedRefusal | undefined {
	const rels = attributingRelsOf(edges);
	const stated = written.filter(({ rel }) => rels.includes(rel));
	if (held === undefined)
		return unattributedRefusal(
			name,
			edges,
			stated.map(({ rel }) => rel),
			writer,
		);
	if (!read) return stated.length === 0 || (acting?.root === false && held.includes(acting.controller)) ? undefined : unreadLevelRefused(name);
	return reattributionRefusal(
		name,
		held,
		stated.map(({ id }) => id),
		acting,
	);
}

/** The mode of an EARL assertion (earl:TestMode). */
type TEarlMode = (typeof EARL_MODE)[keyof typeof EARL_MODE];

/** How a call attributes an EARL assertion it writes: the instance acting as itself asserts automatically and names its declared assertor,
 *  or the principal it acts as where the write leaves the assertor out; a delegated call names the key its caller proved, and asserts
 *  manually where `writesManually` holds, and else automatically. */
export type TAssertionAttribution =
	| { readonly asItself: true; readonly mode: typeof EARL_MODE.automatic; readonly principal: string | undefined }
	| { readonly asItself: false; readonly mode: TEarlMode; readonly principal: string };

/** Whether `writer`, in the call `attribution` states, writes as a person, `manual`: a delegated call its caller's own key signed, which
 *  the request-verification boundary states `direct`, and which no agent is attributed to.
 *  The instance, an agent's call and every call no key signed directly write `automatic`. */
export const writesManually = (writer: TWriter, { callerKind, agent }: TCallAttribution): boolean => !writer.asItself && callerKind === CALLER_KIND.direct && agent === undefined;

/** Returns how `writer`, in the call `attribution` states, attributes an EARL assertion. Refuses a caller that didn't
 *  prove a key with the cause `unproven`, since an assertion names whoever made it. */
export function assertionAttribution(writer: TWriter, attribution: TCallAttribution): TAssertionAttribution {
	if (writer.asItself) return { asItself: true, mode: EARL_MODE.automatic, principal: writer.principal };
	if (writer.principal === undefined)
		throw new CausedRefusal({ cause: REFUSAL_CAUSE.unproven }, PROVE_KEY, "an Assertion names whoever made it, and this call doesn't prove a key. Sign the call");
	return { asItself: false, mode: writesManually(writer, attribution) ? EARL_MODE.manual : EARL_MODE.automatic, principal: writer.principal };
}

/** The fields through which an EARL record names whoever made it and how: an assertion's `assertedBy` and `mode`, and an assertion set's
 *  maker and the mode its members read with (`testMode`). */
type TEarlAttributed = { readonly label: string; readonly by: string; readonly mode: string };
const ASSERTION_ATTRIBUTED: TEarlAttributed = { label: EARL_LABEL.assertion, by: EARL_ASSERTION_EDGE.assertedBy, mode: "mode" };
const ASSERTION_SET_ATTRIBUTED: TEarlAttributed = { label: EARL_LABEL.assertionSet, by: ASSERTION_SET_EDGE.attributedTo, mode: ASSERTION_SET_FIELD.testMode };

/** The refusal of an EARL record of `label` whose field `field` states `stated`, where the call attributes it `expected`. */
const attributionMismatch = (label: string, field: string, expected: string, stated: string): CausedRefusal =>
	new CausedRefusal(
		{ cause: REFUSAL_CAUSE.mismatch, field, expected, stated },
		{ do: REMEDY.edit, field },
		`an ${label} states its ${field} as ${stated}, and the call attributes it ${expected}. Leave ${field} out, and the store states it`,
	);

/**
 * Returns `node`, an EARL record a write states, with whoever made it and its mode as the call attributes them, through
 * the fields `fields` names: each the node leaves out is stated, and one the node states otherwise is refused with the cause `mismatch`.
 * The instance acting as itself names its declared assertor, such as `urn:haibun:reasoner`, and states `automatic` alone. A delegated call
 * names the principal its caller proved, and its mode is `manual` where `writesManually` holds and `automatic` otherwise. A
 * caller that didn't prove a key is refused with the cause `unproven`, and the instance acting as itself without a principal states its
 * assertor. An update changes neither where it leaves them out, so it doesn't change a held record's maker or mode.
 */
function attributedEarl(node: TMergeNode, verb: TWriteVerb, writer: TWriter, call: TCallAttribution, { label, by, mode: modeField }: TEarlAttributed): TMergeNode {
	const attribution = assertionAttribution(writer, call);
	const { mode, principal } = attribution;
	const statedMode = node[modeField];
	if (statedMode !== undefined && statedMode !== mode) throw attributionMismatch(label, modeField, mode, String(statedMode));
	const statedBy = referencedNames(node[by]);
	const byPrincipal = principal === undefined ? undefined : { label: PRINCIPAL_LABEL, id: principal };
	const updates = verb === WRITE_VERB.update;
	if (statedBy.length === 0 && byPrincipal === undefined && !updates)
		throw refusalError(fieldRefusal(by, "the instance acting as itself doesn't hold a principal, so it names its assertor"));
	if (!attribution.asItself && byPrincipal !== undefined && statedBy.length > 0) {
		const expected = curieOf(byPrincipal);
		const stated = statedBy.map(curieOf);
		if (stated.length !== 1 || stated[0] !== expected) throw attributionMismatch(label, by, expected, stated.join(", "));
	}
	if (updates) return node;
	const attributed = statedBy.length > 0 || byPrincipal === undefined ? {} : { [by]: referenceTo(byPrincipal.label, byPrincipal.id) };
	return { ...node, [modeField]: mode, ...attributed };
}

/** The field that identifies an EARL assertion. */
const ASSERTION_ID = "id";

/** Returns `node`, an EARL assertion a write states and attributes, unless it states a quorum test case and an id other than its
 *  attestation's, its subject, its test, its assertor and its mode (`attestationId`): such a write is refused with the cause
 *  `mismatch`, so a writer doesn't take the id another principal's attestation of the record takes. */
function attestedAssertion(node: TMergeNode): TMergeNode {
	const [test] = referencedNames(node[EARL_ASSERTION_EDGE.test]);
	if (test === undefined || !isQuorumTest(test.id)) return node;
	const [subject] = referencedNames(node[EARL_ASSERTION_EDGE.subject]);
	const [by] = referencedNames(node[EARL_ASSERTION_EDGE.assertedBy]);
	const { mode } = node;
	const stated = String(node[ASSERTION_ID]);
	const expected =
		subject === undefined || by === undefined || typeof mode !== "string"
			? `the subject, the test, the assertor and the mode of ${test.id}`
			: attestationId(subject.id, test.id, by.id, mode);
	if (stated === expected) return node;
	throw new CausedRefusal(
		{ cause: REFUSAL_CAUSE.mismatch, field: ASSERTION_ID, expected, stated },
		{ do: REMEDY.edit, field: ASSERTION_ID },
		`an Assertion of the quorum test case ${test.id} is its assertor's attestation, whose id is ${expected}, and this write states ${stated}. State that id`,
	);
}

/** Returns `node`, an EARL assertion a write states, attributed as the call attributes it (`attributedEarl`), and refused where it attests
 *  under another id than its attestation's (`attestedAssertion`). */
export const attributedAssertion = (node: TMergeNode, verb: TWriteVerb, writer: TWriter, call: TCallAttribution): TMergeNode =>
	attestedAssertion(attributedEarl(node, verb, writer, call, ASSERTION_ATTRIBUTED));

/** Returns `node` as a store with levels writes it for `writer`, in the call `call` states: an EARL assertion and
 *  an assertion set with its maker and its mode (`attributedEarl`), and each edge its type declares to name its writer naming its maker
 *  (`attributedNode`). Every store applies it, so each attributes a write alike. */
export function attributedWrite(node: TMergeNode, verb: TWriteVerb, declaration: TAttributingDeclaration | undefined, writer: TWriter, call: TCallAttribution): TMergeNode {
	const type = node[NODE_KEY.type];
	const asserted =
		type === EARL_LABEL.assertion
			? attributedAssertion(node, verb, writer, call)
			: type === EARL_LABEL.assertionSet
				? attributedEarl(node, verb, writer, call, ASSERTION_SET_ATTRIBUTED)
				: node;
	return attributedNode(asserted, verb, declaration, writer);
}

/** A call that writes: whom it acts for, its writer, which a copy has none of (`attributedWriter`), and how it attributes what it writes. */
export type TWritingCall = { readonly acting: TActingFor | undefined; readonly writer: TWriter | undefined; readonly attribution: TCallAttribution };

/** Returns the call in progress as a store reads who writes, where the instance acting as itself is attributed to the principal `instancePrincipal` returns. */
export const writingCall = (instancePrincipal: () => string | undefined): TWritingCall => ({
	acting: actingFor(),
	writer: attributedWriter(instancePrincipal),
	attribution: callAttribution(inCall()),
});

/**
 * Returns the fields that a write of what the held record `owner` owns states of the owner: its level, and what a merge of the owner itself states of its maker (`attributedWrite`), such as an
 * assertion's mode. Refuses the write as that merge is refused, where the owner names a maker other than the writer: `held` are the principals it names. The instance acting as itself, and a copy, state
 * its level alone.
 */
export function ownerAttribution(
	{ label, id, fields }: TRecordName & { readonly fields: TLeveledFields },
	declaration: TAttributingDeclaration | undefined,
	held: readonly string[],
	{ acting, writer, attribution }: TWritingCall,
): TLeveledFields {
	if (writer === undefined || writer.asItself || declaration === undefined) return fields;
	const merged = attributedWrite({ [NODE_KEY.type]: label, [NODE_KEY.id]: id, ...fields }, WRITE_VERB.merge, declaration, writer, attribution);
	const { [NODE_KEY.type]: _type, [NODE_KEY.id]: _id, accessLevel: _level, ...stated } = merged;
	const names = Object.entries(stated).flatMap(([rel, value]) => (rel in declaration.edges ? referencedIds(value).map((to) => ({ rel, id: to })) : []));
	const refusal = misattributionRefusal({ label, id }, declaration.edges, names, held, { acting, writer, read: true });
	if (refusal !== undefined) throw refusal;
	return { ...Object.fromEntries(Object.entries(stated).filter(([key]) => !(key in declaration.edges))), ...fields };
}
