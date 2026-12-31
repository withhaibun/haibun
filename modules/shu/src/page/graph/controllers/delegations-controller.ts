/**
 * The delegations a graph view states more of than its nodes: the signed document of each one it draws, and, where the graph is about who may read a record, the
 * delegations that allow it. Both are read under the page's own key, so the graph states no delegation, and no holder of one, that the page may not read.
 */
import { CAPABILITY_LABEL, recordReadAction, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { LinkRelations, SIGNED_BODY_KIND } from "@haibun/core/lib/domains/resources.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { MAX_REACHING_RECORDS, pageBound, recordLevel, type TQuad } from "@haibun/core/lib/quad-types.js";
import { bodiesOfRecord, bodyIdOf } from "@haibun/core/lib/records/derivations/bodies.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { EDGES_FIELD, type TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { conditionExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { MINUTE_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import * as z from "zod";
import type { ReactiveControllerHost } from "lit";
import type { TReadersLeftOut } from "../../../domains/guide.js";
import type { TNodeNotes } from "../../../domains/graph-model.js";
import { identityNow, pageKey, pageReadsEvery } from "../../controllers/authority-controller.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { ClockController, instantSaid } from "../../controllers/clock-controller.js";
import { LoadController } from "../../controllers/load-controller.js";
import { queryGraph, readOutcome } from "../../controllers/read-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { pageOrigin } from "../../controllers/route-controller.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { pageClock } from "../../root.js";
import { allowingAt, chainIdsOf, delegationNotes, readerEdges, readersAt, type TDelegationDocuments, type TReader, type TRestsOn } from "../derivations/delegations.js";

type TRow = Record<string, unknown>;
/** The delegations that allow reading a record, with the edges that state each, and why the read may leave some out, where it may. */
export type TReadersRead = { readonly readers: readonly TReader[]; readonly leavesOut?: TReadersLeftOut } & ReturnType<typeof readerEdges>;

/** What a graph states of who reads a record before the read of it ends, and of a record the page may not read. */
const NONE: TReadersRead = { readers: [], quads: [], notes: new Map() };

const DelegationDocumentSchema = z.looseObject({ id: z.string() });

/** Returns the records of the type `label` that `ids` name and the page may read. */
const named = async (label: string, ids: readonly string[], stated: { owned?: true; withEdges?: number } = {}): Promise<TRow[]> =>
	ids.length === 0 ? [] : (await queryGraph({ label, named: [...ids], ...stated, bound: pageBound(ids.length), skipCount: true, accessLevel: appAccessLevel() })).vertices;

/** Returns the signed document of each of the delegations `ids` name. A root isn't signed, so it has none. */
async function documentsOf(ids: readonly string[]): Promise<TDelegationDocuments> {
	const rows = await named(CAPABILITY_LABEL, ids, { owned: true });
	return new Map(
		rows.flatMap((row): [string, TDelegation][] => {
			const id = idOf(row);
			const signed = bodyIdOf({ label: CAPABILITY_LABEL, id }, SIGNED_BODY_KIND);
			const text = bodiesOfRecord(CAPABILITY_LABEL, row).find((body) => body.id === signed)?.content;
			return text === undefined ? [] : [[id, DelegationDocumentSchema.parse(JSON.parse(text))]];
		}),
	);
}

/** The relations a capability rests on another by: its parent, and the delegation that bounded it. */
const RESTS_ON: ReadonlySet<string> = new Set([LinkRelations.IN_REPLY_TO.rel, LinkRelations.WAS_DERIVED_FROM.rel]);

/** Returns whether each capability `ids` name was revoked and what it rests on, and the same of each capability those rest on, of those the page may read. */
async function lineageOf(type: ConcernType, ids: Iterable<string>): Promise<ReadonlyMap<string, TRestsOn>> {
	const revoked = type.fieldOf(LinkRelations.REVOKED.rel);
	if (revoked === undefined) throw new Error(`the type ${type.label} declares no field that states its revocation`);
	const held = new Map<string, TRestsOn>();
	const asked = new Set<string>();
	for (let next = [...new Set(ids)]; next.length > 0; next = [...new Set([...held.values()].flatMap(({ restsOn }) => restsOn))].filter((id) => !asked.has(id))) {
		for (const id of next) asked.add(id);
		const groups = Array.from({ length: Math.ceil(next.length / MAX_REACHING_RECORDS) }, (_, at) => next.slice(at * MAX_REACHING_RECORDS, (at + 1) * MAX_REACHING_RECORDS));
		const rows = (await Promise.all(groups.map((group) => named(type.label, group, { withEdges: group.length })))).flat();
		for (const row of rows) {
			const edges = (row[EDGES_FIELD] ?? []) as TIndividualWithEdges["edges"];
			held.set(idOf(row), {
				revoked: row[revoked] !== undefined && row[revoked] !== null,
				restsOn: edges.filter((edge) => RESTS_ON.has(edge.type)).map(({ target }) => idOf(target)),
			});
		}
	}
	return held;
}

// X-DECISION: who may read a record is read whole from the delegations that haven't ended, and not from the graph's sample, which leaves out the oldest of a type. The
// decision of each is the one a call is allowed by (`actionUnder`), over the record's own address, so the graph and the site agree.
/** Returns the delegations that allow reading `record`, of those the page may read. */
async function readersOf(record: TRecordName): Promise<TReadersRead> {
	const type = catalog().requireType(CAPABILITY_LABEL);
	const now = pageClock().now();
	const [row] = await named(record.label, [record.id]);
	const accessLevel = row === undefined ? undefined : recordLevel(row);
	const ends = type.fieldOf(LinkRelations.EXPIRES.rel);
	if (accessLevel === undefined || ends === undefined) return NONE;
	const expression = conditionExpression({ predicate: ends, operator: "gt", value: new Date(now).toISOString() });
	const unended = (await queryGraph({ label: type.label, expression, bound: pageBound(MAX_PAGE_ROWS), skipCount: true, accessLevel: appAccessLevel() })).vertices;
	const readsEvery = pageReadsEvery(type);
	const target = recordAddress(recordsAt(pageOrigin()), record.label, record.id);
	const action = recordReadAction({ accessLevel });
	const allowing = allowingAt(await documentsOf(unended.map(idOf)), { action, target, now });
	const lineage = await lineageOf(
		type,
		[...allowing].flatMap(([id, document]) => [id, ...chainIdsOf(document)]),
	);
	const readers = readersAt(allowing, lineage, { action, readsEvery });
	const leavesOut: TReadersLeftOut | undefined = !readsEvery ? "access" : unended.length >= MAX_PAGE_ROWS ? "limit" : undefined;
	return { readers, ...(leavesOut === undefined ? {} : { leavesOut }), ...readerEdges(readers, record, accessLevel) };
}

export class DelegationsController {
	#drawn: readonly string[] = [];
	#documents: TDelegationDocuments = new Map();
	#record: TRecordName | undefined;
	/** The read of the documents of the delegations the graph draws. A document is named by what it states, so one read is kept. */
	readonly drawn: LoadController<TDelegationDocuments>;
	/** The read of the delegations that allow reading the record the graph is about. */
	readonly readers: LoadController<TReadersRead>;

	readonly #clock: ClockController;
	readonly #changed: () => void;

	/** `changed` runs as either read ends, and each minute, or each second near an end, while a box states how far off its delegation's end is. */
	constructor(host: ReactiveControllerHost, changed: () => void) {
		this.#clock = new ClockController(host);
		this.#changed = changed;
		const unread = () => this.#drawn.filter((id) => !this.#documents.has(id));
		this.drawn = new LoadController<TDelegationDocuments>(
			host,
			() => readOutcome(async () => new Map([...this.#documents, ...(await documentsOf(unread()))])),
			(read) => {
				if (!read.ok) return;
				this.#documents = read.value;
				changed();
			},
		);
		this.readers = new LoadController<TReadersRead>(
			host,
			() => {
				const record = this.#record;
				if (record === undefined) throw new Error("the graph isn't about who reads a record, so no reader is read");
				return readOutcome(() => readersOf(record));
			},
			(read) => {
				if (read.ok) changed();
			},
		);
	}

	/** Returns the box of each capability of `quads`, for the page's own reader now, from the signed documents read so far. */
	notesOf(quads: readonly TQuad[]): TNodeNotes {
		const now = pageClock().now();
		// An end stated in seconds is stated again each second, from before its last minute until after the minute that follows it.
		const inSeconds = [...this.#documents.values()].some(({ expires }) => typeof expires === "string" && Math.abs(Date.parse(expires) - now) < 2 * MINUTE_MS);
		if (this.#documents.size > 0) this.#clock.coalesce("from now", inSeconds ? 1000 : MINUTE_MS, this.#changed);
		return delegationNotes(quads, this.#documents, { key: pageKey(), person: identityNow()?.person, origin: pageOrigin(), now, instant: instantSaid });
	}

	/** Reads the document of each delegation of `ids`, those the graph draws, where one isn't read yet. */
	draws(ids: readonly string[]): void {
		const added = ids.some((id) => !this.#drawn.includes(id));
		this.#drawn = ids;
		if (added) void this.drawn.refresh();
	}

	/** Reads who may read `record`, or stops that read where the graph isn't about it. */
	about(record: TRecordName | undefined): void {
		this.#record = record;
		if (record === undefined) this.readers.stop();
		else void this.readers.run();
	}

	/** The delegations that allow reading the record the graph is about, undefined where it isn't about that, and none until they are read. */
	get allowing(): TReadersRead | undefined {
		const { page } = this.readers;
		return this.#record === undefined ? undefined : (page ?? NONE);
	}
}
