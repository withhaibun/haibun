import type { TRefusalCause } from "./refusal.js";
import type { TIndividualAddress } from "./references.js";
import { CauseSchema, EndedTraceSchema, UntestedSchema, type TStoreTrace } from "../actuality/domains/feature-trace.js";
import { MEDIA_TYPE } from "./media-types.js";
import * as z from "zod";
import { AccessLevelSchema } from "./resources.js";
import type { TRemedy, TStatementRefusal } from "../transport/domains/rpc-wire.js";
import type { TAssumedClaim } from "../records/domains/claim.js";
import type { TActuality } from "../actuality/machines/actuality.js";

// ============================================================================
// Constants
// ============================================================================

export const HAIBUN_LOG_LEVELS = ["debug", "trace", "log", "info", "warn", "error"] as const;
export const HaibunLogLevelSchema = z.enum(HAIBUN_LOG_LEVELS);
export type THaibunLogLevel = z.infer<typeof HaibunLogLevelSchema>;
/** Each log level by its name. */
export const LOG_LEVEL = HaibunLogLevelSchema.enum;
/** The level of an ordinary step and of an event that doesn't state one, and the `LOG_LEVEL` option's default. */
export const LOG_LEVEL_INFO = "info" satisfies THaibunLogLevel;
/** The kinds of event a monitor reads by name, and the stages of a lifecycle event. */
export const EVENT_KIND = { lifecycle: "lifecycle", log: "log", artifact: "artifact" } as const;
export const LIFECYCLE_STAGE = { start: "start", end: "end" } as const;
/** The values of the `LOG_LEVEL` option. They are the event levels and `none`. A monitor set to `none` doesn't show an event. */
export const SHOWN_LOG_LEVELS = [...HAIBUN_LOG_LEVELS, "none"] as const;
/** The schema of actuality's `LOG_LEVEL` option. BaseOptionsSchema validates the option with it. */
export const ShownLogLevelSchema = z.enum(SHOWN_LOG_LEVELS);
export type TShownLogLevel = z.infer<typeof ShownLogLevelSchema>;

/**
 * The marks form one related set. A mark varies in two visual properties, and each property carries one kind of information.
 *
 * WEIGHT indicates how much a line should interrupt a reader. Emoji-weight marks indicate an outcome, a warning or an
 * error. A reader must not miss these lines. Thin glyphs indicate frequent, unremarkable lines. A log of ordinary
 * activity then shows thin glyphs, and an exceptional line is visible among them. Under this rule an exceptional line
 * doesn't carry a thin glyph.
 *
 * SHAPE indicates what a mark reports: a verdict, a tried claim, a returned call or structure. Actuality's verdicts are
 * the check and the cross. A claim actuality tried carries the modal-logic diamond. The diamond indicates possibility,
 * not a pass or a failure. It is filled where the claim held and hollow where the claim didn't hold. A failed call that
 * actuality handed out carries the return arrow. The call failed, but actuality isn't broken. Actuality returns the
 * failure to the call's caller. The caller handles the failure. Container and flow marks are geometric because they
 * indicate structure, not an outcome.
 */

// Verdicts: the outcome actuality determined. A verdict has emoji weight because a reader looks for it.
export const CHECK_YES = "✅";
export const CHECK_NO = "❌";

// A nested call's failure is part of its line's proof, and the line's own verdict states whether the proof holds, so its
// mark isn't a verdict mark. It carries less weight than a verdict.
export const MAYBE_CHECK_NO = "◇";

// Handed-out calls: a negative seqPath segment marks a call actuality handed out, such as a model's tool call or an RPC.
// Actuality returns the call's failure to its caller. That failure isn't actuality failing, so its mark isn't a verdict,
// and the line still shows a mark.
export const RETURNED_TO_CALLER = "↩️";

// BDD Structure (Geometric Containers)
export const ICON_FEATURE = "⧇"; // Root container (High visibility)
export const ICON_SCENARIO = "⬢"; // Concrete logic node (Solid Hex)

/** Returns whether a lifecycle event is of a call nested in a line's proof. A nested call that fails doesn't fail its line:
 *  its line's own record states whether the proof holds, so a nested failure reads apart from a line's failure. */
export function isNestedEvent(event: { level?: string }): boolean {
	return event.level === SUBSTEP_LEVEL;
}

/** Returns whether the event's id has a negative seqPath segment. A negative segment marks a call actuality handed out,
 *  such as a model's tool call or an RPC. Actuality returns the call's failure to its caller. The caller handles the
 *  failure, so the failure isn't actuality failing. */
export function isHandedOutEvent(event: { id?: string }): boolean {
	return String(event.id ?? "")
		.split(".")
		.some((n) => Number.parseInt(n, 10) < 0);
}
/** Whether a step's failure is the feature's own. A nested call's failure is part of its line's proof, and its line's record
 *  states whether the proof holds. A synthetic dispatch has a negative seqPath index, and its failure is the failure of the
 *  step that dispatched it. */
export const ownFailure = (step: { isSubStep?: boolean; seqPath?: readonly number[] }): boolean => step.isSubStep !== true && !step.seqPath?.some((n) => n < 0);
/** The mark of a prose step. Prose states what a reader reads and doesn't state an outcome, so its mark isn't a verdict. */
export const ICON_STEP_PROSE = "¶";

export const ICON_DEFAULT = "•";

/** The mark of the option a control holds, beside it in the list the control offers. */
export const CHOSEN_MARK = "✓";

/** The mark of a control whose step requires an action its reader doesn't hold. */
export const ICON_LOCKED = "🔒";
/** The mark of the held action that allowed a step. */
export const ICON_ALLOWED = "🔓";

// Structured Output
export const ICON_ARTIFACT = "⌬"; // Benzene ring
export const Origin = { defined: "defined", var: "var", env: "env", quoted: "quoted" } as const;
export type TOrigin = keyof typeof Origin;

export type TDebugSignal = "fail" | "step" | "continue" | "retry" | "next";

/** The level of a substep's record and lifecycle events. EventLogger also caps a substep's log statements at this level,
 *  except a warning or an error. The level is below each view's default level, so a view doesn't show a substep's record,
 *  events, products or capped logs until a reader selects this level or a lower one. That output is infrastructure, not
 *  something a reader requested. */
export const SUBSTEP_LEVEL: THaibunLogLevel = "trace";
/** The level of an ordinary step's record and lifecycle events. */
const STEP_LEVEL: THaibunLogLevel = LOG_LEVEL_INFO;

/** Returns the level of a step's record and lifecycle events. The step's end event carries its products, so the products
 *  have the same level. */
export const stepLevel = (isSubStep?: boolean): THaibunLogLevel => (isSubStep ? SUBSTEP_LEVEL : STEP_LEVEL);

/** The levels of actuality, outermost first. A lifecycle event of a level is a move of the actuality machine, and the
 *  record of each level states its level. */
export const EVENT_TYPE = { actuality: "actuality", feature: "feature", scenario: "scenario", step: "step" } as const;
export const ACTUALITY_LEVELS = [EVENT_TYPE.actuality, EVENT_TYPE.feature, EVENT_TYPE.scenario, EVENT_TYPE.step] as const;
export type TActualityLevel = (typeof ACTUALITY_LEVELS)[number];

export const SCENARIO_START = EVENT_TYPE.scenario;
export const FEATURE_START = EVENT_TYPE.feature;
/** The actions of the headings: a feature's and a scenario's. */
export const HEADINGS: readonly string[] = [FEATURE_START, SCENARIO_START];
/** The action of a step that declares `prose`: a line that is read and states no step. */
export const PROSE_ACTION = "prose";

/** The headings of a feature's text, by the action of the step whose line declares one: the line's prefix, and the heading's level. */
const DECLARES: ReadonlyMap<string, { prefix: string; level: number }> = new Map([
	[FEATURE_START, { prefix: "Feature:", level: 1 }],
	[SCENARIO_START, { prefix: "Scenario:", level: 2 }],
]);

/** Returns the heading a step's line declares, with its name, which is the trimmed text after the prefix, or undefined for any other step. A
 *  `feature` or `scenario` action of any stepper declares one. */
export function headingOf({ actionName, in: line }: { actionName: string; in: string }): { name: string; title: string; level: number } | undefined {
	const declares = DECLARES.get(actionName);
	if (declares === undefined) return undefined;
	const { prefix, level } = declares;
	const name = line.replace(new RegExp(`^${prefix}\\s*`), "").trim();
	return { name, title: `${prefix} ${name}`, level };
}

/** The status words, stated once. `pending` marks work that hasn't started, `running` work in progress, and `completed`,
 *  `failed`, `stopped` and `interrupted` how it ended. `stopped` marks work whose caller aborted it; a stop isn't a fault, so it
 *  doesn't count as a failure or a pass. `interrupted` marks work whose process ended before the work did, by a crash, a kill
 *  or a restart. The process can't state it, so the next start of the store that holds the work's record states it, and it
 *  doesn't count as a failure or a pass either. `skipped` marks a step that isn't run. `untested` marks a feature that stopped at a line
 *  that is unknown because a service it reads doesn't respond (`earl:untested`). Every other status set is a subset of
 *  these words or a mapping of them. */
export const STATUS = {
	pending: "pending",
	running: "running",
	completed: "completed",
	failed: "failed",
	stopped: "stopped",
	interrupted: "interrupted",
	skipped: "skipped",
	untested: "untested",
} as const;
export type TStatus = (typeof STATUS)[keyof typeof STATUS];
/** Whether a scenario's heading starts with the pending status, as the heading of a scenario that states a requirement the
 *  steppers don't provide yet does. Its lines don't resolve or run. */
export const isPendingScenario = (heading: string): boolean => heading.trimStart().toLowerCase().startsWith(`${STATUS.pending} `);
/** The statuses of a lifecycle event: every word but `pending`, since an event marks a lifecycle that started. */
const LIFECYCLE_STATUS_SCHEMA = z.enum([STATUS.running, STATUS.completed, STATUS.failed, STATUS.stopped, STATUS.skipped, STATUS.untested]);
/** How a step ended. */
export type TStepEnd = typeof STATUS.completed | typeof STATUS.failed | typeof STATUS.stopped;
/** The word a persisted record or file stores for each status it holds: a step's SeqPath record, a test run's record and
 *  the run-once file. Each has stored `passed` for `completed` since it began, and stores, pages, features and files read
 *  that word, so a record keeps it; the other words are the vocabulary's own. */
export const RECORDED_STATUS = {
	running: STATUS.running,
	completed: "passed",
	failed: STATUS.failed,
	stopped: STATUS.stopped,
	interrupted: STATUS.interrupted,
	untested: STATUS.untested,
} as const satisfies Partial<Record<TStatus, string>>;
export type TRecordedStatus = (typeof RECORDED_STATUS)[keyof typeof RECORDED_STATUS];

export const STAY_ALWAYS = "always";
export const STAY_FAILURE = "failure";
export const STAY = "STAY";
/** The option that selects actuality's events as NDJSON on stdout, for a script or a person that reads them there. */
export const NDJSON = "NDJSON";
/** With this option the CLI runs a group only when a dependency changed since the group last passed. It applies to the
 *  chain a script runs, so a run that another run starts doesn't inherit it. */
export const ONCE = "ONCE";
/** The option that lists the module options a process inherited from its supervisor's environment. Such an option may name a stepper
 *  the process doesn't load, which the process leaves unread without a warning, since the option is the supervisor's. */
export const INHERITED_OPTIONS = "INHERITED_OPTIONS";

export const STEP_DELAY = "STEP_DELAY";
/** The option that moves each port a run's steppers open by a number, so two runs of one config on one host open different ports. */
export const PORT_OFFSET = "PORT_OFFSET";
export const DEFAULT_DEST = "default";
export const CONTINUE_AFTER_ERROR = "CONTINUE_AFTER_ERROR";

const HAIBUN = "HAIBUN";
export const BASE_PREFIX = `${HAIBUN}_`;
/** The prefix of a stepper's option in the environment and in a base's config. The stepper's name and the option's name follow it. */
export const MODULE_OPTION_PREFIX = `${BASE_PREFIX}O_`;
export const CAPTURE = "capture";

// ============================================================================
// Utilities
// ============================================================================

/** The mark of a log event at each level. Info lines are frequent, so their mark is a thin glyph, and a line below info has the default mark.
 *  Warning and error lines are exceptional, so their marks have emoji weight. The error mark differs from the failure verdict, so an error's
 *  line doesn't show a second failure verdict. */
export const LOG_LEVEL_ICONS = { debug: ICON_DEFAULT, trace: ICON_DEFAULT, log: ICON_DEFAULT, info: "⊳", warn: "⚠️", error: "⛔" } as const satisfies Record<
	THaibunLogLevel,
	string
>;

export class Timer {
	static START_TIME = Date.now();

	static since() {
		return Date.now() - Timer.START_TIME;
	}
}

export function shortenURI(uri: string): string {
	try {
		const url = new URL(uri);
		return url.pathname.split("/").pop() || uri;
	} catch {
		return uri;
	}
}

// ============================================================================
// Formatting
// ============================================================================

/** The end of a line in a text, which each later line of a shown text follows with an indent. */
const LINE_END = /\r\n|[\r\n]/;
const LATER_LINE = "\n    ";
/** A control character, with the colour a terminal's escape sequence sets. */
const CONTROL = /\p{Cc}(?:\[[\d;]*m)?/gu;
/** Returns `text`, which a step, a page or a model may have written, as a console shows it: each control character is a space, so the text doesn't move the terminal's
 *  cursor or recolor it, and each line after its first is indented, so a reader sees which lines belong to one entry. */
const shownText = (text: string): string =>
	text
		.split(LINE_END)
		.map((line) => line.replace(CONTROL, " "))
		.join(LATER_LINE);

export class EventFormatter {
	static shouldDisplay(event: THaibunEvent, minLevel: TShownLogLevel): boolean {
		const minLevelIndex = SHOWN_LOG_LEVELS.indexOf(minLevel);
		const eventLevelIndex = HAIBUN_LOG_LEVELS.indexOf(event.level);

		if (eventLevelIndex < minLevelIndex) {
			return false;
		}

		if (event.kind === EVENT_KIND.lifecycle) {
			if (event.type === EVENT_TYPE.step) return event.stage === LIFECYCLE_STAGE.end;
			if (event.type === EVENT_TYPE.feature || event.type === EVENT_TYPE.scenario) return event.stage === LIFECYCLE_STAGE.start;
			return false;
		}
		if (event.kind === EVENT_KIND.log) {
			return true;
		}
		return false;
	}

	static getDisplayLevel(event: THaibunEvent): string {
		if (event.kind === EVENT_KIND.lifecycle) {
			return LOG_LEVEL_INFO;
		}
		if (event.kind === EVENT_KIND.log) {
			return event.level;
		}
		return LOG_LEVEL_INFO;
	}

	static formatLineElements(event: THaibunEvent, lastLevel?: string) {
		const time = (Timer.since() / 1000).toFixed(3);
		const emitter = event.emitter || event.source;
		const level = this.getDisplayLevel(event);
		const showLevel = lastLevel === level ? level.charAt(0) : level;

		let icon = "";
		let id = "";
		let message = "";

		if (event.kind === EVENT_KIND.lifecycle) {
			if (event.type === EVENT_TYPE.feature) {
				icon = ICON_FEATURE;
				message = event.featurePath;
			} else if (event.type === EVENT_TYPE.scenario) {
				icon = ICON_SCENARIO;
				message = event.scenarioName;
			} else {
				icon = statusIcon({ ...event, status: event.status === STATUS.completed ? RECORDED_STATUS.completed : event.status });
				id = event.id ? `${event.id}` : "";
				// A step event always has `in`. An actuality event may not have it.
				if (event.type === EVENT_TYPE.step) {
					message = event.in;
				} else {
					if (event.in) {
						message = event.in;
					}
				}

				if (event.error) message += ` (${event.error})`;
			}
		} else if (event.kind === EVENT_KIND.log) {
			icon = LOG_LEVEL_ICONS[event.level];
			id = event.id ? `${event.id}` : "";
			message = event.message;
		}
		return { time, emitter, level, showLevel, icon, id, message };
	}

	static formatLine(event: THaibunEvent, lastLevel?: string): string {
		const { time, emitter, showLevel, icon, id, message } = this.formatLineElements(event, lastLevel);
		const prefix = showLevel.padStart(8) + ` █ ${time}:${emitter}`.padEnd(40) + ` ｜ `;
		// The brackets around a step's path are display formatting only. An id has one form wherever it is stored or matched.
		return shownText(prefix + `${icon} ${id ? `[${id}] ` : ""}${message}`);
	}
}

// ============================================================================
// Step results
// ============================================================================

/** The field of products that holds the trace of the step that returned them. */
export const TRACE_SEQ_PATH = "_seqPath";
/** What a step returned that states the path of its record, which actuality recorded. */
export const TracedSchema = z.object({ [TRACE_SEQ_PATH]: z.array(z.number()) });
/** The field of a call's products that addresses the record of the step the call ran, by its type and its id, for a caller outside
 *  actuality, which reads or names that record by it. */
export const TRACE_RECORD = "_record";

/** Hypermedia product field keys. Use these constants instead of string literals. */
export const HYPERMEDIA = {
	/** The domain label of the result, such as a persisted type's name. */
	TYPE: "_type",
	/** Human-readable one-liner for CLI output and document view captions */
	SUMMARY: "_summary",
	/** The `description` of the producing step's products domain. The product carries it, so a person, an LLM or an agent reads the product's description without calling show steps. Unset where the products domain doesn't have a description. */
	DESCRIPTION: "_description",
	/** Web component tag that renders this product (e.g. "shu-monitor-column") */
	COMPONENT: "_component",
	/** The pane that shows the product, which its component opens: the product's domain. */
	VIEW: "_view",
	/** The record the products are about, by its type and id: the pane that shows that record presents them, as their domain is. */
	ABOUT: "_about",
	/** HATEOAS affordances: what can be done next, keyed by rel */
	LINKS: "_links",
	/** For destructive operations: condition to check reversibility, apply to execute undo */
	UNDO: "_undo",
} as const;

/** Returns a product's own data. The result omits the `_seqPath` and `_record` traces and the `_type`, `_summary`, `_description`,
 *  `_component`, `_view` and `_links` markers that dispatch adds to a product of a named domain, and the `_about` a step states. A reader parses the result with the product's own
 *  schema. */
export function productData(products: Record<string, unknown>): Record<string, unknown> {
	const {
		[TRACE_SEQ_PATH]: _trace,
		[TRACE_RECORD]: _record,
		[HYPERMEDIA.TYPE]: _type,
		[HYPERMEDIA.SUMMARY]: _summary,
		[HYPERMEDIA.DESCRIPTION]: _description,
		[HYPERMEDIA.COMPONENT]: _component,
		[HYPERMEDIA.VIEW]: _view,
		[HYPERMEDIA.ABOUT]: _about,
		[HYPERMEDIA.LINKS]: _links,
		...data
	} = products;
	return data;
}

/** The schema of a step's products as a reader reads them: `schema` parses them after productData drops the markers that
 *  dispatch adds. */
export const shownIn = <S extends z.ZodType<unknown, Record<string, unknown>>>(schema: S) => z.record(z.string(), z.unknown()).transform(productData).pipe(schema);

export type THypermediaProducts = {
	[TRACE_SEQ_PATH]?: TSeqPath;
	[TRACE_RECORD]?: TIndividualAddress;
	[HYPERMEDIA.TYPE]?: string;
	[HYPERMEDIA.SUMMARY]?: string;
	[HYPERMEDIA.DESCRIPTION]?: string;
	[HYPERMEDIA.COMPONENT]?: string;
	[HYPERMEDIA.VIEW]?: string;
	[HYPERMEDIA.ABOUT]?: TIndividualAddress;
	[HYPERMEDIA.LINKS]?: Record<
		string,
		{ method: string; params?: Record<string, unknown>; schema?: Record<string, unknown>; summary?: string; asks?: "read" | "act"; capability?: string; kaname?: true }
	>;
	[HYPERMEDIA.UNDO]?: { condition: string; apply: string };
	[key: string]: unknown;
};

/** Whether an event is a step's end, after which the facts a view reads can differ. A read isn't recorded as
 *  actuality's step, so a view's read doesn't end a step. */
export const isStepEnd = (event: { kind?: unknown; type?: unknown; stage?: unknown }): boolean =>
	event.kind === EVENT_KIND.lifecycle && event.type === EVENT_TYPE.step && event.stage === LIFECYCLE_STAGE.end;

/** Whether a step's event or row states that it called the prose action, so the line is prose. */
export const isProseStep = ({ actionName }: { actionName?: string }): boolean => actionName === PROSE_ACTION;

/**
 * How the logic engine ended a goal, with its EARL outcome where EARL states one: proved (earl:passed), refuted by what a
 * step returned or a stated falsity (earl:failed), unknown where a step doesn't prove or refute it (earl:cantTell), and a
 * contradiction where it is both proved and refuted.
 */
export const VERDICT = { proved: "proved", refuted: "refuted", unknown: "unknown", contradiction: "contradiction" } as const;
export type TVerdict = (typeof VERDICT)[keyof typeof VERDICT];
/** The truth values each verdict is told, as Belnap's four values read it: proved is told true, refuted false, a contradiction both, and
 *  unknown neither. */
export const BELNAP_TOLD = {
	[VERDICT.proved]: ["true"],
	[VERDICT.refuted]: ["false"],
	[VERDICT.contradiction]: ["true", "false"],
	[VERDICT.unknown]: [],
} as const satisfies Record<TVerdict, readonly ("true" | "false")[]>;
/** The verdict of what is told true, told false, both or neither. */
export const belnapVerdict = (hasTrue: boolean, hasFalse: boolean): TVerdict =>
	hasTrue ? (hasFalse ? VERDICT.contradiction : VERDICT.proved) : hasFalse ? VERDICT.refuted : VERDICT.unknown;
/** The mark a verdict shows beside its word, so colour isn't the only signal of a statement's status. */
export const VERDICT_MARK = { proved: "✓", refuted: "⨯", unknown: "?", contradiction: "⊥" } as const satisfies Record<TVerdict, string>;
/** The mark of each status a record states. A status that ended uses a verdict's mark, a running one a flow mark, a stopped one a square, and one whose
 *  process ended before it did a broken arrow. A feature that is untested, since a service it reads doesn't respond, has the mark of its unknown line. */
export const STATUS_ICONS = {
	[RECORDED_STATUS.running]: "⫸",
	[RECORDED_STATUS.completed]: CHECK_YES,
	[RECORDED_STATUS.failed]: CHECK_NO,
	[RECORDED_STATUS.stopped]: "◼",
	[RECORDED_STATUS.interrupted]: "↯",
	[RECORDED_STATUS.untested]: VERDICT_MARK.unknown,
} as const satisfies Record<TRecordedStatus, string>;
const isRecordedStatus = (status: string | undefined): status is TRecordedStatus => status !== undefined && Object.hasOwn(STATUS_ICONS, status);

/** The mark of the status a record states, read with the line it is of: a nested call's failure is part of its line's proof, a handed-out call's failure
 *  returns to its caller, and prose that ended states no outcome. The terminal and every view of the page mark a line by it. A status that no
 *  record states has the default mark. */
export function statusIcon(line: { status?: string | undefined; level?: string; id?: string; actionName?: string }): string {
	if (line.status === RECORDED_STATUS.failed && isNestedEvent(line)) return MAYBE_CHECK_NO;
	if (line.status === RECORDED_STATUS.failed && isHandedOutEvent(line)) return RETURNED_TO_CALLER;
	if (line.status === RECORDED_STATUS.completed && isProseStep(line)) return ICON_STEP_PROSE;
	return isRecordedStatus(line.status) ? STATUS_ICONS[line.status] : ICON_DEFAULT;
}
/** A statement's status as a view shows it: a verdict, or assumed where the statement rests on input from outside actuality and
 *  a claim hasn't determined it. */
export const STATEMENT_STATUS = { ...VERDICT, assumed: "assumed" } as const;
export type TStatementStatus = (typeof STATEMENT_STATUS)[keyof typeof STATEMENT_STATUS];
/** The mark each status shows beside its word. */
export const STATUS_MARK = { ...VERDICT_MARK, assumed: "≈" } as const satisfies Record<TStatementStatus, string>;

/** The stepper a configuration lists to supply the logic engine that proves every step. */
export const LOGIC_STEPPER = "@haibun/logic/logic-stepper";

/**
 * The one result type of a step's action. Step actions, the logic engine's proofs, the feature loop and RPC transports use
 * it. A proof's result states the verdict of its goal.
 */
/** What a result carries beside its outcome. `untested` (`earl:untested`) marks an unknown result whose cause is outside the actuality: a read
 *  whose service doesn't respond (`actionUnresponsive`), or a feature whose prose requires a task that isn't completed. A feature that stops on
 *  it is untested, and a plan states the one cause for both. */
type TActionResultCarries = { products?: THypermediaProducts; controlSignal?: TDebugSignal; artifact?: TArtifactEvent; verdict?: TVerdict; untested?: true };
/** The checks of a step's contract a call ran, as the N3 facts each check read, which the step's record holds and from which a
 *  why view requests the check's proof, and, for a step whose products are assumed, the claims about each record it wrote. */
type TContractChecks = { checks: string; assumed?: readonly TAssumedClaim[] };
/** The statement of a step's contract that refused a call, and the checks the call ran. */
export type TContractRefusal = TContractChecks & { statement: TStatementRefusal };
/** A refusal a step states for a party outside the instance, as a route returns it: the HTTP status, and the refusal's own words,
 *  which leave out the step's internal detail. */
export type TStatedRefusal = { status: number; message: string };

/** A step passed or failed. A failure carries an `errorMessage` that states the reason, the remedy a caller can act on where one
 *  exists, as data a page renders as a control, the contract's statement that refused the call where one did, and the refusal the
 *  step stated for a party outside the instance where it stated one. A call whose contract holds carries the checks it ran. */
export type TActionResult =
	| (TActionResultCarries & { ok: true; errorMessage?: undefined; contract?: TContractChecks })
	| (TActionResultCarries & { ok: false; errorMessage: string; refused?: TRefusalCause; remedy?: TRemedy; contract?: TContractRefusal; stated?: TStatedRefusal });

export const OK: TActionResult = { ok: true };

/** A result's verdict: the verdict it states, or proved where it passed and refuted where it failed. */
export const verdictOf = (result: TActionResult): TVerdict => (result.verdict === undefined ? (result.ok ? VERDICT.proved : VERDICT.refuted) : result.verdict);

export type TStepValueValue = unknown;
export type TStepArgs = Record<string, TStepValueValue>;

export type TStepValue = { term: string; domain: string; value?: TStepValueValue; origin: TOrigin; readonly?: boolean; secret?: boolean };

export type TProvenanceIdentifier = { in?: string; seq: number[]; when: string };

// Result Types

export type TSeqPath = number[];
/** How many places of a line's seqPath come before its place in its feature: the host and the feature. */
const FEATURE_PLACES = 2;
/** The seqPath of a feature's line: `[hostId, featureNum, scenarioNum, ...resolved]`, where `resolved` is the line's place among its
 *  scenario's lines, as the resolver numbers them. A multi-host deployment sets a hostId for each instance, so observations from
 *  different instances don't collide, and a cross-host join can union them by seqPath. */
export const lineSeqPath = (hostId: number, featureNum: number, scenarioNum: number, resolved: readonly number[]): TSeqPath => [hostId, featureNum, scenarioNum, ...resolved];
/** The place in its feature of the line at `seqPath`, as `lineSeqPath` states it: its scenario, then its place among the scenario's lines. */
export const placeInFeature = (seqPath: readonly number[]): TSeqPath => seqPath.slice(FEATURE_PLACES);

/**
 * An action's result with the trace of its step.
 * Extends TActionResult with where and when the step ran.
 */
export type TStepResult = TActionResult & {
	name: string;
	/** The step's line as its records state it, with a secret it states obscured. */
	in: string;
	/** The digest of the line as its caller states it, where `in` states another text, so two lines that differ in a secret are told apart. */
	lineDigest?: string;
	/** The feature file that contains the step's line. A step called over RPC or MCP doesn't have one. */
	path?: string;
	lineNumber?: number;
	seqPath: TSeqPath;
	/** True for a call nested in a line's proof. */
	isSubStep?: boolean;
	start?: number;
	end?: number;
};

/**
 * A summary of a feature's steps, computed as a reduction over them instead of a list of them.
 *
 * A feature that services requests for weeks runs more steps than a process can hold. A reader of the result reads the
 * count, the first start, the last end and the failed step. Actuality updates each value as the feature runs, so the
 * summary takes the same memory for ten steps or ten million.
 */
export type TFeatureSteps = {
	/** The number of steps the feature ran. */
	count: number;
	/** When the first step began and when the last step ended. */
	firstStart?: number;
	lastEnd?: number;
	/**
	 * The step that actuality reports as failed. A negative seqPath segment marks a synthetic dispatch, such as a model's
	 * tool call or an RPC. A synthetic dispatch can fail, and the step that made it can recover. A nested call's failure
	 * is part of its line's proof. Actuality therefore reports the feature's own failed line ahead of either. Where every
	 * failure is a synthetic dispatch or a nested call, actuality reports the first failure.
	 */
	failed?: TStepResult;
};

export type TFeatureResult = {
	path: string;
	ok: boolean;
	/** The summary of its steps. */
	steps: TFeatureSteps;
	/** The full results of the most recent steps the feature ran, up to RESULTS_READ_IN_FULL. `steps` summarizes every step. */
	stepResults: TStepResult[];
	/** The name of each pending scenario the feature states, in order. */
	pending: string[];
	/** Where the feature stopped at a line that is unknown because a service it reads doesn't respond: the line and why. The feature is
	 *  untested rather than failed, so `ok` holds. */
	untested?: { line: string; why: string };
	/** What the feature read and wrote of the store, and whether that trace is whole (L5). A feature traces itself where its actuality read
	 *  the digest of its dependencies, which is where its actuality is recorded. */
	trace?: TStoreTrace;
};

export type TExecutorResult = {
	ok: boolean;
	/** Actuality's levels as the actuality machine holds them once the actuality ended, or as they stood where a phase
	 *  before the actuality failed. */
	actuality: TActuality;
	tag: unknown;
	shared: unknown;
	featureResults: TFeatureResult[];
	failure?: { stage: string; error: { details: Record<string, unknown>; message: string } };
	steppers?: unknown[];
};

// ============================================================================
// Prompt Types
// ============================================================================

export const Prompt = z.object({ id: z.string(), message: z.string(), context: z.unknown().optional(), options: z.array(z.string()).optional() });
export type TPrompt = z.infer<typeof Prompt>;

// ============================================================================
// Event Schema
// ============================================================================

const BaseEvent = z.object({
	id: z.string().describe("Unique identifier for the event, typically the seqPath"),
	timestamp: z.number().int().describe("Absolute epoch timestamp in milliseconds"),
	source: z.string().default("haibun").describe("Source of the event"),
	emitter: z.string().optional().describe("Code location that emitted the event (e.g. Executor:238)"),
	level: HaibunLogLevelSchema.default(LOG_LEVEL_INFO).describe("Log level for filtering"),
	accessLevel: AccessLevelSchema.optional().describe(
		"The access level of what the event may reveal. An event that doesn't state one takes the read level of the call that emitted it. Actuality sends the event only to a follower that may read at this level.",
	),
});

/** The level an event reports at, as the protocol reads it from any event. */
export const EventLevelSchema = BaseEvent.pick({ level: true });

// Lifecycle Events
const LifecycleEventCommon = BaseEvent.extend({
	kind: z.literal(EVENT_KIND.lifecycle),
	stage: z.enum(LIFECYCLE_STAGE),

	// How the level stands
	status: LIFECYCLE_STATUS_SCHEMA.optional(),
	error: z.string().optional(),
});

// Specific Events
const FeatureEvent = LifecycleEventCommon.extend({
	type: z.literal(EVENT_TYPE.feature),
	featurePath: z.string().describe("Feature file path"),
	featureName: z.string().describe("Feature display name"),
	featureSourcePath: z
		.string()
		.min(1)
		.optional()
		.describe("The feature file, by the package that holds it and its path from the top of its repository, where a package holds the file"),
	cause: CauseSchema.optional().describe("Why the feature ran or was skipped, which its end states where its process planned it"),
	trace: EndedTraceSchema.optional().describe("What the feature read and wrote, which its end states where its process read the digests of its sources"),
	untested: UntestedSchema.optional().describe("The line the feature stopped at untested and why, which its end states where it ended untested"),
});

const ScenarioEvent = LifecycleEventCommon.extend({ type: z.literal(EVENT_TYPE.scenario), scenarioName: z.string().describe("Scenario name"), featurePath: z.string().optional() });

const StepEventCommon = LifecycleEventCommon.extend({
	type: z.literal(EVENT_TYPE.step),
	in: z.string().describe("The step's line"),
	lineNumber: z.number().optional(),
	stepperName: z.string(),
	actionName: z.string(),
	stepValuesMap: z.record(z.string(), z.unknown()).optional(),
	products: z.record(z.string(), z.unknown()).optional(),
	isAsync: z.boolean().optional(),
	featurePath: z.string().optional(),
});
const StepStartEvent = StepEventCommon.extend({ stage: z.literal(LIFECYCLE_STAGE.start) });
/** A step's end states the verdict its record states, so a reader of the events keeps an unknown line apart from a refuted one. */
export const StepEndEvent = StepEventCommon.extend({ stage: z.literal(LIFECYCLE_STAGE.end), verdict: z.enum(VERDICT).describe("The step's verdict, as its record states it") });
const StepEvent = z.union([StepStartEvent, StepEndEvent]);

// The actuality's events
const GenericLifecycleEvent = LifecycleEventCommon.extend({
	type: z.literal("actuality"),
	in: z.string().optional(),
	products: z.record(z.string(), z.unknown()).optional(),
	lineNumber: z.number().optional(),
	featurePath: z.string().optional(),
});

export const LifecycleEvent = z.union([FeatureEvent, ScenarioEvent, StepEvent, GenericLifecycleEvent]);

// Log Events
/** The attributes of a log event that reports a failure outside a step's own result, such as a background task's tick: the
 *  event it reports and the step of that event. A reader of actuality's log reads a failure by these keys. Dotted keys are
 *  OpenTelemetry's convention, so an exporter carries them without a translation. */
export const EVENT_ATTRIBUTE = { event: "haibun.event", seqPath: "haibun.seqPath" } as const;
/** The value of the event attribute of a log event that reports a step's failure. */
export const STEP_FAILURE_EVENT = "step.failure";

export const LogEvent = BaseEvent.extend({
	kind: z.literal(EVENT_KIND.log),
	level: HaibunLogLevelSchema,
	message: z.string(),
	attributes: z.record(z.string(), z.unknown()).optional(), // Structured log data
});

// Artifact Events - Base
const BaseArtifact = BaseEvent.extend({
	kind: z.literal(EVENT_KIND.artifact),
	/** The level of the artifact event. A view shows an artifact on the row of the step that produced it, whatever that
	 *  step's level. This level doesn't determine whether a reader sees the artifact. */
	level: HaibunLogLevelSchema.default(LOG_LEVEL_INFO),
});

// Artifact Subtypes
export const ImageArtifact = BaseArtifact.extend({ artifactType: z.literal("image"), path: z.string(), mimetype: z.string().default(MEDIA_TYPE.png) });

export const VideoArtifact = BaseArtifact.extend({
	artifactType: z.literal("video"),
	path: z.string(),
	mimetype: z.string().default(MEDIA_TYPE.webm),
	isTimeLined: z.boolean().default(true),
	startTime: z.number().optional().describe("Epoch timestamp when video recording started"),
	duration: z.number().optional(),
});

export const VideoStartArtifact = BaseArtifact.extend({ artifactType: z.literal("video-start"), startTime: z.number().describe("Relative start time of video in milliseconds") });

export const HtmlArtifact = BaseArtifact.extend({ artifactType: z.literal("html"), path: z.string(), mimetype: z.string().default(MEDIA_TYPE.html) });

export const SpeechArtifact = BaseArtifact.extend({
	artifactType: z.literal("speech"),
	path: z.string(),
	mimetype: z.string().default(MEDIA_TYPE.mpeg),
	transcript: z.string().optional(),
	durationS: z.number().optional(),
});

const JsonArtifact = BaseArtifact.extend({ artifactType: z.literal("json"), json: z.record(z.string(), z.unknown()), mimetype: z.string().default(MEDIA_TYPE.json) });

const MermaidArtifact = BaseArtifact.extend({ artifactType: z.literal("mermaid"), source: z.string(), mimetype: z.string().default(MEDIA_TYPE.mermaid) });

export const HttpTraceArtifact = BaseArtifact.extend({
	artifactType: z.literal("http-trace"),
	httpEvent: z.enum(["request", "response"]),
	trace: z.object({
		frameURL: z.string().optional(),
		requestingPage: z.string().optional(),
		requestingURL: z.string().optional(),
		method: z.string().optional(),
		headers: z.record(z.string(), z.string()).optional(),
		postData: z.unknown().optional(),
		status: z.number().optional(),
		statusText: z.string().optional(),
	}),
	mimetype: z.string().default(MEDIA_TYPE.json),
});

export const ResolvedFeaturesArtifact = BaseArtifact.extend({
	artifactType: z.literal("resolvedFeatures"),
	resolvedFeatures: z.array(z.unknown()),
	index: z.number().optional(),
	mimetype: z.string().default(MEDIA_TYPE.json),
});

// Generic file artifact for other types
const FileArtifact = BaseArtifact.extend({ artifactType: z.literal("file"), path: z.string(), mimetype: z.string() });

export const ArtifactEvent = z.discriminatedUnion("artifactType", [
	ImageArtifact,
	VideoArtifact,
	VideoStartArtifact,
	HtmlArtifact,
	SpeechArtifact,
	JsonArtifact,
	MermaidArtifact,
	HttpTraceArtifact,
	ResolvedFeaturesArtifact,
	FileArtifact,
]);

/** The signal actuality sends when the steps its registry holds change. A page that read the steps reads them again. */
export const STEPS_CHANGED = "steps-changed";

// Control Events
export const ControlEvent = BaseEvent.extend({
	kind: z.literal("control"),
	// Debugger signals: fail, step, continue, retry, next
	// System signals: break, pause, resume, steps-changed
	signal: z.enum([
		"fail", // fail the step
		"step", // single-step mode
		"continue", // continue without debug
		"retry", // retry failed step (rerunStep)
		"next", // skip to next step (nextStep)
		"break",
		"pause",
		"resume",
		STEPS_CHANGED,
	]),
	args: z.record(z.string(), z.unknown()).optional(),
});

// Blip events: a blip records one fine-grained occurrence where it happens. Actuality doesn't retain a blip. A blip uses
// the event transport, but actuality delivers it only to a subscriber that requested its kind. Actuality doesn't narrate a
// blip, so a blip doesn't write a console line or reach a subscriber that doesn't list kinds. lib/domains/blips.ts contains the
// declarations.
export const BlipEvent = BaseEvent.extend({
	kind: z.literal("blip"),
	name: z.string().describe("Declared blip name, dotted and namespaced, e.g. haibun.http.request"),
	seqPath: z.string().optional().describe("The seqPath of the step actuality was executing. An exporter attaches the blip to that step's span."),
	value: z.number().optional().describe("The measured value, in the declaration's unit"),
	attributes: z.record(z.string(), z.unknown()).optional(),
});

// Union Type
export const HaibunEvent = z.union([LifecycleEvent, LogEvent, ArtifactEvent, ControlEvent, BlipEvent]);

export type TLifecycleEvent = z.infer<typeof LifecycleEvent>;
export type TStepEvent = z.infer<typeof StepEvent>;
export type TStepEndEvent = z.infer<typeof StepEndEvent>;
export type TLogEvent = z.infer<typeof LogEvent>;
export type TArtifactEvent = z.infer<typeof ArtifactEvent>;
export type TJsonArtifact = z.infer<typeof JsonArtifact>;
export type TBlipEvent = z.infer<typeof BlipEvent>;
export type THaibunEvent = z.infer<typeof HaibunEvent>;
export type TEventKind = THaibunEvent["kind"];
