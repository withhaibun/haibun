/**
 * The delegations a graph view states more of than its nodes: the signed document of each one it draws, and, where the graph is about who may read a record, the
 * delegations that allow it. Both are read under the page's own key, so the graph states no delegation, and no holder of one, that the page may not read.
 */
import { CAPABILITY_LABEL, recordReadAction, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { LinkRelations, SIGNED_BODY_KIND } from "@haibun/core/lib/domains/resources.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { pageBound, recordLevel } from "@haibun/core/lib/quad-types.js";
import { bodiesOfRecord, bodyIdOf } from "@haibun/core/lib/records/derivations/bodies.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { conditionExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import { referencedNames, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import * as z from "zod";
import type { ReactiveControllerHost } from "lit";
import { catalog } from "../../controllers/catalog-controller.js";
import { LoadController } from "../../controllers/load-controller.js";
import { queryGraph, readOutcome } from "../../controllers/read-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { pageOrigin } from "../../controllers/route-controller.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { pageClock } from "../../root.js";
import { readerEdges, readersAt, type TDelegationDocuments, type TReader, type TRestsOn } from "../derivations/delegations.js";

type TRow = Record<string, unknown>;
/** The delegations that allow reading a record, with the edges that state each. */
export type TReadersRead = { readonly readers: readonly TReader[] } & ReturnType<typeof readerEdges>;

/** What a graph states of who reads a record before the read of it ends, and of a record the page may not read. */
const NONE: TReadersRead = { readers: [], quads: [], notes: new Map() };

const DelegationDocumentSchema = z.looseObject({ id: z.string() });

/** Returns the records of the type `label` that `ids` name and the page may read. */
const named = async (label: string, ids: readonly string[], owned?: true): Promise<TRow[]> =>
	ids.length === 0
		? []
		: (await queryGraph({ label, named: [...ids], ...(owned === undefined ? {} : { owned }), bound: pageBound(ids.length), skipCount: true, accessLevel: appAccessLevel() }))
				.vertices;

/** Returns the signed document of each of the delegations `ids` name. A root isn't signed, so it has none. */
async function documentsOf(ids: readonly string[]): Promise<TDelegationDocuments> {
	const rows = await named(CAPABILITY_LABEL, ids, true);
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
const RESTS_ON = [LinkRelations.IN_REPLY_TO.rel, LinkRelations.WAS_DERIVED_FROM.rel];

/** Returns whether each of `rows` was revoked and what it rests on, and the same of each capability those rest on. */
async function lineageOf(type: ConcernType, rows: readonly TRow[]): Promise<ReadonlyMap<string, TRestsOn>> {
	const revoked = type.fieldOf(LinkRelations.REVOKED.rel);
	const edges = RESTS_ON.flatMap((rel) => type.edgeOf(rel) ?? []);
	const held = new Map<string, TRestsOn>();
	const asked = new Set<string>();
	for (let read = rows; read.length > 0; ) {
		for (const row of read)
			held.set(idOf(row), {
				revoked: revoked !== undefined && row[revoked] !== undefined && row[revoked] !== null,
				restsOn: edges.flatMap((edge) => referencedNames(row[edge]).map(({ id }) => id)),
			});
		const missing = [...new Set([...held.values()].flatMap(({ restsOn }) => restsOn))].filter((id) => !held.has(id) && !asked.has(id));
		for (const id of missing) asked.add(id);
		read = await named(type.label, missing);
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
	const [documents, lineage] = await Promise.all([documentsOf(unended.map(idOf)), lineageOf(type, unended)]);
	const readers = readersAt(documents, lineage, { action: recordReadAction({ accessLevel }), target: recordAddress(recordsAt(pageOrigin()), record.label, record.id), now });
	return { readers, ...readerEdges(readers, record, accessLevel) };
}

export class DelegationsController {
	#drawn: readonly string[] = [];
	#documents: TDelegationDocuments = new Map();
	#record: TRecordName | undefined;
	/** The read of the documents of the delegations the graph draws. A document is named by what it states, so one read is kept. */
	readonly drawn: LoadController<TDelegationDocuments>;
	/** The read of the delegations that allow reading the record the graph is about. */
	readonly readers: LoadController<TReadersRead>;

	/** `changed` runs as either read ends. */
	constructor(host: ReactiveControllerHost, changed: () => void) {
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

	/** The signed documents read so far, by the delegations' ids. */
	get documents(): TDelegationDocuments {
		return this.#documents;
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
