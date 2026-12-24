/**
 * Reads a supervised run's outcome from its output as each chunk arrives.
 *
 * A supervised run writes each event as one JSON object per line. These are the events a serving instance sends over
 * SSE. Console prose doesn't carry them. Each lifecycle event of a level is a move of the actuality machine, so the
 * outcome is the state the machine reaches over those events: the features, the steps and the failures. Each chunk is
 * read as it arrives, because a bounded tail read afterwards holds only the latest output. A verbose run's output
 * exceeds any bounded tail.
 */
import * as z from "zod";
import { isArtifactPathOf } from "@haibun/core/lib/domains/capture-locator.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { errorDetail } from "@haibun/core/lib/util/index.js";
import { ActualityMoveSchema, INITIAL_ACTUALITY, transition, type TActuality } from "@haibun/core/lib/actuality/machines/actuality.js";
import type { TLevelMoved, TLineEnded } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import { failureText } from "@haibun/core/lib/actuality/derivations/step-records.js";
import {
	CHECK_NO,
	CHECK_YES,
	EVENT_KIND,
	EVENT_TYPE,
	isHandedOutEvent,
	isNestedEvent,
	LIFECYCLE_STAGE,
	LifecycleEvent,
	type TStepEvent,
} from "@haibun/core/lib/domains/protocol.js";
import { type TApplying, type TWaypointReached, withStepEvent } from "../derivations/run-assertions.js";

/**
 * One event from a supervised run's output, as the fields a reader of its outcome reads.
 *
 * This process reads the output of a run it forked. `SseSubscriber` reads the events of a run that this process didn't
 * fork. It reads them from that run's endpoint. Both read the same events.
 */
const RunEventSchema = z.looseObject({ kind: z.string(), timestamp: z.number().optional(), artifactType: z.string().optional(), path: z.unknown().optional() });
type TRunEvent = z.infer<typeof RunEventSchema>;

/** Parses one line of a run's output as an event, which is the whole line. Returns undefined for a line of console prose, one that quotes an event among them:
 *  its text may be a page's or a model's. */
function eventOf(line: string): TRunEvent | undefined {
	if (!line.startsWith("{")) return undefined;
	try {
		const parsed = RunEventSchema.safeParse(JSON.parse(line));
		return parsed.success ? parsed.data : undefined;
	} catch {
		// A line that starts with `{` and doesn't parse as JSON is console prose. A supervised run's report holds it.
		return undefined;
	}
}

/** Returns whether a line of a run's output is an event, and not console prose. */
export const isEvent = (line: string): boolean => eventOf(line) !== undefined;

/** Returns the events in a run's output. Lines of console prose are skipped. */
export function runEvents(output: string): TRunEvent[] {
	return output.split("\n").flatMap((line): TRunEvent[] => {
		const event = eventOf(line);
		return event ? [event] : [];
	});
}

/**
 * What a supervised run has emitted so far: the state the actuality machine reaches over its events, when each open line began, the lines
 * open that apply a waypoint's rule, the artifact paths of the latest images it captured, up to IMAGES_KEPT, and of the latest HTML it saved, its
 * report. A run that InstanceStepper starts emits events because `runEnvironment` sets NDJSON output. `key` is the key its supervisor gave
 * it, whose directory holds its artifacts, or undefined for an actuality whose artifacts nothing reads. `pending` holds the line a read ended within.
 * `unread` is why the first event that couldn't be read wasn't, so the outcome may lack what that event stated.
 */
export type TRunOutcome = {
	key?: string;
	actuality: TActuality;
	began: Map<string, number>;
	applying: TApplying;
	images: readonly string[];
	report?: string;
	pending: string;
	unread?: string;
};

/** The most image paths an outcome keeps, so a run that captures one at each step stays within what a read returns. */
export const IMAGES_KEPT = 20;

export const emptyOutcome = (key?: string): TRunOutcome => ({ key, actuality: INITIAL_ACTUALITY, began: new Map(), applying: new Map(), images: [], pending: "" });

/** What a chunk of a run's output moved: each level above a step that the machine moved, each waypoint a line reached, and each line
 *  that wasn't nested or handed out and that reached a waypoint or failed. */
export type TRunRead = { moved: TLevelMoved[]; reached: TWaypointReached[]; lines: TLineEnded[] };

export const emptyRead = (): TRunRead => ({ moved: [], reached: [], lines: [] });

/** The message for an artifact event whose path isn't the artifact path of a file its own actuality saved. */
export const artifactOutsideRunRefusal = (path: string, key: string): string => `the artifact path ${path} doesn't name a file in the directory of the actuality ${key}`;

/** The message for a line that ended without an event of its start. */
export const lineNotStartedRefusal = (id: string): string => `the line ${id} ended, but no event states its start. Send a line's start event before its end event.`;

/** Takes a step's event into `outcome`: when an open line began, and the waypoint its end reached, which `read` receives with the line's
 *  end where the line reached a waypoint or `failed`. */
function readStepEvent(outcome: TRunOutcome, event: TStepEvent, failed: boolean, read: TRunRead): void {
	const { applying, reached } = withStepEvent(outcome.applying, event);
	outcome.applying = applying;
	if (reached !== undefined) read.reached.push(reached);
	if (event.stage === LIFECYCLE_STAGE.start) return void outcome.began.set(event.id, event.timestamp);
	const began = outcome.began.get(event.id);
	outcome.began.delete(event.id);
	if (isNestedEvent(event) || isHandedOutEvent(event) || (reached === undefined && !failed)) return;
	if (began === undefined) throw new Error(lineNotStartedRefusal(event.id));
	read.lines.push({ ended: event, began });
}

/** The first step of a run's actuality that failed as the actuality's own failure, as its id, its text and why it failed. */
export const firstFailure = ({ failures }: TActuality): string | undefined => (failures[0] === undefined ? undefined : failureText(failures[0]));

/** A duration in milliseconds as seconds with one decimal. */
export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** The shortest wait before a config's process started that its line states. */
const WAIT_STATED_MS = 100;

/** How long a suite's config took: its process, from when it started to its end, and the wait before it started, for the supervisor's
 *  shared setup and for a lane held by another config. */
export type TConfigTimes = { tookMs: number; waitedMs: number };

/** The line that states how a suite's config ended: its label, how many features ran, how many steps failed, the first failure, its exit
 *  status, how long its process took and, where it waited to start, how long. */
export function endedLine(label: string, actuality: TActuality, ended: number, { tookMs, waitedMs }: TConfigTimes): string {
	const failed = firstFailure(actuality);
	const said = `${actuality.features.length} features ran, ${actuality.failures.length} steps failed${failed === undefined ? "" : `, first ${failed}`}, exit ${ended}`;
	const waited = waitedMs < WAIT_STATED_MS ? "" : `, after ${seconds(waitedMs)} waiting`;
	return `${label} ${ended === 0 ? CHECK_YES : CHECK_NO} ${said}, its process took ${seconds(tookMs)}${waited}`;
}

/**
 * Reads one event of a run into its outcome, and adds to `read` the move of a level above a step that the machine took, the waypoint
 * a line reached, and the line. A supervisor reads each event of its child's output, and a direct run each event its own actuality emits.
 */
export function readRunEvent(outcome: TRunOutcome, event: unknown, read: TRunRead): void {
	const parsed = RunEventSchema.safeParse(event);
	if (!parsed.success) return;
	const { data } = parsed;
	if (data.kind === EVENT_KIND.artifact && outcome.key !== undefined && typeof data.path === "string") {
		if (!isArtifactPathOf(outcome.key, data.path)) throw new Error(artifactOutsideRunRefusal(data.path, outcome.key));
		if (data.artifactType === "html") outcome.report = data.path;
		if (data.artifactType === "image") outcome.images = [...outcome.images, data.path].slice(-IMAGES_KEPT);
	}
	if (data.kind !== EVENT_KIND.lifecycle) return;
	// A level's event moves the machine. A feature start appears twice, once as an event and once from the console formatter,
	// and the machine holds the feature once.
	const move = ActualityMoveSchema.safeParse(data);
	if (!move.success) return;
	const after = transition(outcome.actuality, move.data);
	if (move.data.type === EVENT_TYPE.step) {
		const step = LifecycleEvent.parse(data);
		if (step.type !== EVENT_TYPE.step) throw new Error(`a run's step event ${move.data.id} doesn't parse as a step's event`);
		readStepEvent(outcome, step, after.failures.length > outcome.actuality.failures.length, read);
	}
	if (after !== outcome.actuality && move.data.type !== EVENT_TYPE.step) {
		if (data.timestamp === undefined) throw new Error(`a run's ${move.data.type} ${move.data.stage} of ${move.data.id} has no timestamp, and every lifecycle event must have one`);
		read.moved.push({ move: move.data, after, timestamp: data.timestamp });
	}
	outcome.actuality = after;
}

/**
 * Reads a chunk of a run's output into its outcome, and returns each move of a level above a step that the machine took, and each
 * waypoint a line reached.
 *
 * A read usually ends mid-line. The unfinished line is held in `pending` and joined to the next read. Without
 * `pending`, an event that spans two reads would be dropped without an error.
 */
export function readRunOutput(outcome: TRunOutcome, output: string): TRunRead {
	const read = emptyRead();
	const lines = (outcome.pending + output).split("\n");
	// A split returns at least one part, and its last part is the line the read ended within.
	outcome.pending = itemAt(lines, lines.length - 1);
	for (const event of runEvents(lines.slice(0, -1).join("\n"))) {
		try {
			readRunEvent(outcome, event, read);
		} catch (e) {
			// The output is the child's, so what it writes doesn't end the process that reads it. The outcome states the reason, and the later events are read.
			outcome.unread ??= errorDetail(e);
		}
	}
	return read;
}
