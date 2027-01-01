/**
 * What a graph states on its nodes for the page's reader, of any type, derived from their records as the graph is drawn: the title the reader knows a record by, that a permission no longer
 * holds, and how far off a record's end is. The records a node links to are nodes of their own.
 */
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TStatedTitle } from "../../derivations/reader-titles.js";
import type { TNodeNote, TNodeNotes, TNoteLine } from "../../../domains/graph-model.js";
import { DELEGATION_SAID, END_SAID } from "../../../domains/guide.js";
import { withdrawnBeneath } from "./delegations.js";
import { truncateLabel } from "./layout-forces.js";

/** What a type declares of its records that a graph states: the relation of each of its fields, and the field that titles them. */
export type TDeclaredFields = { readonly fields: Readonly<Record<string, string>>; readonly title?: string };

/** Who a graph is drawn for: how they know a record's title, what the types they read declare, the time, and how they read an instant, whole and as how far off it is. */
export type TNoteReader = {
	readonly titled: (record: TRecordName, stated: TStatedTitle) => string;
	readonly declared: (type: string) => TDeclaredFields | undefined;
	readonly now: number;
	readonly instant: (at: string | number) => string;
	readonly away: (at: string | number) => string;
};

/** Returns when each record of `quads` ends, by the relation its type declares its end by. A record that was revoked states when it was in its own record, so its end isn't stated. */
export function endsOf(quads: readonly TQuad[], declared: TNoteReader["declared"]): ReadonlyMap<string, string | number> {
	const states = ({ namedGraph, predicate }: TQuad, { rel }: { rel: string }): boolean => declared(namedGraph)?.fields[predicate] === rel;
	const revoked = new Set(quads.flatMap((quad) => (states(quad, LinkRelations.REVOKED) ? [quad.subject] : [])));
	return new Map(
		quads.flatMap((quad): [string, string | number][] => {
			const { subject, object } = quad;
			return states(quad, LinkRelations.EXPIRES) && !revoked.has(subject) && (typeof object === "string" || typeof object === "number") ? [[subject, object]] : [];
		}),
	);
}

/** Returns the members of each title of `quads` that is a list, by the record it titles. A list is one quad that holds it, or a quad for each member. */
function listTitles(quads: readonly TQuad[], declared: TNoteReader["declared"]): ReadonlyMap<string, readonly string[]> {
	const titling = quads.filter(({ namedGraph, predicate, objectType }) => objectType === undefined && declared(namedGraph)?.title === predicate);
	const members = [...Map.groupBy(titling, ({ subject }) => subject)].map(([id, held]): [string, string[]] => [id, held.flatMap(({ object }) => [object].flat().map(String))]);
	return new Map(members.filter(([, { length }]) => length > 1));
}

/** Returns what a graph states on the nodes of `quads`, whose records `clusters` title, for `reader`. */
export function nodeNotes(quads: readonly TQuad[], clusters: Iterable<TCluster>, reader: TNoteReader): TNodeNotes {
	const notes = new Map<string, TNodeNote>();
	const adds = (id: string, note: Partial<TNodeNote>): void => {
		const { lines = [], ...held } = notes.get(id) ?? {};
		notes.set(id, { ...held, ...note, lines: [...lines, ...(note.lines ?? [])] });
	};
	const lists = listTitles(quads, reader.declared);
	for (const { type, displayLabels } of clusters) {
		for (const [id, stated] of Object.entries(displayLabels)) {
			const list = lists.get(id);
			const title = reader.titled({ label: type, id }, list ?? stated);
			// Where the picture is short of what the record states, the reading states that whole: every member of a list, and else the id.
			const whole = title !== stated ? (list?.join(", ") ?? id) : truncateLabel(stated) !== stated ? stated : undefined;
			if (whole !== undefined) adds(id, { ...(title === stated ? {} : { title }), lines: [{ whole }] });
		}
	}
	const withdrawn = withdrawnBeneath(quads);
	for (const id of withdrawn) adds(id, { lines: [{ drawn: DELEGATION_SAID.withdrawn, whole: DELEGATION_SAID.restsOnWithdrawn }] });
	for (const [id, at] of endsOf(quads, reader.declared)) {
		const says = new Date(at).getTime() > reader.now ? END_SAID.ends : END_SAID.ended;
		const line: TNoteLine = { ...(withdrawn.has(id) ? {} : { drawn: `${says} ${reader.away(at)}` }), whole: `${says} ${reader.instant(at)}` };
		adds(id, { lines: [line] });
	}
	return notes;
}
