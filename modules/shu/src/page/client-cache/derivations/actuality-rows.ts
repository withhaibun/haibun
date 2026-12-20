/**
 * Actuality's records as the rows a reader reads: a step, what was logged while it ran, and what it produced, each in the
 * order actuality put them, with what a step produced named on the row of the step a reader sees.
 */
import { referencedName } from "@haibun/core/lib/records/domains/unit.js";
import { HAIBUN_LOG_LEVELS, SUBSTEP_LEVEL, type THaibunLogLevel } from "@haibun/core/lib/domains/protocol.js";
import { LOG_MESSAGE_FIELD, LOG_MESSAGE_LABEL, LogMessageSchema, logMessageDomainDefinition } from "@haibun/core/lib/domains/log-message.js";
import { RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL, RunArtifactSchema, runArtifactDomainDefinition } from "@haibun/core/lib/domains/run-artifact.js";
import {
	SEQ_PATH_EDGE,
	SEQ_PATH_FIELD,
	SeqPathSchema,
	compareSeqPath,
	type TSeqPath,
	parseRecordName,
	type TRecordName,
	seqPathDomainDefinition,
} from "@haibun/core/lib/seq-path.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/domain-definition.js";
import { isPersisted, topologyEdges } from "@haibun/core/lib/domains/domain-topology.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import * as z from "zod";
import { CachedRecordRefused } from "../../domains/refusal.js";

/** How many records a reader is shown around where they are. */
export const ACTUALITY_WINDOW_SIZE = 10000;

/** One thing that happened: a step, something logged while it ran, or something it produced. */
export type TActualityRow = {
	kind: "step" | "said" | "produced";
	/** The step this row is, or the step it was logged during, and its path within the actuality feature: empty for a record that
	 *  doesn't name a step, which is a record of its actuality feature itself. */
	step: string;
	under: number[];
	at: number;
	level: THaibunLogLevel;
	/** The step's own text, or what was logged. */
	text: string;
	/** What the step called: the stepper and the action within it. The text states the step's words; this states what ran. */
	called?: string;
	/** When this record was written, or last written again: the instant a reader following actuality reads what happened
	 *  since. Absent on a record written before it was declared. */
	recordedAt?: number;
	/** What this step produced, named on the row a reader sees rather than on rows of its own: an actuality records a
	 *  produced thing under the step that made it, and that step can be part of the machinery a reader is not reading. */
	produced?: TActualityRow[];
	/** The step whose row carries this produced thing, where one in the window claims it. A view showing rows of steps
	 *  draws it there and doesn't give this row room; a view reading actuality's own document places it by its own reading. */
	carriedBy?: string;
	/** The step this one was run to carry out, on a substep: the step that established it, as its path within the
	 *  actuality feature. A reader shown a substep is shown which step ran it, and reads that step from here. */
	partOf?: number[];
	/** A step's outcome, why it failed where it did, and when it reached it. */
	status?: string;
	error?: string;
	/** The view this step showed, by the name the site declares it under. */
	showed?: string;
	endedAt?: number;
	/** What a produced thing is and where it is: an artifact is a file, and a row of it points at that file. */
	artifactType?: string;
	path?: string;
	featureRelativePath?: string;
	mediaType?: string;
	/** This record's own name, as written and as read: a step's is the step; what it logged or produced is named under it.
	 *  Read once here, so the code that orders, groups or shows a row doesn't parse the same id again. */
	id: string;
	name?: TRecordName;
	/** The record this row is of, and the type it is one of: what a page holds when it holds what it has read. */
	record: Record<string, unknown>;
	label: string;
};

/** The records a reader is looking at, oldest first, and the moments they span. */
export type TActualityWindow = { rows: TActualityRow[]; from?: number; to?: number };

/** The place of a row of one kind among the rows of one step: the step itself, then what it logged, then what it produced. */
const KIND_ORDER: Record<TActualityRow["kind"], number> = { step: 0, said: 1, produced: 2 };

/**
 * Two rows in the order actuality put them: by when; where a clock reads them as one instant, by their place in actuality;
 * within one step, by what the row is and which of those it is.
 *
 * An actuality outpaces a millisecond, so time alone leaves the rows of one instant in whatever order they were read, and a
 * reader watching actuality would see them settle into a different order on the next reading. Every part of a name is
 * compared, so the order is the same however the records were read.
 */
export function inActualityOrder(a: TActualityRow, b: TActualityRow): number {
	if (a.at !== b.at) return a.at - b.at;
	const byPath = compareSeqPath(a.under, b.under);
	if (byPath !== 0) return byPath;
	if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
	const [first, second] = [a.name?.ordinal, b.name?.ordinal];
	return first !== undefined && second !== undefined ? first - second : 0;
}

export const instant = (value: unknown): number => (typeof value === "string" ? Date.parse(value) : typeof value === "number" ? value : Number.NaN);

/** The refusal for a record whose stated time doesn't read as a date and time, so its row can't be placed. */
export const recordTimeRefusal = (id: string, value: unknown): string => `the record ${id} has the time ${JSON.stringify(value)}, which isn't a valid date and time`;

/** The instant a record states it happened at. A record whose time doesn't read as an instant is refused, since a row's
 *  instant orders it and places the cursor. */
function happenedAt(value: unknown, id: string): number {
	const at = instant(value);
	if (Number.isNaN(at)) throw new CachedRecordRefused(recordTimeRefusal(id, value));
	return at;
}

/** When a record was written, where it states. A time it states that doesn't read as an instant is refused, as `happenedAt` refuses it. */
const recorded = (at: string | undefined, id: string): { recordedAt?: number } => (at === undefined ? {} : { recordedAt: happenedAt(at, id) });

/** The id one reference names: a record the site served states it as the id, a record the device returns as the reference a read states. */
const referenceId = (value: unknown): string | undefined => (typeof value === "string" ? value : referencedName(value)?.id);

/** The ids a record's edge reaches, whichever way the record states them, or a refusal where one of them names no id. */
function edgeIds(record: Record<string, unknown>, edge: string): string[] {
	const stated = [record[edge]].flat();
	const ids = stated.map(referenceId).filter((id): id is string => id !== undefined);
	if (ids.length !== stated.length) throw new CachedRecordRefused(`the record ${String(record.id)} names what its ${edge} reaches as ${JSON.stringify(record[edge])}, not ids`);
	return ids;
}

/** The id a record's functional edge reaches: a record that states more than one for it is refused, since the edge reaches one record. */
function edgeId(record: Record<string, unknown>, edge: string): string | undefined {
	if (record[edge] === undefined) return undefined;
	const [reached, ...more] = edgeIds(record, edge);
	if (reached === undefined || more.length > 0)
		throw new CachedRecordRefused(`the record ${String(record.id)} names what its ${edge} reaches as ${JSON.stringify(record[edge])}, not one id`);
	return reached;
}

/** Each edge a type declares, and whether the declaration states it functional: one that reaches one record. */
function declaredEdges(definition: TDomainDefinition): Record<string, boolean> {
	const { topology } = definition;
	if (!isPersisted(topology)) throw new Error(`the type ${definition.selectors.join(", ")} declares no edges for its rows to read`);
	return Object.fromEntries(Object.entries(topologyEdges(topology)).map(([edge, declared]) => [edge, declared.functional === true]));
}

const STEP_EDGES = declaredEdges(seqPathDomainDefinition);
const LOG_MESSAGE_EDGES = declaredEdges(logMessageDomainDefinition);
const RUN_ARTIFACT_EDGES = declaredEdges(runArtifactDomainDefinition);

/** The step a logged or produced record names as its own, else the record itself: what is logged outside every step,
 *  which is where an actuality reports what went wrong after a step ended, is a record of its actuality feature by its own name. */
const stepOf = (record: Record<string, unknown>, id: string): string => edgeId(record, SEQ_PATH_EDGE.isPartOf) ?? id;

/** A record's name and its path: the path of the step it names where it names one, else its own. */
const named = (id: string, step: string): { name?: TRecordName; under: number[] } => {
	const name = parseRecordName(id);
	if (name === undefined) return { under: [] };
	const of = parseRecordName(step);
	return { name, under: of === undefined ? name.path : of.path };
};

/** A record with each of its edges stated as the id it reaches, or as the ids where the edge isn't functional, which is how every reader
 *  of a row reads the record the row holds. */
const withEdgeIds = (edges: Record<string, boolean>, record: Record<string, unknown>): Record<string, unknown> => ({
	...record,
	...Object.fromEntries(
		Object.entries(edges).flatMap(([edge, functional]) => (record[edge] === undefined ? [] : [[edge, functional ? edgeId(record, edge) : edgeIds(record, edge)]])),
	),
});

/** A record as its type's schema states it, or a refusal that names the type, the record and each field the schema refuses, so a
 *  record a device cached that the schema doesn't read is refused with the remedy that deletes the device's cache. */
function parsedRecord<S extends z.ZodType>(schema: S, label: string, record: Record<string, unknown>): z.output<S> {
	const parsed = schema.safeParse(record);
	if (parsed.success) return parsed.data;
	throw new CachedRecordRefused(`the ${label} record ${String(record.id)} doesn't match the ${label} schema: ${z.prettifyError(parsed.error)}`);
}

/** A step's record, its edges as the ids they reach, whichever way the record states them. Everything that reads a step's record reads it here. */
export const stepRecord = (record: Record<string, unknown>): Record<string, unknown> => withEdgeIds(STEP_EDGES, record);

/** A step's record as its type states it. */
export const parsedStep = (record: Record<string, unknown>): TSeqPath => parsedRecord(SeqPathSchema, SEQ_PATH_LABEL, stepRecord(record));

/** A step, as a row. */
function stepRow(held: Record<string, unknown>): TActualityRow {
	const record = stepRecord(held);
	const step = parsedRecord(SeqPathSchema, SEQ_PATH_LABEL, record);
	const ended = instant(step[SEQ_PATH_FIELD.endedAtTime]);
	const level = step[SEQ_PATH_FIELD.level];
	const { name, under } = named(step.id, step.id);
	// A step run to carry another one out reports at the level substeps report at, which is what SUBSTEP_LEVEL is, and
	// its path is the path of the step that ran it with its own index after: the step that established it is read off
	// the path rather than by parsing the edge again.
	const partOf = level === SUBSTEP_LEVEL && under.length > 1 ? under.slice(0, -1) : undefined;
	const status = step[SEQ_PATH_FIELD.actionStatus];
	const error = step[SEQ_PATH_FIELD.error];
	const showed = step[SEQ_PATH_FIELD.showed];
	const called = step[SEQ_PATH_FIELD.called];
	return {
		kind: "step",
		record,
		label: SEQ_PATH_LABEL,
		id: step.id,
		...(name === undefined ? {} : { name }),
		under,
		step: step.id,
		at: happenedAt(step[SEQ_PATH_FIELD.generatedAtTime], step.id),
		...recorded(step[SEQ_PATH_FIELD.recordedAtTime], step.id),
		level,
		...(partOf === undefined ? {} : { partOf }),
		text: step[SEQ_PATH_FIELD.stepText],
		status,
		...(Number.isNaN(ended) ? {} : { endedAt: ended }),
		...(error === undefined ? {} : { error }),
		...(showed === undefined ? {} : { showed }),
		...(called === undefined ? {} : { called }),
	};
}

/** Something logged, as a row. */
function saidRow(held: Record<string, unknown>): TActualityRow {
	const record = withEdgeIds(LOG_MESSAGE_EDGES, held);
	const said = parsedRecord(LogMessageSchema, LOG_MESSAGE_LABEL, record);
	const id = said[LOG_MESSAGE_FIELD.id];
	const step = stepOf(record, id);
	const { name, under } = named(id, step);
	return {
		kind: "said",
		record,
		label: LOG_MESSAGE_LABEL,
		id,
		...(name === undefined ? {} : { name }),
		under,
		step,
		at: happenedAt(said[LOG_MESSAGE_FIELD.generatedAtTime], id),
		...recorded(said[LOG_MESSAGE_FIELD.recordedAtTime], id),
		level: said[LOG_MESSAGE_FIELD.level],
		text: said[LOG_MESSAGE_FIELD.message],
	};
}

/** Something produced, as a row. What an actuality produced as its work reports where its steps do; a trace of its own
 *  machinery reports under them, which is what its level states. */
function producedRow(held: Record<string, unknown>): TActualityRow {
	const record = withEdgeIds(RUN_ARTIFACT_EDGES, held);
	const made = parsedRecord(RunArtifactSchema, RUN_ARTIFACT_LABEL, record);
	const id = made[RUN_ARTIFACT_FIELD.id];
	const step = stepOf(record, id);
	const { name, under } = named(id, step);
	const path = made[RUN_ARTIFACT_FIELD.path];
	const featureRelativePath = made[RUN_ARTIFACT_FIELD.featureRelativePath];
	const mediaType = made[RUN_ARTIFACT_FIELD.mediaType];
	return {
		kind: "produced",
		record,
		label: RUN_ARTIFACT_LABEL,
		id,
		...(name === undefined ? {} : { name }),
		under,
		step,
		at: happenedAt(made[RUN_ARTIFACT_FIELD.generatedAtTime], id),
		...recorded(made[RUN_ARTIFACT_FIELD.recordedAtTime], id),
		level: made[RUN_ARTIFACT_FIELD.level],
		text: made[RUN_ARTIFACT_FIELD.artifactType],
		artifactType: made[RUN_ARTIFACT_FIELD.artifactType],
		...(path === undefined ? {} : { path }),
		...(featureRelativePath === undefined ? {} : { featureRelativePath }),
		...(mediaType === undefined ? {} : { mediaType }),
	};
}

/** One record as the row it is, whichever type it is: the one place a record becomes a row. */
export function rowOfRecord(label: string, record: Record<string, unknown>): TActualityRow {
	if (label === LOG_MESSAGE_LABEL) return saidRow(record);
	if (label === RUN_ARTIFACT_LABEL) return producedRow(record);
	return stepRow(record);
}

/** Each record once, in the order actuality put them: two readings of one record are one row. */
export function oneEach(rows: TActualityRow[]): TActualityRow[] {
	return [...new Map(rows.map((r) => [r.id, r])).values()].sort(inActualityOrder);
}

/**
 * What a step produced, named on the row of the step a reader sees.
 *
 * An actuality records a produced thing under the step that made it, and that step is often part of the machinery: a
 * screenshot taken after every step is recorded under a step of its own. A reader reads the step they wrote, so the
 * shot is claimed by the nearest step among the rows of the window, and that step's row states it carries it. The row
 * itself stays in the window, because a window is one reading that every view reads: a view of actuality's steps draws
 * the shot on the step's row, and actuality's document draws it on the same row. A produced thing whose step is not among
 * the rows is unclaimed and is read as the row it is.
 *
 * A row shows its own step's products as they are. It shows a product it carries for a step it doesn't render once for
 * each path at which the product is served. A hidden step that saves an image and a hidden step that checks the same file then
 * show one image on the row of the step that ran them. A repeated product is still carried, so a view doesn't draw a row
 * of its own for it.
 */
export function producedUnderSteps(rows: TActualityRow[]): TActualityRow[] {
	const byPath = new Map<string, TActualityRow>();
	// A row is the same object across reads, and a step's shot can be recorded after the step: each pass states what the
	// rows of this window hold rather than adding to what an earlier pass over other rows stated.
	for (const row of rows) {
		if (row.kind === "produced") row.carriedBy = undefined;
		if (row.kind === "step" && row.name) {
			row.produced = undefined;
			byPath.set(row.name.path.join("."), row);
		}
	}
	const carried = new Map<TActualityRow, TActualityRow[]>();
	for (const row of rows) {
		if (row.kind !== "produced") continue;
		let host: TActualityRow | undefined;
		for (let i = row.under.length; i > 0 && host === undefined; i--) host = byPath.get(row.under.slice(0, i).join("."));
		if (host === undefined) continue;
		row.carriedBy = host.step;
		const held = carried.get(host);
		if (held === undefined) {
			carried.set(host, [row]);
			continue;
		}
		const repeats = row.step !== host.step && row.path !== undefined && held.some((one) => one.step !== host.step && one.path === row.path);
		if (!repeats) held.push(row);
	}
	for (const [host, produced] of carried) host.produced = produced;
	return rows;
}

/** A window and the moments it spans: its first and last row's instants. What a step produced is claimed where the
 *  window is assembled, since one read returns part of it. */
export function windowOf(rows: TActualityRow[]): TActualityWindow {
	return { rows, ...(rows.length ? { from: itemAt(rows, 0).at, to: itemAt(rows, rows.length - 1).at } : {}) };
}

/** The actuality feature of the newest row that names one, which is the actuality feature a window of these rows shows. */
export function newestActualityFeature(rows: TActualityRow[]): string | undefined {
	for (let i = rows.length - 1; i >= 0; i--) {
		const { name } = itemAt(rows, i);
		if (name) return name.actuality;
	}
	return undefined;
}

/** The types of an actuality's records, each with the field that places one in time. What a reader is shown of an actuality, what
 *  draws the shape of an actuality and what a device deletes when it deletes an actuality are the same records, so all of them read
 *  this. */
export type TActualityType = {
	label: string;
	timeField: string;
	/** Read whatever it reports at: the row of the step that produced it is what shows it, so the level a reader chose
	 *  states whether that step is shown rather than whether this is read. */
	atEveryLevel?: boolean;
	/** Read at the level substeps report at as well, where a reader asked for the steps run to carry other steps out. */
	widensBySubsteps?: boolean;
};

export const ACTUALITY_TYPES: ReadonlyArray<TActualityType> = [
	{ label: SEQ_PATH_LABEL, timeField: SEQ_PATH_FIELD.generatedAtTime, widensBySubsteps: true },
	{ label: LOG_MESSAGE_LABEL, timeField: LOG_MESSAGE_FIELD.generatedAtTime },
	{ label: RUN_ARTIFACT_LABEL, timeField: RUN_ARTIFACT_FIELD.generatedAtTime, atEveryLevel: true },
];

/** The levels at or above the one a reader asked for, which is what a level filter means. */
export function levelsFrom(minLevel: THaibunLogLevel): THaibunLogLevel[] {
	return HAIBUN_LOG_LEVELS.slice(HAIBUN_LOG_LEVELS.indexOf(minLevel)) as THaibunLogLevel[];
}
