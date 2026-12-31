/**
 * What a graph states of the delegations it draws, read from each one's signed document: who holds each, what it allows and what it narrowed of the capability it was made from, on its
 * box, and which of them allow reading a record, each as an edge to the record.
 */
import {
	actionUnder,
	attenuationOf,
	capabilityAllows,
	CAPABILITY_LABEL,
	chainLinksOf,
	delegatedActions,
	delegatorKeyOf,
	EVERY_ACTION,
	isUnexpired,
	readAction,
	writeAction,
	ZCAP_ROOT_PREFIX,
	type TDelegation,
} from "@haibun/core/lib/domains/actions.js";
import { HOLDER_KIND, statedHolder } from "@haibun/core/lib/domains/caveats.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TNodeNote, TNodeNotes, TNoteLine } from "../../../domains/graph-model.js";
import { allowsSaid, DELEGATION_SAID, HOLDER_SAID, NAMED_SAID, type TReaderVerdict } from "../../../domains/guide.js";
import { spanSaid } from "../../derivations/time-format.js";
import type { TEdgeNotes } from "./edge-notes.js";
import { edgeKey } from "./focus-policy.js";

/** The signed document of each delegation the page read, by its id. */
export type TDelegationDocuments = ReadonlyMap<string, TDelegation>;

/** What a delegation's record states of whether it holds: whether it was revoked, and the capabilities it rests on. */
export type TRestsOn = { readonly revoked: boolean; readonly restsOn: readonly string[] };

/** A delegation that allows reading a record: its id, the action it is read by, and whether it is known to hold. */
export type TReader = { readonly delegation: string; readonly action: string; readonly holds: TReaderVerdict };

/** Returns the ids of the capabilities that the signed `document` states it descends through. */
export const chainIdsOf = (document: TDelegation): string[] =>
	[document.parentCapability, ...chainLinksOf(document).map((link) => (typeof link === "object" && link !== null && "id" in link ? link.id : link))].filter(
		(id) => typeof id === "string",
	);

// X-DECISION: a delegation is proved to hold where each capability it rests on was read and none was revoked. A record leaves out a link its reader may not read, so what the
// signed document descends through is read beside the record's links, and a page that may not read every delegation doesn't prove one.
/** Whether the delegation `id` holds, by the revocations `records` states: refuted where it or one it rests on was revoked, and unknown where one wasn't read. */
function holding(id: string, document: TDelegation, records: ReadonlyMap<string, TRestsOn>, readsEvery: boolean): TReaderVerdict | typeof VERDICT.refuted {
	const waiting = [id, ...chainIdsOf(document)];
	const seen = new Set<string>();
	let read = readsEvery;
	for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
		if (seen.has(at)) continue;
		seen.add(at);
		const record = records.get(at);
		if (record?.revoked) return VERDICT.refuted;
		read &&= record !== undefined;
		waiting.push(...(record?.restsOn ?? []));
	}
	return read ? VERDICT.proved : VERDICT.unknown;
}

/** What a page states a delegation by: the key it signs with, the person it is signed in as, its site's origin, the time, and how it writes a time for its reader. */
export type TDelegationReader = {
	readonly key: string | undefined;
	readonly person: string | undefined;
	readonly origin: string;
	readonly now: number;
	readonly instant: (at: string) => string;
};

/** The words of each action that names an access level, which a box states before the steps. */
const LEVEL_SAID: ReadonlyMap<string, string> = new Map(
	Object.values(Access).flatMap((level): [string, string][] => [
		[readAction(level), `read ${level}`],
		[writeAction(level), `write ${level}`],
	]),
);
/** Returns an action in words: a level's, or else the step's own name in words. */
const actionSaid = (action: string): string => {
	const step = action.slice(action.lastIndexOf(":") + 1);
	return LEVEL_SAID.get(action) ?? (step === EVERY_ACTION ? action : step.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase());
};

/** How wide a line of a box is. */
const DRAWN_CHARS = 28;
/** Returns the line that states `actions` after `says`, all of them whole. */
const actionsWhole = (says: string, actions: readonly string[]): TNoteLine => ({ whole: `${says} ${actions.join(", ")}` });
/** Returns the line that states what a permission allows: as many of `actions` as a box has room for in one line, those of a level first, with the count of the rest, and all of them whole. */
function allowsLine(actions: readonly string[]): TNoteLine {
	// A delegation made from one that allows every action states what it allows alone, so this sign is only read of what is allowed.
	if (actions.includes(EVERY_ACTION)) return { drawn: `${DELEGATION_SAID.allows} ${DELEGATION_SAID.everything}`, whole: allowsSaid(EVERY_ACTION) };
	const words = [...actions].sort((a, b) => Number(LEVEL_SAID.has(b)) - Number(LEVEL_SAID.has(a))).map(actionSaid);
	const listed = words.map((_, at) => [...words.slice(0, words.length - at), ...(at === 0 ? [] : [`+${at}`])].join(", "));
	return { drawn: listed.find(({ length }) => length <= DRAWN_CHARS) ?? listed.at(-1), ...actionsWhole(DELEGATION_SAID.allows, actions) };
}

/** How many of a key's last characters tell it from another in a title. */
const KEY_TAIL = 6;

// X-DECISION: a delegation is drawn as one box that states who holds it and who gave it, so a key isn't a node beside each delegation that names it, and the graph's lines are what a
// delegation was made from and what bounded it. The box draws only what leads: whether it still holds, what it allows and how far off its end is. Its hover and the reading state the rest. The box is derived from the signed document as the graph is drawn, for the reader of the page.
/** Returns what the graph states on each capability that `quads` hold, and on the key that holds it: a root by its record, and a delegation by its document in `documents`, where the page read it. */
export function delegationNotes(quads: readonly TQuad[], documents: TDelegationDocuments, reader: TDelegationReader): TNodeNotes {
	const capabilities = Map.groupBy(
		quads.filter(({ namedGraph }) => namedGraph === CAPABILITY_LABEL),
		({ subject }) => subject,
	);
	const linkedTo = (id: string, label: string): string[] => (capabilities.get(id) ?? []).flatMap(({ object, objectType }) => (objectType === label ? [String(object)] : []));
	const instances = new Set([...capabilities.keys()].filter((id) => id.startsWith(ZCAP_ROOT_PREFIX)).flatMap((id) => linkedTo(id, PRINCIPAL_LABEL)));
	const records = new Map(
		[...capabilities].map(([id, stated]): [string, TRestsOn] => [
			id,
			{ revoked: stated.some(({ predicate }) => predicate === LinkRelations.REVOKED.rel), restsOn: linkedTo(id, CAPABILITY_LABEL) },
		]),
	);
	const known = new Map([...[...instances].map((key): [string, string] => [key, HOLDER_SAID.instance]), [reader.person, HOLDER_SAID.you], [reader.key, HOLDER_SAID.browser]]);
	const titled = (document: TDelegation, holder: string): string => {
		const kind = reader.key !== undefined && delegatorKeyOf(document) === reader.key ? "given" : statedHolder(document) === HOLDER_KIND.person ? "person" : "program";
		return known.get(holder) ?? `${HOLDER_SAID[kind]} (${holder.slice(-KEY_TAIL)})`;
	};
	const naming = (as: string, id: string | undefined): TNodeNote["names"] => (id === undefined ? [] : [{ as, record: { label: PRINCIPAL_LABEL, id } }]);
	const targetLine = (to: string): TNoteLine => ({
		drawn: ellipsize(`${DELEGATION_SAID.target} ${to.startsWith(reader.origin) ? to.slice(reader.origin.length) : to}`, DRAWN_CHARS),
		whole: `${DELEGATION_SAID.target} ${to}`,
	});
	const rootNote = (id: string): TNodeNote => {
		const target = decodeURIComponent(id.slice(ZCAP_ROOT_PREFIX.length));
		const actions = (capabilities.get(id) ?? []).flatMap(({ predicate, object }) => (predicate === LinkRelations.ALLOWED_ACTION.rel ? [object].flat().map(String) : []));
		return {
			title: target === reader.origin ? HOLDER_SAID.instance : target,
			lines: actions.length === 0 ? [] : [allowsLine(actions)],
			names: linkedTo(id, PRINCIPAL_LABEL).flatMap((key) => naming(NAMED_SAID.holder, key)),
		};
	};
	const delegationNote = (id: string, document: TDelegation, holder: string): TNodeNote => {
		const held = delegatedActions(document);
		const { action, target } = attenuationOf(document);
		const removed = action === undefined || action.from.includes(EVERY_ACTION) ? [] : action.from.filter((from) => !capabilityAllows(held, from));
		const { expires } = document;
		const withdrawn = records.get(id)?.revoked
			? DELEGATION_SAID.withdrawn
			: holding(id, document, records, true) === VERDICT.refuted
				? DELEGATION_SAID.restsOnWithdrawn
				: undefined;
		const endLine = (whole: string, drawn: string, at: string): TNoteLine => ({ ...(withdrawn === undefined ? { drawn } : {}), whole: `${whole} ${reader.instant(at)}` });
		const holds = isUnexpired(document, reader.now);
		return {
			title: titled(document, holder),
			lines: [
				...(withdrawn === undefined ? [] : [{ drawn: DELEGATION_SAID.withdrawn, whole: withdrawn }]),
				...(typeof expires !== "string" || holds
					? []
					: [endLine(DELEGATION_SAID.ended, `${DELEGATION_SAID.ended} ${spanSaid(reader.now - Date.parse(expires))} ${DELEGATION_SAID.ago}`, expires)]),
				allowsLine(held),
				...(removed.length === 0 ? [] : [actionsWhole(DELEGATION_SAID.narrowed, removed)]),
				...(target === undefined ? [] : [targetLine(target.to)]),
				...(typeof expires !== "string" || !holds ? [] : [endLine(DELEGATION_SAID.until, `${DELEGATION_SAID.ends} ${spanSaid(Date.parse(expires) - reader.now)}`, expires)]),
			],
			names: [...naming(NAMED_SAID.holder, holder), ...naming(NAMED_SAID.giver, delegatorKeyOf(document))],
		};
	};
	const boxes = [...capabilities.keys()].flatMap((id): [string, TNodeNote][] => {
		if (id.startsWith(ZCAP_ROOT_PREFIX)) return [[id, rootNote(id)]];
		const document = documents.get(id);
		return document === undefined || typeof document.controller !== "string" ? [] : [[id, delegationNote(id, document, document.controller)]];
	});
	// A key that the graph draws, since another record links it, has the title of the permission it holds.
	const held = boxes.flatMap(([, { title, names }]) =>
		names.filter(({ as }) => as === NAMED_SAID.holder).map(({ record }): [string, TNodeNote] => [record.id, { title, lines: [], names: [] }]),
	);
	return new Map([...held, ...boxes]);
}

/** Returns the delegations of `documents` that state they allow `action` at `target` at the time `now`, by the rule a call is allowed by (`actionUnder`). */
export const allowingAt = (documents: TDelegationDocuments, { action, target, now }: { action: string; target: string; now: number }): TDelegationDocuments =>
	new Map([...documents].filter(([, document]) => actionUnder(document, action, target, now) !== undefined));

/** Returns each delegation of `allowing` as one that allows `action`, with whether it is known to hold, and none that was revoked or rests on one that was. `records` states those and
 *  what they rest on, and `readsEvery` whether the page may read every delegation. */
export const readersAt = (allowing: TDelegationDocuments, records: ReadonlyMap<string, TRestsOn>, { action, readsEvery }: { action: string; readsEvery: boolean }): TReader[] =>
	[...allowing].flatMap(([delegation, document]) => {
		const holds = holding(delegation, document, records, readsEvery);
		return holds === VERDICT.refuted ? [] : [{ delegation, action, holds }];
	});

// X-DECISION: a delegation covers a record by its target, so the edge that states it is the target's relation, derived as the graph is drawn and stored by nobody.
/** Returns an edge from each of `readers` to `record`, and what each edge states. */
export function readerEdges(readers: readonly TReader[], record: TRecordName, accessLevel: AccessLevel): { quads: TQuad[]; notes: TEdgeNotes } {
	const predicate = LinkRelations.INVOCATION_TARGET.rel;
	return {
		quads: readers.map(({ delegation }) => ({
			subject: delegation,
			predicate,
			object: record.id,
			objectType: record.label,
			namedGraph: CAPABILITY_LABEL,
			accessLevel,
			timestamp: 0,
		})),
		notes: new Map(readers.map(({ delegation, action, holds }) => [edgeKey(delegation, predicate, record.id), [allowsSaid(action, holds)]])),
	};
}
