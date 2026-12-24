/**
 * A step's record: the SeqPath individual a step writes once at its start and once at its end. Its start states every
 * field a reader requires, and its end is its start with how it ended, so each is one write.
 */
import {
	HYPERMEDIA,
	isNestedEvent,
	RECORDED_STATUS,
	STATUS,
	stepLevel,
	type TActualityLevel,
	type TRecordedStatus,
	type TStepEndEvent,
	type TVerdict,
	EVENT_TYPE,
	LIFECYCLE_STAGE,
} from "../../domains/protocol.js";
import type { TFeatureStep } from "../../steps/domains/stepper.js";
import { LinkRelations, type AccessLevel } from "../../domains/resources.js";
import { itemAt } from "../../domains/item-at.js";
import type { TWorld } from "../domains/world.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD, calledOf, actualityFeatureOf, formatRecordName, levelPath, parseSeqPath, type TRecordName } from "../domains/seq-path.js";
import type { TActuality, TActualityMove } from "../machines/actuality.js";
import type { TStepFailure } from "../domains/step-failure.js";
import { actsAsItself, isNested, type TCallContext } from "../../domains/capability-context.js";
import { actionsOf, capabilityAllows } from "../../domains/actions.js";
import { referenceTo, type TLeveledFields } from "../../records/domains/unit.js";
import { tracedFields, type TTracedFeature } from "./trace-records.js";

/** The authorization a step's own record states: the call's capabilityAction where the caller named the step, the held action
 *  that allowed the step, the principal that proved its identity, and the record of the delegation the call was made under. */
export type TStepAuthorization = { capabilityAction?: string; allowedAction?: string; controller?: string; delegation?: TCallContext["delegation"] };

/**
 * Returns the authorization the record of a step that requires `required` states within `call`. A step actuality runs as itself
 * holds every action, so its record doesn't state the presented and allowed actions. The step a caller named states the action
 * the call presented that allows it. Every step of a caller's call states the held action that allowed it, so a record of a step
 * dispatched beneath another, which doesn't state a capabilityAction, reads as allowed within the call. A refused step's record
 * doesn't state either, and its error names the lacked action and the actions held. The principal and the delegation are stated where the
 * call states them.
 */
export function authorizationOf(call: TCallContext | undefined, required: string): TStepAuthorization {
	const allowing = (actions: string | string[] | undefined) => (actsAsItself(call) ? undefined : actionsOf(actions).find((action) => capabilityAllows(action, required)));
	const capabilityAction = isNested(call) ? undefined : allowing(call?.capabilityAction);
	const allowed = allowing(call?.held);
	return {
		...(capabilityAction === undefined ? {} : { capabilityAction }),
		...(allowed === undefined ? {} : { allowedAction: allowed }),
		...(call?.principal === undefined ? {} : { controller: call.principal }),
		...(call?.delegation === undefined ? {} : { delegation: call.delegation }),
	};
}

/** The call a step's record states: the read level of the call, the ask that holds the call, and the agent that made the
 *  call, where its caller names them. */
export type TStepCall = { accessLevel: AccessLevel; askedIn?: string; attributedTo?: string };

/** Returns the text of a step's products: their `text` where they hold one, else their JSON. */
export const resultText = (products: Record<string, unknown>): string => (typeof products.text === "string" ? products.text : JSON.stringify(products));

/** Returns the arguments a call carried by a transport sent, as JSON. A feature line states its arguments in its text, so its
 *  record doesn't repeat them. */
function paramsOf(featureStep: TFeatureStep): string | undefined {
	const values = featureStep.action.stepValuesMap;
	if (featureStep.programmatic !== true || values === undefined) return undefined;
	return JSON.stringify(Object.fromEntries(Object.entries(values).flatMap(([name, { value }]) => (value === undefined ? [] : [[name, value]]))));
}

/** How a step reached what ran it: in this process, or on another instance at its origin. */
export type TStepRan = { ranVia: string; ranOn?: string };

/** A step's record as its start writes it, and as its end writes it again with how it ended, at the level it states. */
export type TStepRecord = Record<string, unknown> & TLeveledFields;

/** A step's record at its start, written at `at` (an ISO time), which is also its `generatedAtTime`. It states every field the
 *  SeqPath schema requires, so a reader that reads the record during the step reads a whole record. `sourcePath` names the file that states
 *  the step's line, where a package holds it. */
export function startRecord(
	actualityFeature: string,
	featureStep: TFeatureStep,
	authorization: TStepAuthorization,
	ran: TStepRan,
	call: TStepCall,
	sourcePath: string | undefined,
	at: string,
): TStepRecord {
	const params = paramsOf(featureStep);
	const record: TStepRecord = {
		[SEQ_PATH_FIELD.id]: formatRecordName({ actuality: actualityFeature, path: featureStep.seqPath }),
		// The actuality feature that contains this step, as a field as well as the leading part of its id. A store filters on a
		// field, so the steps of one feature of an actuality can be read, counted and spanned together.
		[SEQ_PATH_FIELD.actuality]: actualityFeature,
		[SEQ_PATH_FIELD.generatedAtTime]: at,
		[SEQ_PATH_FIELD.recordedAtTime]: at,
		[SEQ_PATH_FIELD.stepText]: featureStep.in,
		// The stepper and action that ran, beside the line's text. Without this field a step's record states only the
		// words of the line.
		[SEQ_PATH_FIELD.called]: calledOf(featureStep.action.stepperName, featureStep.action.actionName),
		[SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.running,
		[SEQ_PATH_FIELD.ranVia]: ran.ranVia,
		// A call made into a running instance is a step actuality records. Its record has the same level as its events. That
		// level is below the level of actuality's own steps, so a reader of actuality isn't shown the calls of other readers.
		[SEQ_PATH_FIELD.level]: stepLevel(featureStep.isSubStep),
		[SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.step,
		[LinkRelations.ACCESS_LEVEL.rel]: call.accessLevel,
		...(params === undefined ? {} : { [SEQ_PATH_FIELD.params]: params }),
		...(call.askedIn === undefined ? {} : { [SEQ_PATH_EDGE.askedIn]: call.askedIn }),
		...(call.attributedTo === undefined ? {} : { [SEQ_PATH_FIELD.attributedTo]: call.attributedTo }),
		...(authorization.delegation === undefined ? {} : { [SEQ_PATH_EDGE.delegation]: referenceTo(authorization.delegation.label, authorization.delegation.id) }),
		...(ran.ranOn === undefined ? {} : { [SEQ_PATH_FIELD.ranOn]: ran.ranOn }),
		...(authorization.capabilityAction === undefined ? {} : { [SEQ_PATH_FIELD.capabilityAction]: authorization.capabilityAction }),
		...(authorization.allowedAction === undefined ? {} : { [SEQ_PATH_FIELD.allowedAction]: authorization.allowedAction }),
		...(authorization.controller === undefined ? {} : { [LinkRelations.PERFORMED_BY.rel]: authorization.controller }),
		...(sourcePath === undefined ? {} : { [SEQ_PATH_FIELD.sourcePath]: sourcePath }),
	};
	if (featureStep.seqPath.length > 1) {
		record[LinkRelations.PART_OF.rel] = formatRecordName({ actuality: actualityFeature, path: featureStep.seqPath.slice(0, -1) });
		const lastIndex = itemAt(featureStep.seqPath, featureStep.seqPath.length - 1);
		if (lastIndex > 0) record[LinkRelations.PRECEDED_BY.rel] = formatRecordName({ actuality: actualityFeature, path: [...featureStep.seqPath.slice(0, -1), lastIndex - 1] });
	}
	return record;
}

/** How a step ended, as its record states it: its status, its goal's verdict, why where it failed, a claim's result, each write a
 *  store refused during it, the checks of its contract, the view it showed where it showed one, and the whole text a call carried by a transport read back
 *  where the step produced products, which the record's result Body holds. */
export type TStepEnded = {
	status: TRecordedStatus;
	verdict?: TVerdict;
	error?: string;
	entailment?: string;
	refusedWrites?: readonly string[];
	contract?: string;
	showed?: string;
	result?: string;
};

/** A step's record at its end, written at `at` (an ISO time): its start with how it ended. The record's time of writing is
 *  its end, so a read of the records written since a given time returns the step's end. */
export const endRecord = (start: TStepRecord, ended: TStepEnded, at: string): TStepRecord => ({
	...start,
	[SEQ_PATH_FIELD.actionStatus]: ended.status,
	[SEQ_PATH_FIELD.endedAtTime]: at,
	[SEQ_PATH_FIELD.recordedAtTime]: at,
	...(ended.verdict === undefined ? {} : { [SEQ_PATH_FIELD.verdict]: ended.verdict }),
	...(ended.error ? { [SEQ_PATH_FIELD.error]: ended.error } : {}),
	...(ended.entailment === undefined ? {} : { [SEQ_PATH_FIELD.entailment]: ended.entailment }),
	...(ended.refusedWrites === undefined || ended.refusedWrites.length === 0 ? {} : { [SEQ_PATH_FIELD.refusedWrites]: [...ended.refusedWrites] }),
	...(ended.contract === undefined ? {} : { [SEQ_PATH_FIELD.contract]: ended.contract }),
	...(ended.showed ? { [SEQ_PATH_FIELD.showed]: ended.showed } : {}),
	...(ended.result === undefined ? {} : { [SEQ_PATH_FIELD.result]: ended.result }),
});

/** What names actuality's levels: the key of the process that runs it, and the host that leads its step paths. */
export type TLevelNaming = { key: string; hostId: number };

/** A failed step as one line: its id, and its text and its message where its end states them. */
export const failureText = (failure: TStepFailure): string =>
	[`${failure.id}:`, failure.step, failure.message === undefined ? undefined : `(${failure.message})`].filter((part) => part !== undefined).join(" ");

/** The name of a level's record: the actuality's, the `featureNum`th feature's, or a scenario of it by its ordinal. */
const levelName = (naming: TLevelNaming, featureNum: number, scenario: number): TRecordName =>
	featureNum === 0
		? { actuality: actualityFeatureOf({ key: naming.key, featureNum }), path: [] }
		: { actuality: actualityFeatureOf({ key: naming.key, featureNum }), path: levelPath(naming.hostId, featureNum, scenario) };

/** Where a level's record is: its name, its heading, the feature file it states, and the records it is part of and follows. */
type TLevelAt = { name: TRecordName; heading: string; source?: string; partOf?: TRecordName; precededBy?: TRecordName };

function levelAt(move: TActualityMove, after: TActuality, naming: TLevelNaming): TLevelAt {
	const featureNum = after.features.length;
	if (move.type === EVENT_TYPE.actuality) {
		if (move.in === undefined) throw new Error("the event that starts the actuality has no heading. The Executor must send the base of its features as the heading.");
		return { name: levelName(naming, 0, 0), heading: move.in };
	}
	const feature = itemAt(after.features, featureNum - 1);
	if (feature.name === undefined || feature.path === undefined) throw new Error(`the feature ${feature.id} has no name or no path recorded. featureEvent must set both.`);
	if (move.type === EVENT_TYPE.feature)
		return {
			name: levelName(naming, featureNum, 0),
			heading: feature.name,
			source: feature.path,
			partOf: levelName(naming, 0, 0),
			...(featureNum > 1 ? { precededBy: levelName(naming, featureNum - 1, 0) } : {}),
		};
	const scenario = itemAt(feature.scenarios, feature.scenarios.length - 1);
	if (scenario.name === undefined) throw new Error(`the scenario ${scenario.id} has no name recorded. scenarioEvent must set it.`);
	const ordinal = feature.scenarios.length;
	const precededBy = ordinal > 1 ? { precededBy: levelName(naming, featureNum, ordinal - 1) } : {};
	return { name: levelName(naming, featureNum, ordinal), heading: scenario.name, source: feature.path, partOf: levelName(naming, featureNum, 0), ...precededBy };
}

/** The recorded status of a move that ends `what`. Throws for a status that isn't an end. */
function endedStatus(what: string, status: string | undefined): TRecordedStatus {
	const recorded = Object.entries(RECORDED_STATUS).find(([word]) => word === status && word !== STATUS.running)?.[1];
	if (recorded === undefined) throw new Error(`the ${what} ended with the status ${status}, which isn't a status a level can end with`);
	return recorded;
}

/** The name of the record of the line at `seqPath`, and of the record of the level that holds it. Throws where the seqPath doesn't name a line of a level. */
function lineNames(naming: TLevelNaming, seqPath: string): { name: TRecordName; partOf: TRecordName } {
	const path = parseSeqPath(seqPath);
	const [, featureNum, scenario] = path ?? [];
	if (path === null || featureNum === undefined || scenario === undefined) throw new Error(`the line ${seqPath} has no feature number or no scenario number in its seqPath`);
	return { name: { actuality: actualityFeatureOf({ key: naming.key, featureNum }), path }, partOf: levelName(naming, featureNum, scenario) };
}

/** The id of the record of the line at `seqPath` in the actuality `naming` names. */
export const lineRecordId = (naming: TLevelNaming, seqPath: string): string => formatRecordName(lineNames(naming, seqPath).name);

/**
 * The record of a line another process ran, from the event that ended it and the time it began, as a reader of that process's events writes
 * it. The process's own dispatch writes the whole record in its own store, and the event states what this one holds.
 */
export function lineRecord(ended: TStepEndEvent, began: number, naming: TLevelNaming, accessLevel: AccessLevel): TStepRecord {
	const { name, partOf } = lineNames(naming, ended.id);
	const { stepperName, actionName } = ended;
	const started: TStepRecord = {
		[SEQ_PATH_FIELD.id]: formatRecordName(name),
		[SEQ_PATH_FIELD.actuality]: name.actuality,
		[SEQ_PATH_FIELD.stepText]: ended.in,
		[SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.running,
		[SEQ_PATH_FIELD.generatedAtTime]: new Date(began).toISOString(),
		[SEQ_PATH_FIELD.level]: stepLevel(isNestedEvent(ended)),
		[SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.step,
		[LinkRelations.ACCESS_LEVEL.rel]: accessLevel,
		[LinkRelations.PART_OF.rel]: formatRecordName(partOf),
		...(stepperName === undefined || actionName === undefined ? {} : { [SEQ_PATH_FIELD.called]: calledOf(stepperName, actionName) }),
	};
	return endRecord(started, { status: endedStatus(`line ${ended.id}`, ended.status), verdict: ended.verdict, error: ended.error }, new Date(ended.timestamp).toISOString());
}

/** Returns a feature's level record as its trace's records name it. Throws for a record that doesn't state its id, its actuality
 *  feature and its file's path, which a feature's start states. */
export function tracedFeatureOf(record: TStepRecord): TTracedFeature {
	const { [SEQ_PATH_FIELD.id]: id, [SEQ_PATH_FIELD.actuality]: actuality, [SEQ_PATH_FIELD.path]: path } = record;
	if (typeof id !== "string" || typeof actuality !== "string" || typeof path !== "string")
		throw new Error(`a feature's level record must state its id, its actuality feature and its file's path, and ${String(id)} doesn't`);
	return { id, actuality, path };
}

/**
 * The record of the level a move of the actuality machine starts or ends, from the state after the move: the
 * actuality's, a feature's or a scenario's. Its start states the level's heading, the record it is part of and the
 * record of the level before it. Its end is its start with how the level ended, and with the first failure of a
 * feature or of the actuality that failed. The move happened at `timestamp`. Returns undefined for a step's move,
 * whose record dispatchStep writes. Throws for an end without its start's record.
 */
export function levelRecord(
	move: TActualityMove,
	after: TActuality,
	naming: TLevelNaming,
	started: TStepRecord | undefined,
	timestamp: number,
	accessLevel: AccessLevel,
): TStepRecord | undefined {
	if (move.type === EVENT_TYPE.step) return undefined;
	const at = new Date(timestamp).toISOString();
	if (move.stage === LIFECYCLE_STAGE.end) {
		if (started === undefined) throw new Error(`the ${move.type} ${move.id} ended, but there is no record of its start. Send a level's start event before its end event.`);
		const status = endedStatus(`${move.type} ${move.id}`, move.status);
		const failed = status === RECORDED_STATUS.failed ? after : undefined;
		const failure = move.type === EVENT_TYPE.actuality ? failed?.failures[0] : move.type === EVENT_TYPE.feature ? failed?.features.at(-1)?.firstFailure : undefined;
		const ended = endRecord(started, { status, ...(failure === undefined ? {} : { error: failureText(failure) }) }, at);
		if (move.type !== EVENT_TYPE.feature) return ended;
		const steps = itemAt(after.features, after.features.length - 1).steps;
		return { ...ended, [SEQ_PATH_FIELD.steps]: steps, ...tracedFields(tracedFeatureOf(started).path, move.trace, move.untested) };
	}
	const { name, heading, source, partOf, precededBy } = levelAt(move, after, naming);
	const level: TActualityLevel = move.type;
	return {
		[SEQ_PATH_FIELD.id]: formatRecordName(name),
		[SEQ_PATH_FIELD.actuality]: name.actuality,
		[SEQ_PATH_FIELD.recordedAtTime]: at,
		[SEQ_PATH_FIELD.stepText]: heading,
		[SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.running,
		[SEQ_PATH_FIELD.generatedAtTime]: at,
		[SEQ_PATH_FIELD.level]: stepLevel(false),
		[SEQ_PATH_FIELD.actualityLevel]: level,
		[LinkRelations.ACCESS_LEVEL.rel]: accessLevel,
		...(source === undefined ? {} : { [SEQ_PATH_FIELD.path]: source }),
		...(move.featureSourcePath === undefined ? {} : { [SEQ_PATH_FIELD.sourcePath]: move.featureSourcePath }),
		...(partOf === undefined ? {} : { [LinkRelations.PART_OF.rel]: formatRecordName(partOf) }),
		...(precededBy === undefined ? {} : { [LinkRelations.PRECEDED_BY.rel]: formatRecordName(precededBy) }),
	};
}

/** Returns the name of the view a step showed, where it showed one. The step's products carry the view's declared name
 *  as `_view`. The view's declaration states its appearance. */
export function viewShown(products: Record<string, unknown> | undefined): string | undefined {
	const view = products?.[HYPERMEDIA.VIEW];
	return typeof view === "string" ? view : undefined;
}

/** Returns a step as its records state it. The step's line and values state the text that `recordedAs` returns in place
 *  of a value, where the value's domain declares `recordedAs`. */
export function asRecorded(featureStep: TFeatureStep, domains: TWorld["domains"]): TFeatureStep {
	const values = featureStep.action.stepValuesMap;
	if (!values) return featureStep;
	const restated = Object.entries(values).flatMap(([name, value]) => {
		const recordedAs = value.domain ? domains[value.domain]?.recordedAs : undefined;
		return recordedAs && value.term ? [{ name, value, term: value.term, stated: recordedAs(value.value ?? value.term) }] : [];
	});
	if (restated.length === 0) return featureStep;
	const statedValues = { ...values };
	let line = featureStep.in;
	for (const { name, value, term, stated } of restated) {
		statedValues[name] = { ...value, term: stated, value: stated };
		line = line.split(term).join(stated);
	}
	return { ...featureStep, in: line, action: { ...featureStep.action, stepValuesMap: statedValues } };
}
