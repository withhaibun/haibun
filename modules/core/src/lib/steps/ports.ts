/**
 * The ports of the step infrastructure: the events hub and the sinks it writes through, the secrets it obscures, and the
 * store of quads that core's in-memory store and the backing stores implement.
 */
import type { THaibunEvent, TArtifactEvent, THaibunLogLevel, TEventKind } from "../domains/protocol.js";
import type { TAccessBound, TWriteBound } from "../domains/actions.js";
import type { z } from "zod";
import type { AccessQueryLevel, TTypeLevels } from "../domains/resources.js";
import type { TFeatureStep } from "./domains/stepper.js";
import type {
	TClusteredQuads,
	TClusteredQuadsOpts,
	TDensityQuery,
	TDensityResult,
	TDistinctValues,
	TGraphQuery,
	TQuad,
	TQuadPattern,
	TRecordsPage,
	TRecordType,
	TChangesAnnounced,
} from "./domains/quad-types.js";
import type { TReadVersion, TRecordName, TWritePort, TWrittenNodePort } from "../records/domains/unit.js";
import type { THeldAccess, TRecentAccessOpts } from "../records/domains/access-ring.js";
import type { TStepWrites } from "./domains/contract.js";

export interface IQuadLayer extends Iterable<TQuad> {
	add(quad: TQuad): void;
	delete(quad: TQuad): void;
	graphs(): string[];
	ofGraph(namedGraph: string): Iterable<TQuad>;
	ofSubject(namedGraph: string, subject: string): Iterable<TQuad>;
	candidates(pattern: TQuadPattern): Iterable<TQuad>;
	/** Returns the quad of each edge that reaches the record `name` names, without reading another edge. */
	edgesTo(name: TRecordName): Iterable<TQuad>;
	/** Yields the names of the records and references whose every quad was written before `time`, in epoch milliseconds, a page at a time. What a page names may be removed before the next is read. */
	writtenBefore(time: number): Iterable<TRecordName[]>;
	removeWhere(candidates: Iterable<TQuad>, matches: (quad: TQuad) => boolean): TQuad[];
	clear(): void;
	/** Runs `fn` in one transaction. A transaction inside another is undone alone where `fn` throws, and the outer one keeps its other changes. */
	transact?<T>(fn: () => T): T;
	/** Returns the pause of a batch that starts: each call resolves once the process has served what waited for it since the batch started or
	 *  last paused. A layer whose transactions block the process offers it, and a batch pauses after each of its transactions. */
	pausing?(): () => Promise<void>;
	close?(): void;
}

/** A subscriber of the events hub. It receives each event once the hub has obscured its secrets and stated its level. */
export type TEventSubscriber = (event: THaibunEvent) => void;

/** The events a subscriber receives. `kinds` delivers those kinds only, and is the only way to receive a blip. `names`
 *  delivers only blips whose declared name matches an entry in full or as a dotted prefix (`haibun.http` matches
 *  `haibun.http.request`), and requires `kinds` to include `"blip"`. */
export type TSubscribeOptions = { kinds?: readonly TEventKind[]; names?: readonly string[] };

/** Writes the serialized form of each narrated event, such as to the console. */
export type TEventSink = { write: (serialized: string) => void };

/** The secrets an event may hold: the value of each secret actuality holds. */
export type TSecrets = { values: () => readonly string[] };

/** The events hub. Every event of actuality is emitted through it once, and it delivers each to its subscribers and its sink. */
export interface IEventLogger {
	suppressConsole: boolean;
	/** Whether every event is written, for a process that reads them. It takes precedence over a monitor's console suppression. */
	readonly ndjsonForced: boolean;
	subscribe(callback: TEventSubscriber, options?: TSubscribeOptions): void;
	unsubscribe(callback: TEventSubscriber): void;
	hasSubscribers(kind: TEventKind, name?: string): boolean;
	emit(event: THaibunEvent): void;
	log(featureStep: TFeatureStep, level: THaibunLogLevel, message: string, attributes?: Record<string, unknown>): void;
	/** Logs at the level `level` names without a feature step, as a source that states its own level, such as a page, logs. */
	at(level: THaibunLogLevel, message: string, attributes?: Record<string, unknown>): void;
	/** Logs at a level without a feature step, such as from a cycle or a helper. */
	info(message: string, attributes?: Record<string, unknown>): void;
	debug(message: string, attributes?: Record<string, unknown>): void;
	/** Logs at debug and at the confidential level what one of actuality's own sources reports, such as what a page writes to its
	 *  console, whatever the read ceiling of the call in flight. */
	debugPrivate(message: string, attributes?: Record<string, unknown>): void;
	warn(message: string, attributes?: Record<string, unknown>): void;
	error(message: string, attributes?: Record<string, unknown>): void;
	artifact(artifact: TArtifactEvent): void;
}

/** Runs a read as the instance, outside the bound of the call in progress. */
export type TReadAsInstance = <T>(read: () => Promise<T>) => Promise<T>;

/** What a store reads of each write's call: the read bound and the write bound, the levels each type declares, the writes the
 *  contract of the step in progress allows, the record name of the activity in progress, which each version a write leaves names
 *  (`RecordChanges`), and the time on actuality's clock, which a store states on an edit's `updated` stamp and on the Revision
 *  it writes. */
export type TStoreLevels = {
	bound: () => TAccessBound;
	/** The read by which a store finds that a store it routes to holds a record that the caller doesn't read (`unreadRecords`). */
	asInstance: TReadAsInstance;
	writeBound: () => TWriteBound;
	declared: (label: string) => TTypeLevels | undefined;
	stepWrites: () => TStepWrites | undefined;
	currentStep: () => string;
	recordTime: () => string;
	/** The principal the instance acting as itself attributes a record to, where its type names whoever made it (`TMaker`). */
	instancePrincipal: () => string | undefined;
	/** The actor the caller acts as by a tally's `actorBy`, or undefined where the caller doesn't prove a key, so a card states the caller's own record. */
	actorOf: (actorBy: string) => string | undefined;
};

/** A store of quads: core's in-memory store, a backing store with a query engine, a page's copy of what a site served, or another
 *  instance's store. Every method is async, so an in-memory store and a store with a database implement one port. */
export interface IQuadStore extends TWritePort, Partial<TWrittenNodePort> {
	/** True for a store that another instance serves (RemoteQuadStore). A read scoped `"own"` reads what this instance is
	 *  authoritative for, so it skips such a store: its records are the serving instance's own, in that instance's report. */
	readonly isRemote?: boolean;
	/** Returns what the events announce of a change of the records of the type `label`, or undefined where they don't announce each. A store without it announces none. A shared cache keeps
	 *  no response made from such records, since no event drops it. */
	changesAnnounced?(label: string): TChangesAnnounced | undefined;
	/** Returns the types a text search reads. A store without it searches none. */
	searchedTypes?(): string[];

	/** Returns the version of the fields of the record `name` names, at the levels the reader reads, or null where the store
	 *  doesn't hold the record. An update that states the version is refused where the fields changed since. `readVersioned` reads
	 *  the version and then the record. */
	versionOf(name: TRecordName): Promise<TReadVersion>;

	/** Reads the most recent value of a subject and a predicate. */
	get(subject: string, predicate: string, namedGraph?: string): Promise<unknown | undefined>;

	/** Reads the quads a pattern matches. */
	query(pattern: TQuadPattern): Promise<TQuad[]>;

	/** Removes the quads of a named graph, or every quad this store holds in its own layer. */
	clear(namedGraph?: string): Promise<void>;

	/** Reads every quad. */
	all(): Promise<TQuad[]>;

	/** Reads a page of records. Rejects a page outside 1 to `MAX_PAGE_ROWS` records, a count ceiling above `COUNT_CEILING`,
	 *  and a read the store doesn't reach, with the text of `readRefusal`. Counts to the ceiling and states the page's order.
	 *  A page states at most `OUTGOING_EDGE_LIMIT` edges of each record, as `firstEdges` orders them, and its `omittedEdges` counts the rest of a record with more. A read of whole
	 *  records (`owned`) states every edge of each, and is refused with `everyEdgeRefusal` for a record that holds more than `MAX_REACHED_EDGES`. */
	readRecords(query: TGraphQuery): Promise<TRecordsPage>;

	/** Reads one record of a type by its id, at the level `accessLevel` states or every level the reader holds, parsed once by the
	 *  schema the type's domain registers, which `type` names beside the type's label; returns undefined where the store doesn't
	 *  hold the record. A store refuses a schema its declaration of the label doesn't register. A store over a transport sends the
	 *  label and parses what it receives with the schema. */
	readRecord<S extends z.ZodType>(type: TRecordType<S>, id: string, accessLevel: AccessQueryLevel): Promise<z.output<S> | undefined>;

	/** Returns the distinct values of a property, in order, up to `COUNT_CEILING`, and states where the count stopped. */
	distinctPropertyValues(label: string, property: string): Promise<TDistinctValues>;

	/** Counts the records in each division of a span of time, by each record's outcome. A view of a span of any length reads
	 *  this, and its time doesn't grow with the span. */
	density(query: TDensityQuery): Promise<TDensityResult>;

	/**
	 * Reads a sample of each requested type, or of every type the store holds where `types` is absent: the quads of up to
	 * `perTypeLimit` records of each type, and a summary of each type's count, so a view renders a `+N more` node where the
	 * sample leaves records out. Every store samples at its source and doesn't read every quad to slice the sample.
	 * `offset` reads the part of the sample after the records of each type that the parts before it hold, and each part states its records with
	 * the edges they state, at most `OUTGOING_EDGE_LIMIT` of each record, as `firstEdges` orders them. A type's
	 * `omittedUnder` counts the records that the parts through this one leave out, and its `omittedEdges` the edges this part leaves out of its records.
	 * `accessLevel` selects records as every other read's does, by `readableBy`: the sample and its counts hold the records
	 * at the stated level, within the caller's limit. An edge's target and a label are read within the limit alone.
	 */
	getClusteredQuads(opts: TClusteredQuadsOpts): Promise<TClusteredQuads>;

	/** Returns recent read/write activity observed by this store, newest first, bounded by `opts.accessLevel` and the reader's bound. */
	recentAccess?(opts: TRecentAccessOpts): Promise<THeldAccess[]>;

	/** Releases underlying resources held by this store when closing. */
	close?(): Promise<void>;
}

/**
 * A federated peer's clustered read: the sample a peer serves within an access level. A peer isn't a backing store that
 * a store routes reads and writes to: it doesn't serve a pattern query or a write. `site` is the peer's site principal,
 * which states the site of every record it serves.
 */
export interface TFederatedGraphSource {
	site: string;
	getClusteredQuads(opts: TClusteredQuadsOpts): Promise<TClusteredQuads>;
}
