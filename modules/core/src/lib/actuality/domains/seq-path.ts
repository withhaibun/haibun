/**
 * A SeqPath individual holds a step's hierarchical identifier in the graph.
 *
 * dispatchStep writes a SeqPath individual into the shared store for each step it records.
 * The `isPartOf` edge links each individual to its parent, so the individuals form a tree.
 * A step with the seqPath `0.1.2.5` has the parent `0.1.2`. A record that a step emits
 * references the step through an `isPartOf` edge or a `seqPath` property. A query follows
 * these links from any individual to every record of its actuality.
 *
 * resources.ts declares the label (SEQ_PATH_LABEL), and protocol.ts the words a record
 * stores for its status (RECORDED_STATUS). This file declares the schema, the domain
 * selectors and the domain definition that steppers register.
 */
import { MAKER } from "../../domains/domain-topology.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { ActionSchema } from "../../domains/actions.js";
import { itemAt } from "../../domains/item-at.js";
import * as z from "zod";
import { ACTUALITY_LEVELS, HAIBUN_LOG_LEVELS, RECORDED_STATUS, VERDICT } from "../../domains/protocol.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { SYNTHETIC_FEATURE_NUM } from "../../domains/host-id.js";
import { EARL_SUBJECT, PROV_ACTIVITY, TRACE_TERMS } from "../../domains/vocabularies.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { SOURCE_VERSION_LABEL } from "../../domains/record-labels.js";
import {
	ACCESS_BROADEST_FIRST,
	type TTypeLevels,
	NOTE_LABEL,
	LinkRelations,
	PersistedVertexSchema,
	PRINCIPAL_LABEL,
	PROPERTY_HOLDS,
	RESOURCE_LABEL,
	SEQ_PATH_LABEL,
	type TDomainDefinition,
} from "../../domains/resources.js";
import { declareDomain } from "../../domains/declared-at.js";
import { stepMethodName, type TStepMethod } from "../../steps/domains/step-method.js";

const SEQ_PATH_DOMAIN = "seq-path";

// SeqPath conventions:
// - A feature's line uses [hostId, feature, scenario, step, ...], and a line's proof extends the line's path with each
//   position of the proof.
// - An ad hoc transport call uses [hostId, SYNTHETIC_FEATURE_NUM, adHocSeq] (host-id.ts).

/** The segments of a feature line's path, [hostId, feature, scenario, step], and of a call a transport carries, [hostId,
 *  SYNTHETIC_FEATURE_NUM, adHocSeq]. */
const FEATURE_LINE_SEGMENTS = 4;
const TRANSPORTED_CALL_SEGMENTS = 3;

/** The path of the line that contains a step: the outermost step whose path is a prefix of the step's. A step's record is
 *  part of the record of its path's prefix, so the line's record is the outermost step's record. */
export const linePathOf = (path: number[]): number[] => path.slice(0, path[1] === SYNTHETIC_FEATURE_NUM ? TRANSPORTED_CALL_SEGMENTS : FEATURE_LINE_SEGMENTS);

/** Format a hierarchical seqPath number array as the canonical string id (e.g. [0,1,2,5] → "0.1.2.5"). */
export function formatSeqPath(seqPath: number[]): string {
	return seqPath.join(".");
}

/** Parse the canonical dot-joined form back to the number tuple. Returns null when the input isn't seqPath-shaped.
 *  An empty segment isn't a zero, so `1..2` isn't a seqPath. */
export function parseSeqPath(id: string): number[] | null {
	if (!/^-?\d+(\.-?\d+)*$/.test(id)) return null;
	return id.split(".").map((p) => Number.parseInt(p, 10));
}

/** Joins the stepper name and the action name with a dot into the `called` value of a step's record. */
export const calledOf = (stepperName: string, actionName: string): string => `${stepperName}.${actionName}`;

/** Splits the `called` value of a step's record into the stepper name and the action name. */
export function calledParts(called: string): { stepperName: string; actionName: string } {
	const at = called.indexOf(".");
	if (at < 1 || at === called.length - 1) throw new Error(`"${called}" isn't a stepper name and an action name joined by a dot, such as StepperName.actionName`);
	return { stepperName: called.slice(0, at), actionName: called.slice(at + 1) };
}

/** Returns the method that calls the step the `called` value of a step's record names. */
export function calledMethod(called: string): TStepMethod {
	const { stepperName, actionName } = calledParts(called);
	return stepMethodName(stepperName, actionName);
}

/** Separates a fact's seqPath from the product field in a fact's id. A fact's id names a field where the step's
 *  product has a domain for each field. */
const FACT_FIELD_MARK = "#";

/** Returns a fact's id: the record name of the step that produced the fact, which holds the actuality feature and the step path,
 *  followed by the product field where the fact is one field of the product. */
export function factIdOf(step: TRecordName, field?: string): string {
	const named = formatRecordName(step);
	return field === undefined ? named : `${named}${FACT_FIELD_MARK}${field}`;
}

/** Reads the step path of the step that produced a fact from the fact's id. Returns null where the id doesn't name a step's record. */
export function factSeqPath(factId: string): number[] | null {
	return parseRecordName(itemAt(factId.split(FACT_FIELD_MARK), 0))?.path ?? null;
}

/** The refusal of a fact id that doesn't start with the record name of the step that produced it. */
export const factIdWithoutRecordRefusal = (factId: string): string =>
	`the fact id "${factId}" doesn't start with a step's record name. A fact's id starts with the record name of the step that produced it.`;

/** Returns the record name of the step that produced a fact, which opens as that step's record. Throws where the id doesn't
 *  name a step's record, since a fact's id is the record name of the step that produced it. */
export function producingStepRecord(factId: string): string {
	const named = itemAt(factId.split(FACT_FIELD_MARK), 0);
	if (parseRecordName(named) === undefined) throw new Error(factIdWithoutRecordRefusal(factId));
	return named;
}

/**
 * Returns the leading dot-joined integer seqPath of an id and discards any suffix. Returns null where the id doesn't
 * begin with one. An event's id begins with the seqPath of the step that emitted the event.
 *
 * Examples: "0.1.5.3" → "0.1.5.3"; "0.1.5.3.artifact.0" → "0.1.5.3"; "foo.bar" → null.
 */
export function extractSeqPathPrefix(id: string): string | null {
	const match = id.match(/^-?\d+(?:\.-?\d+)*/);
	return match ? match[0] : null;
}

/** The field that holds a record's actuality: its actuality feature, the actuality's key and the number of the record's
 *  feature. A record's id begins with it too. A store filters on a field and not on part of an id, so a reader selects the
 *  records of one feature of an actuality, counts them and reads their first and last times through this field. */
export const ACTUALITY_FIELD = "actuality";

/** The field that names the start-up step that ended a record as interrupted, in each instrumentation type that states an end. */
export const ENDED_BY_FIELD = "endedBy";

/** The field that holds the time a record was written. Each later write of the record sets it
 *  again. A record is written after the moment it describes. A reader that follows actuality requests the records
 *  written since its last read, and that selection is exact. A selection by the moment a record describes misses a
 *  record written late. */
export const RECORDED_AT_TIME_FIELD = "recordedAtTime";

/** Separates the actuality's key from the feature's number in the id `actualityFeatureOf` returns. A store reads an actuality's records
 *  by the part of that id before it. */
export const FEATURE_SEPARATOR = "-";

/**
 * Returns the id of one feature of an actuality, its actuality feature: the actuality's key, from the start of its process,
 * and the feature's number, 0 for the actuality's own records. Two actualities that run one feature produce the same step
 * paths, so a path alone doesn't identify a step, and the actuality feature does. A reader that returns to a feature of an
 * actuality reads by this id.
 */
export function actualityFeatureOf(tag: { key: string; featureNum: number }): string {
	return `${tag.key}${FEATURE_SEPARATOR}${tag.featureNum}`;
}

/** The refusal of an id that doesn't name an actuality feature, which says to pass an id actualityFeatureOf returned. */
export const notActualityFeatureIdRefusal = (id: string): string => `"${id}" isn't the id of an actuality feature. Pass an id that actualityFeatureOf returned.`;

/**
 * Returns the key of the actuality that contains an actuality feature: the part of its id before the feature's number.
 * Every feature of one actuality takes that key, so a reader selects, lists and deletes an actuality's records by it.
 * Throws for an id that actualityFeatureOf didn't return.
 */
export function actualityOf(actualityFeature: string): string {
	if (!RecordNameSchema.shape.actuality.safeParse(actualityFeature).success) throw new Error(notActualityFeatureIdRefusal(actualityFeature));
	return actualityFeature.slice(0, actualityFeature.indexOf(FEATURE_SEPARATOR));
}

/**
 * The name of a record of an actuality. It holds the actuality feature, the step path within that feature, and the ordinal
 * of an item a step logged or produced. Every record name has this one form, so a reader parses one shape and doesn't
 * match several.
 */
export const RecordNameSchema = z
	.object({
		/** The actuality feature that actualityFeatureOf returns: when the process began, in milliseconds, and which of its features ran. */
		actuality: z
			.string()
			.regex(/^\d+--?\d+$/)
			.refine((id) => !Number.isNaN(new Date(Number.parseInt(id, 10)).getTime()), "states no instant that a process began at"),
		/** The step path within that feature. It is empty for a record that actuality logged outside every step. */
		path: z.array(z.number().int()),
		/** The ordinal of an item one step logged or produced. The step's own record doesn't carry one. */
		ordinal: z.number().int().nonnegative().optional(),
	})
	.strict();
export type TRecordName = z.infer<typeof RecordNameSchema>;

/** Formats a record name as the id the record carries. */
export function formatRecordName(name: TRecordName): string {
	const under = [name.actuality, ...name.path].join(".");
	return name.ordinal === undefined ? under : `${under}@${name.ordinal}`;
}

/** The id of the record of the step at a path of the feature a tag names. */
export const stepRecordOf = (tag: { key: string; featureNum: number }, path: number[]): string => formatRecordName({ [ACTUALITY_FIELD]: actualityFeatureOf(tag), path });

/** The path of the record of a feature's scenario by its ordinal. The ordinal 0 is the feature's own record, at the path its
 *  steps outside every scenario name. */
export const levelPath = (hostId: number, featureNum: number, scenario: number): number[] => [hostId, featureNum, scenario];

/** The id of the record of the feature a tag names. */
export const featureRecordOf = (tag: { key: string; featureNum: number; hostId: number }): string => stepRecordOf(tag, levelPath(tag.hostId, tag.featureNum, 0));

/** Parses a record's id into its name. Returns undefined where the id doesn't name a record of an actuality. */
export function parseRecordName(id: string): TRecordName | undefined {
	const parts = id.split("@");
	const [actualityFeature, ...path] = itemAt(parts, 0).split(".");
	const ordinal = parts[1];
	const parsed = RecordNameSchema.safeParse({
		actuality: actualityFeature,
		path: path.map((p) => Number.parseInt(p, 10)),
		...(ordinal === undefined ? {} : { ordinal: Number.parseInt(ordinal, 10) }),
	});
	return parsed.success ? parsed.data : undefined;
}

/**
 * Total order on seqPath tuples by lexicographic segment compare. Shorter
 * prefixes precede their extensions. This matches the depth-first order in
 * which dispatch assigns seqPaths. Returns -1 / 0 / 1.
 */
export function compareSeqPath(a: number[], b: number[]): number {
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++) {
		const x = itemAt(a, i);
		const y = itemAt(b, i);
		if (x !== y) return x < y ? -1 : 1;
	}
	if (a.length !== b.length) return a.length < b.length ? -1 : 1;
	return 0;
}

/** SeqPath individual field names. The schema, the topology and the emitters read them from here. */
export const SEQ_PATH_FIELD = {
	id: "id",
	stepText: "stepText",
	/** The digest of the step's text, by which a store indexes the text, since a line can be longer than an index entry holds. */
	lineDigest: "lineDigest",
	/** The stepper and the action the step called, as `Stepper.action`. The step's text holds the request; this field holds the action that executed. */
	called: "called",
	actionStatus: "actionStatus",
	/** The reason a step failed. It is written only on a failed step, since the failure is a fact about that step. */
	error: "error",
	/** A claim's result: its reasoning task, the entailment K ⊨ axiom it checks, its verdict and its proof or witness. It is
	 *  written only on a claim's step, whether the claim holds or not. */
	entailment: "entailment",
	/** Each write a store refused during the step because the step's contract doesn't list it, as `Type.field`. It is written
	 *  only on a step whose write a store refused. */
	refusedWrites: "refusedWrites",
	/** The facts each check of the step's contract read, as N3: each check's IRI related to the formula of its facts. It is
	 *  written on a step whose contract held or refused the call, and a why view requests EYE's proof of each check from it. */
	contract: "contract",
	/** How many parts under this step its verdict is judged by, each of which its edge `premises` links. A reader who reads fewer of them reads part of its proof. */
	premiseCount: "premiseCount",
	/** The value of each variable that the statement right above a step binds for it, such as a quantifier's member and a waypoint's argument, by the variable's name, as JSON. The
	 *  step's text states the variable, and the records above the step state the values bound further up. */
	bindings: "bindings",
	/** The name of the view this step showed, as the site declares it. The site's declaration holds how the view
	 *  looks, so the record holds the view's name and not a copy of the declaration. */
	showed: "showed",
	/** The action the call presented that allows this step. It is written only on the step a caller named, so a step dispatched
	 *  beneath another doesn't state one. */
	capabilityAction: "capabilityAction",
	/** The action the caller held that allowed this step. The record holds the action and never the token. A bearer token is
	 *  the grant itself, so a record of the token would copy the secret. */
	allowedAction: "allowedAction",
	generatedAtTime: "generatedAtTime",
	endedAtTime: "endedAtTime",
	/** The feature's path below its config's base, on the record of a feature or a scenario. */
	path: "path",
	/** The source of the file that states the line or the feature, as a record states a source. */
	sourcePath: "sourcePath",
	/** How the logic engine ended the step's goal: proved, refuted, unknown or a contradiction. A nested call that is
	 *  refuted doesn't fail its line, so a reader that looks for failures reads the verdict of each line. */
	verdict: "verdict",
	/** The time until which the step's verdict holds: the earliest end of a period the step compared with the time of verification, which hadn't passed then. Once it passes,
	 *  the same statement can have another verdict, with no write of a record it read. */
	validUntil: "validUntil",
	/** Whether the step executed in this process (`local`) or on another host (`remote`). The step's record holds this
	 *  fact about the step, and a separate trace doesn't. */
	ranVia: "ranVia",
	/** The origin of the other instance that executed the step, where one did. */
	ranOn: "ranOn",
	/** The log level of the step. An ordinary step reports at `info`. A substep reports at `trace`, and a call made into a
	 *  running instance is a substep. The record holds the level because a filter by level reads records. A page's own
	 *  calls are steps that actuality records like any other step. */
	level: "level",
	/** The actuality feature that contains this step. */
	actuality: ACTUALITY_FIELD,
	/** When this record was written. It is written again at the step's end. */
	recordedAtTime: RECORDED_AT_TIME_FIELD,
	/** The level of actuality the record is of: the actuality, a feature, a scenario or a step. */
	actualityLevel: "actualityLevel",
	/** The arguments a call carried by a transport sent, as JSON. A feature line states its arguments in its text. */
	params: "params",
	/** The head of the text a call carried by a transport read back, where the step produced products. */
	result: "result",
	/** The request to another host that the activity sent, as JSON (`SentRequestSchema`). It is written only on the record of such a request, which
	 *  calls no step. */
	request: "request",
	/** The agent the call is attributed to, where its caller states one: the model whose turn made the call. */
	attributedTo: "attributedTo",
	/** A level's digests as JSON text (digest.ts): the actuality's of each dependency root, and a scenario's of its declared lines. */
	digest: "digest",
	/** The record of the start-up step that ended this record as interrupted, where its process ended before it did. */
	endedBy: ENDED_BY_FIELD,
	/** The store keys a feature wrote, each with the digest of what it wrote under it, as its trace states them, in JSON text. A feature that ran without a trace states none. */
	generatedKeys: "generatedKeys",
	/** The types of the records a feature read and of those it wrote, as its trace states them, in JSON text. A feature that ran without a trace states none. */
	reachedTypes: "reachedTypes",
	/** The line a feature stopped at, where it ended untested. */
	untestedLine: "untestedLine",
	/** Why a feature stopped at its line, where it ended untested: a service it reads didn't respond. */
	untestedWhy: "untestedWhy",
	/** The class of the machine an actuality ran on, which keys the evidence its features' traces are. */
	machine: "machine",
	/** The digest of the conditions an actuality ran under, which keys the evidence its features' traces are. */
	conditions: "conditions",
	/** The number of steps that ended within a feature. */
	steps: "steps",
	/** The digest of each directory outside the repository that an actuality's steppers keep, as it left them, as JSON text, which its
	 *  launcher states once its process ends. */
	external: "external",
} as const;

/** The levels of a SeqPath record. A step's record is written at its caller's read ceiling, which can be any level, and actuality's
 *  own step at confidential. */
export const SEQ_PATH_LEVELS: TTypeLevels = { type: SEQ_PATH_LABEL, levels: ACCESS_BROADEST_FIRST };

/** SeqPath edge names. */
export const SEQ_PATH_EDGE = {
	isPartOf: "isPartOf",
	precededBy: "precededBy",
	/** The principal that performs the step, who wrote each record the step wrote. It is an actor edge, so a sequence view draws
	 *  the step on that principal's lifeline and not as a step that references the principal. */
	performedBy: "performedBy",
	/** The Note that holds the ask under which an actuality started, where one did. Its rel is `as:inReplyTo`. */
	askedIn: "askedIn",
	/** The record of the delegation under which the call was made, where its caller states one. The edge reaches the
	 *  deployment's record of the capability, so a reader walks from a capability to each step it authorized in one hop. */
	delegation: "delegation",
	/** Each version of a source a feature read (`prov:used`), its own file's among them, where its process read their digests. */
	used: "used",
	/** The parts under this step that its verdict is judged by. It is written on a step whose verdict the logic engine judges by its parts. A part an until proved before its last time,
	 *  and a line of a wayfare, isn't one of them. */
	premises: "premises",
	/** The config an actuality ran, as the test subject its features' assertions name. */
	config: "config",
} as const;

/** Where a step ran: in this process, or on another host. */
const RAN_VIA = ["local", "remote"] as const;

/** A text field a record may not hold. */
const OPTIONAL_TEXT = z.string().optional();
const OPTIONAL_ACTION = ActionSchema.optional();

// Non-strict: a step's writer states edges the schema doesn't hold, such as the sources it used, in the write of its fields, and a strict schema would
// refuse those keys. NoteSchema and BodySchema are non-strict for the same reason.
export const SeqPathSchema = PersistedVertexSchema.extend({
	[SEQ_PATH_FIELD.id]: z.string(),
	[SEQ_PATH_FIELD.stepText]: z.string(),
	[SEQ_PATH_FIELD.lineDigest]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.called]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.actionStatus]: z.enum(RECORDED_STATUS),
	[SEQ_PATH_FIELD.error]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.entailment]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.refusedWrites]: z.array(z.string()).optional(),
	[SEQ_PATH_FIELD.contract]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.premiseCount]: z.number().int().optional(),
	[SEQ_PATH_FIELD.bindings]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.showed]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.capabilityAction]: OPTIONAL_ACTION,
	[SEQ_PATH_FIELD.allowedAction]: OPTIONAL_ACTION,
	[SEQ_PATH_FIELD.generatedAtTime]: z.string(),
	[SEQ_PATH_FIELD.endedAtTime]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.path]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.sourcePath]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.verdict]: z.enum(VERDICT).optional(),
	[SEQ_PATH_FIELD.validUntil]: z.iso.datetime().optional(),
	[SEQ_PATH_FIELD.ranVia]: z.enum(RAN_VIA).optional(),
	[SEQ_PATH_FIELD.ranOn]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.level]: z.enum(HAIBUN_LOG_LEVELS),
	[SEQ_PATH_FIELD.actuality]: z.string(),
	[SEQ_PATH_FIELD.recordedAtTime]: z.string(),
	[SEQ_PATH_FIELD.actualityLevel]: z.enum(ACTUALITY_LEVELS),
	[SEQ_PATH_FIELD.params]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.result]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.request]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.attributedTo]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.digest]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.endedBy]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.generatedKeys]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.reachedTypes]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.untestedLine]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.untestedWhy]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.machine]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.conditions]: OPTIONAL_TEXT,
	[SEQ_PATH_FIELD.steps]: z.number().int().optional(),
	[SEQ_PATH_FIELD.external]: OPTIONAL_TEXT,
	// The ask is an edge field, so every store writes it as an edge as well, and a read of the records that reply to an ask
	// selects them.
	[SEQ_PATH_EDGE.askedIn]: OPTIONAL_TEXT,
	// The parent, the step before and the performer are edge fields too, so each store writes them as edges.
	[SEQ_PATH_EDGE.isPartOf]: OPTIONAL_TEXT,
	[SEQ_PATH_EDGE.performedBy]: z.string(),
	[SEQ_PATH_EDGE.precededBy]: OPTIONAL_TEXT,
});
export type TSeqPath = z.infer<typeof SeqPathSchema>;

/** Whether a step's contract held its call or refused it, which a step's record states where its contract was checked. */
export const CONTRACT_STATE = { holds: "holds", refused: "refused" } as const;

/** A step as a line reads it: its words, the action that ran it, how it ended and why where it failed, when it began and
 *   ended and how long it took, how it reached what ran it, the action the call presented, the held action that allowed it
 *   and who held it, and whether its contract held. */
export const StepLineSchema = z.object({
	text: z.string(),
	called: OPTIONAL_TEXT,
	status: z.enum(RECORDED_STATUS),
	error: OPTIONAL_TEXT,
	began: z.string(),
	ended: OPTIONAL_TEXT,
	tookMs: z.number().optional(),
	dispatch: z.object({ via: z.enum(RAN_VIA), on: OPTIONAL_TEXT }).optional(),
	action: z.object({ presented: OPTIONAL_ACTION, allowed: OPTIONAL_ACTION, holder: z.string() }).optional(),
	contract: z.enum(CONTRACT_STATE).optional(),
});
export type TStepLine = z.infer<typeof StepLineSchema>;

/** Returns a step record's line. Throws for a record that isn't a step's. */
export function stepLine(record: Record<string, unknown>): TStepLine {
	const step = SeqPathSchema.parse(record);
	const began = step[SEQ_PATH_FIELD.generatedAtTime];
	const ended = step[SEQ_PATH_FIELD.endedAtTime];
	const via = step[SEQ_PATH_FIELD.ranVia];
	const on = step[SEQ_PATH_FIELD.ranOn];
	const capabilityAction = step[SEQ_PATH_FIELD.capabilityAction];
	const allowedAction = step[SEQ_PATH_FIELD.allowedAction];
	const performedBy = step[SEQ_PATH_EDGE.performedBy];
	const called = step[SEQ_PATH_FIELD.called];
	const error = step[SEQ_PATH_FIELD.error];
	return {
		text: step[SEQ_PATH_FIELD.stepText],
		status: step[SEQ_PATH_FIELD.actionStatus],
		began,
		...(called === undefined ? {} : { called }),
		...(error === undefined ? {} : { error }),
		...(step[SEQ_PATH_FIELD.contract] === undefined ? {} : { contract: error === undefined ? CONTRACT_STATE.holds : CONTRACT_STATE.refused }),
		...(ended === undefined ? {} : { ended, tookMs: Date.parse(ended) - Date.parse(began) }),
		...(via === undefined ? {} : { dispatch: on === undefined ? { via } : { via, on } }),
		...(capabilityAction === undefined && allowedAction === undefined
			? {}
			: {
					action: {
						...(capabilityAction === undefined ? {} : { presented: capabilityAction }),
						...(allowedAction === undefined ? {} : { allowed: allowedAction }),
						holder: performedBy,
					},
				}),
	};
}

export const seqPathDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [SEQ_PATH_DOMAIN],
	schema: SeqPathSchema,
	description: "An actuality, feature, scenario or step.",
	// A step opens as the view of its record (CA4D9), as core declares the Unification view's view.
	ui: { component: "shu-step-detail", inspects: "One step of actuality: its line, its verdict, its proof and the records it wrote" },
	topology: {
		persistedAs: SEQ_PATH_LABEL,
		identity: MADE_HERE,
		// Each call is the writer of its own record of place: it opens the feature, scenario and step at the ceiling of the
		// read it states, and the actuality at the level the instance holds, so the levels here are the levels a call can
		// state for one of these records.
		accessLevel: SEQ_PATH_LEVELS.levels,
		// An actuality, a feature, a scenario and a step each are a PROV activity: the records a step writes were generated by it.
		subClassOf: PROV_ACTIVITY,
		id: SEQ_PATH_FIELD.id,
		// A record is titled by its heading or its step's text, so a graph of an actuality reads as its features, scenarios and steps.
		displayLabel: SEQ_PATH_FIELD.stepText,
		instrumentation: true,
		// A record states who performed the activity, so actuality alone writes one.
		observesActuality: true,
		// Actuality writes every step's record, so the steps' graph is complete.
		complete: true,
		countedBy: [SEQ_PATH_FIELD.actionStatus, SEQ_PATH_FIELD.level, ACTUALITY_FIELD],
		properties: {
			[SEQ_PATH_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			[SEQ_PATH_FIELD.stepText]: LinkRelations.CONTENT.rel,
			[SEQ_PATH_FIELD.lineDigest]: LinkRelations.TEXT_DIGEST.rel,
			[SEQ_PATH_FIELD.called]: LinkRelations.CALLED.rel,
			[SEQ_PATH_FIELD.actionStatus]: LinkRelations.ACTION_STATUS.rel,
			[SEQ_PATH_FIELD.error]: LinkRelations.CONTENT.rel,
			[SEQ_PATH_FIELD.entailment]: LinkRelations.CONTENT.rel,
			[SEQ_PATH_FIELD.refusedWrites]: LinkRelations.TAG.rel,
			[SEQ_PATH_FIELD.contract]: LinkRelations.CONTENT.rel,
			[SEQ_PATH_FIELD.premiseCount]: { rel: LinkRelations.TAG.rel, iri: TRACE_TERMS.premiseCount },
			[SEQ_PATH_FIELD.bindings]: { rel: LinkRelations.CONTENT.rel, iri: TRACE_TERMS.bindings },
			// Grouped-as, so the type offers a filter such as "the steps that showed the graph".
			[SEQ_PATH_FIELD.showed]: LinkRelations.CONTEXT.rel,
			[SEQ_PATH_FIELD.capabilityAction]: LinkRelations.CAPABILITY_ACTION.rel,
			[SEQ_PATH_FIELD.allowedAction]: LinkRelations.ALLOWED_ACTION.rel,
			[SEQ_PATH_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[SEQ_PATH_FIELD.endedAtTime]: LinkRelations.ENDED_AT_TIME.rel,
			[SEQ_PATH_FIELD.path]: { rel: LinkRelations.TAG.rel, iri: TRACE_TERMS.featurePath },
			[SEQ_PATH_FIELD.sourcePath]: LinkRelations.SOURCE_PATH.rel,
			[SEQ_PATH_FIELD.verdict]: LinkRelations.OUTCOME.rel,
			[SEQ_PATH_FIELD.validUntil]: LinkRelations.VALID_UNTIL.rel,
			// Grouped-as, so the type offers "the steps another host ran" as a filter, and a reader doesn't write a condition.
			[SEQ_PATH_FIELD.ranVia]: LinkRelations.CONTEXT.rel,
			[SEQ_PATH_FIELD.ranOn]: LinkRelations.RAN_ON.rel,
			[SEQ_PATH_FIELD.level]: LinkRelations.CONTEXT.rel,
			[SEQ_PATH_FIELD.actuality]: LinkRelations.CONTEXT.rel,
			[SEQ_PATH_FIELD.recordedAtTime]: LinkRelations.RECORDED_AT_TIME.rel,
			// Grouped-as, so the type offers each level as a filter, such as the actualities or the scenarios.
			[SEQ_PATH_FIELD.actualityLevel]: LinkRelations.CONTEXT.rel,
			[SEQ_PATH_FIELD.params]: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.json },
			// The result is a text of its own, so it is a Body of its own kind beside the parameters.
			[SEQ_PATH_FIELD.result]: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.plain, kind: SEQ_PATH_FIELD.result },
			[SEQ_PATH_FIELD.request]: { rel: LinkRelations.CONTENT.rel, iri: TRACE_TERMS.request },
			// C-DECISION: the agent is the id a deployment gives its model, whose type haibun doesn't know, so the field states an id that no edge links.
			[SEQ_PATH_FIELD.attributedTo]: { rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.unlinkedId, maker: MAKER.source },
			// Grouped-as, so the type offers the records of one state as a filter, such as the scenarios that declare the same lines.
			[SEQ_PATH_FIELD.digest]: LinkRelations.CONTEXT.rel,
			[SEQ_PATH_FIELD.generatedKeys]: { rel: LinkRelations.TAG.rel, iri: TRACE_TERMS.generatedKeys },
			[SEQ_PATH_FIELD.reachedTypes]: { rel: LinkRelations.TAG.rel, iri: TRACE_TERMS.reachedTypes },
			[SEQ_PATH_FIELD.untestedLine]: { rel: LinkRelations.CONTENT.rel, iri: TRACE_TERMS.untestedLine },
			[SEQ_PATH_FIELD.untestedWhy]: { rel: LinkRelations.CONTENT.rel, iri: TRACE_TERMS.untestedWhy },
			// Grouped-as, so the type offers the actualities of one machine's class and of one set of conditions as filters.
			[SEQ_PATH_FIELD.machine]: { rel: LinkRelations.CONTEXT.rel, iri: TRACE_TERMS.machine },
			[SEQ_PATH_FIELD.conditions]: { rel: LinkRelations.CONTEXT.rel, iri: TRACE_TERMS.conditions },
			[SEQ_PATH_FIELD.steps]: { rel: LinkRelations.TAG.rel, iri: TRACE_TERMS.stepCount },
			[SEQ_PATH_FIELD.external]: { rel: LinkRelations.CONTEXT.rel, iri: TRACE_TERMS.external },
		},
		edges: {
			// A held edge to a record the store doesn't hold is kept as a reference: an unrestricted RPC step's record points to a confidential actuality,
			// `precededBy` points to a read step that wrote no record, and a caller's key can call before a record names it.
			// A step's position, its performer, its ask and its delegation are each one record, so each edge is functional; a step uses many sources.
			[SEQ_PATH_EDGE.isPartOf]: { rel: LinkRelations.PART_OF.rel, range: SEQ_PATH_LABEL, reference: true, functional: true },
			[SEQ_PATH_EDGE.precededBy]: { rel: LinkRelations.PRECEDED_BY.rel, range: SEQ_PATH_LABEL, reference: true, functional: true },
			[SEQ_PATH_EDGE.performedBy]: { rel: LinkRelations.PERFORMED_BY.rel, range: PRINCIPAL_LABEL, reference: true, functional: true, maker: MAKER.signer },
			[SEQ_PATH_EDGE.askedIn]: { rel: LinkRelations.IN_REPLY_TO.rel, range: NOTE_LABEL, functional: true },
			// The deployment declares the type of its capability records, so the edge reaches a record of any type, which the store
			// may not hold where the delegation is the root of its chain.
			[SEQ_PATH_EDGE.delegation]: { rel: LinkRelations.CAPABILITY.rel, range: RESOURCE_LABEL, reference: true, functional: true },
			[SEQ_PATH_EDGE.used]: { rel: LinkRelations.USED.rel, range: SOURCE_VERSION_LABEL },
			[SEQ_PATH_EDGE.premises]: { rel: LinkRelations.USED.rel, iri: TRACE_TERMS.premises, range: SEQ_PATH_LABEL, reference: true },
			[SEQ_PATH_FIELD.endedBy]: { rel: LinkRelations.WAS_ENDED_BY.rel, range: SEQ_PATH_LABEL, reference: true, functional: true },
			[SEQ_PATH_EDGE.config]: { rel: LinkRelations.TARGET.rel, iri: EARL_SUBJECT, range: EARL_LABEL.testSubject, reference: true, functional: true },
		},
		// A step threads under the scenario it is part of, and a scenario under its feature, so the index shows an actuality's outline.
		index: { threadEdges: [SEQ_PATH_EDGE.isPartOf] },
		// endedAtTime orders steps by their end. A reader that follows actuality compares recordedAtTime with the time of
		// its last read. actuality selects the steps of one feature of an actuality, called selects the steps that called one
		// step, and lineDigest selects the steps of one line, so a quantifier over steps reads them by an index. validUntil orders the
		// steps beneath one by the end of the period each compared. A line's text isn't a column, since a line can be longer than an index entry holds,
		// and its digest is.
		sortColumns: {
			[SEQ_PATH_FIELD.endedAtTime]: "TIMESTAMPTZ",
			[SEQ_PATH_FIELD.recordedAtTime]: "TIMESTAMPTZ",
			[SEQ_PATH_FIELD.validUntil]: "TIMESTAMPTZ",
			[SEQ_PATH_FIELD.actuality]: "TEXT",
			[SEQ_PATH_FIELD.called]: "TEXT",
			[SEQ_PATH_FIELD.lineDigest]: "TEXT",
			[SEQ_PATH_FIELD.conditions]: "TEXT",
		},
		digests: { [SEQ_PATH_FIELD.stepText]: SEQ_PATH_FIELD.lineDigest },
	},
});
