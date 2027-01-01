/**
 * A step's record: the SeqPath individual a step writes once at its start and once at its end. Its start states every
 * field a reader requires, and its end is its start with how it ended, so each is one write.
 */
import * as z from "zod";
import {
	HYPERMEDIA,
	isNestedEvent,
	RECORDED_STATUS,
	STATUS,
	stepLevel,
	verdictOf,
	type TActualityLevel,
	type TSeqPath,
	type TRecordedStatus,
	type TStepEndEvent,
	type TActionResult,
	type TStepResult,
	type TStepValue,
	type TVerdict,
	EVENT_TYPE,
	LIFECYCLE_STAGE,
} from "../../domains/protocol.js";
import type { TFeatureStep, TStepperStep } from "../../steps/domains/stepper.js";
import { contractProducts } from "../../steps/domains/contract.js";
import { recordLevel } from "../../steps/domains/quad-types.js";
import type { TNamedRecord } from "../../domains/readable.js";
import { isPersisted, LinkRelations, SEQ_PATH_LABEL, type AccessLevel } from "../../domains/resources.js";
import { itemAt } from "../../domains/item-at.js";
import { recordedFileData } from "../../domains/media-object.js";
import type { TWorld } from "../domains/world.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD, calledOf, actualityFeatureOf, formatRecordName, levelPath, parseRecordName, parseSeqPath, type TRecordName } from "../domains/seq-path.js";
import type { TActuality, TActualityMove } from "../machines/actuality.js";
import type { TStepFailure } from "../domains/step-failure.js";
import { actsAsItself, isNested, type TCallContext } from "../../domains/capability-context.js";
import { actionsOf, capabilityAllows, returnedBy, withheldAt, type TReturned, type TWithheld } from "../../domains/actions.js";
import { referencedNames, referenceTo, type TLeveledFields } from "../../records/domains/unit.js";
import { tracedFields, type TTracedFeature } from "./trace-records.js";
import { obscuredData, obscuredText } from "../../steps/derivations/obscured.js";
import { lineOfAction } from "../../steps/derivations/predicate-registry.js";
import { joinedLine } from "../../steps/derivations/statement-ast.js";
import { writtenValue } from "../../steps/derivations/named-vars.js";
import { DOMAIN_BACKGROUND_NAMES, normalizeDomainKey, paramDomainKey } from "../../domains/domains.js";

/** The authorization a step's own record states: the call's capabilityAction where the caller named the step, the held action
 *  that allowed the step, and the record of the delegation the call was made under. */
export type TStepAuthorization = { capabilityAction?: string; allowedAction?: string; delegation?: TCallContext["delegation"] };

/**
 * Returns the authorization the record of a step that requires `required` states within `call`. A step actuality runs as itself
 * holds every action, so its record doesn't state the presented and allowed actions. The step a caller named states the action
 * the call presented that allows it. Every step of a caller's call states the held action that allowed it, so a record of a step
 * dispatched beneath another, which doesn't state a capabilityAction, reads as allowed within the call. A refused step's record
 * doesn't state either, and its error names the lacked action and the actions held. The delegation is stated where the
 * call states it.
 */
export function authorizationOf(call: TCallContext | undefined, required: string): TStepAuthorization {
	const allowing = (actions: string | string[] | undefined) => (actsAsItself(call) ? undefined : actionsOf(actions).find((action) => capabilityAllows(action, required)));
	const capabilityAction = isNested(call) ? undefined : allowing(call?.capabilityAction);
	const allowed = allowing(call?.held);
	return {
		...(capabilityAction === undefined ? {} : { capabilityAction }),
		...(allowed === undefined ? {} : { allowedAction: allowed }),
		...(call?.delegation === undefined ? {} : { delegation: call.delegation }),
	};
}

/** What a record of actuality states of the call that writes it: the level the record is written at, and the principal that performs the activity. */
export type TRecordedAs = { accessLevel: AccessLevel; performedBy: string };

/** The call a step's record states: what every record of actuality states of it, the ask that holds the call, and the agent that made the call, where its caller names them. */
export type TStepCall = TRecordedAs & { askedIn?: string; attributedTo?: string };

/** Returns the text of a step's products: their `text` where they hold one, else their JSON, in which a file's data is stated by its media type and size and never by its bytes. */
export const resultText = (products: Record<string, unknown>): string =>
	typeof products.text === "string" ? products.text : JSON.stringify(products, (_field, value: unknown) => (typeof value === "string" ? recordedFileData(value) : value));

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

/** What a record of actuality states at its start, whoever writes it: its name, the level of actuality it records (`type`), its line or its heading, who
 *  may read it, the principal that performs it, who wrote each record that states the activity as its writer, and the time it began at, `at` (an ISO time). A nested step's record has the same level as its events, which is below the level of
 *  actuality's own steps, so a reader of actuality isn't shown the calls of other readers. */
const startedFields = (
	name: TRecordName,
	type: TActualityLevel,
	text: string,
	{ accessLevel, performedBy }: TRecordedAs,
	at: string,
	nested: boolean | undefined,
): TStepRecord => ({
	[SEQ_PATH_FIELD.id]: formatRecordName(name),
	// The actuality feature that contains the step, as a field as well as the leading part of its id. A store filters on a field, so the steps of
	// one feature of an actuality can be read, counted and spanned together.
	[SEQ_PATH_FIELD.actuality]: name.actuality,
	[SEQ_PATH_FIELD.generatedAtTime]: at,
	[SEQ_PATH_FIELD.recordedAtTime]: at,
	[SEQ_PATH_FIELD.stepText]: text,
	[SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.running,
	[SEQ_PATH_FIELD.level]: stepLevel(nested),
	[SEQ_PATH_FIELD.actualityLevel]: type,
	[SEQ_PATH_EDGE.performedBy]: performedBy,
	[LinkRelations.ACCESS_LEVEL.rel]: accessLevel,
});

/** The id of the record that holds the step `name` names: the record of its scenario, or of the step whose statement it is. */
const holderOf = ({ actuality, path }: TRecordName): string => formatRecordName({ actuality, path: path.slice(0, -1) });

/** The values of `names` among those the statements above a step bind. */
const boundValues = ({ runtimeArgs }: TFeatureStep, names: readonly string[]) => Object.fromEntries(Object.entries({ ...runtimeArgs }).filter(([name]) => names.includes(name)));

/** What a record states of the ask that holds its call and of the agent that made the call, where its caller names them. */
const repliedFor = ({ askedIn, attributedTo }: TStepCall): Record<string, unknown> => ({
	...(askedIn === undefined ? {} : { [SEQ_PATH_EDGE.askedIn]: askedIn }),
	...(attributedTo === undefined ? {} : { [SEQ_PATH_FIELD.attributedTo]: attributedTo }),
});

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
	const { bound } = featureStep;
	const name: TRecordName = { actuality: actualityFeature, path: featureStep.seqPath };
	const record: TStepRecord = {
		...startedFields(name, EVENT_TYPE.step, featureStep.in, call, at, featureStep.isSubStep),
		// The stepper and action that ran, beside the line's text. Without this field a step's record states only the
		// words of the line.
		[SEQ_PATH_FIELD.called]: calledOf(featureStep.action.stepperName, featureStep.action.actionName),
		[SEQ_PATH_FIELD.ranVia]: ran.ranVia,
		...(params === undefined ? {} : { [SEQ_PATH_FIELD.params]: params }),
		...(bound === undefined ? {} : { [SEQ_PATH_FIELD.bindings]: JSON.stringify(boundValues(featureStep, bound.names)) }),
		...repliedFor(call),
		...(authorization.delegation === undefined ? {} : { [SEQ_PATH_EDGE.delegation]: referenceTo(authorization.delegation.label, authorization.delegation.id) }),
		...(ran.ranOn === undefined ? {} : { [SEQ_PATH_FIELD.ranOn]: ran.ranOn }),
		...(authorization.capabilityAction === undefined ? {} : { [SEQ_PATH_FIELD.capabilityAction]: authorization.capabilityAction }),
		...(authorization.allowedAction === undefined ? {} : { [SEQ_PATH_FIELD.allowedAction]: authorization.allowedAction }),
		...(sourcePath === undefined ? {} : { [SEQ_PATH_FIELD.sourcePath]: sourcePath }),
	};
	if (featureStep.seqPath.length > 1) {
		record[LinkRelations.PART_OF.rel] = holderOf(name);
		const lastIndex = itemAt(featureStep.seqPath, featureStep.seqPath.length - 1);
		if (lastIndex > 0) record[LinkRelations.PRECEDED_BY.rel] = formatRecordName({ actuality: actualityFeature, path: [...featureStep.seqPath.slice(0, -1), lastIndex - 1] });
	}
	return record;
}

/** The record of work that no line of a feature runs, such as a ticker's ticks, as it starts at `at` (an ISO time): the activity at a synthetic path that wrote each record written in it, as part of
 *  `partOf`, the activity that started it. */
// C-DECISION: such work is one activity from its start to its end, since one principal performs all of it, and a record of each tick or each call would add records for as long as it runs.
export const backgroundRecord = (
	actualityFeature: string,
	{ description, seqPath }: { description: string; seqPath: TSeqPath },
	partOf: string,
	as: TStepCall,
	at: string,
): TStepRecord => ({
	...startedFields({ actuality: actualityFeature, path: seqPath }, EVENT_TYPE.step, description, as, at, true),
	...repliedFor(as),
	[LinkRelations.PART_OF.rel]: partOf,
});

/** How a step ended, as its record states it: its status, its goal's verdict, why where it failed, a claim's result, each write a
 *  store refused during it, the checks of its contract, the parts its verdict is judged by, the view it showed where it showed one, and the whole text a call carried by a transport read back
 *  where the step produced products, which the record's result Body holds. */
export type TStepEnded = {
	status: TRecordedStatus;
	verdict?: TVerdict;
	validUntil?: string;
	error?: string;
	entailment?: string;
	refusedWrites?: readonly string[];
	contract?: string;
	premises?: readonly number[];
	showed?: string;
	result?: string;
};

/** The error of a step's record where its reason quotes a value read at `level`, which is more confidential than the record. */
export const quotedReason = (level: AccessLevel): string => `the reason quotes a value read at ${level}, so the record of the step beneath it that read the value states it`;

/** What each value that a step returned states of who reads it: for each value its contract names, the level that a record of a persisted type states, and otherwise what the step states of its
 *  reads (`returnedBy`). A record that `named` accepts, or whose collection it accepts, is one the step's call reads by name and states nothing, and neither do the products of a statement, whose own step states them. */
export function returnedValues(
	step: TStepperStep,
	products: Readonly<Record<string, unknown>>,
	domains: TWorld["domains"],
	named: (record: TNamedRecord) => boolean = () => false,
): TReturned[] {
	const { domain, fields } = contractProducts(step);
	const values = domain !== undefined ? [{ key: domain, value: products as unknown }] : Object.entries({ ...fields }).map(([field, key]) => ({ key, value: products[field] }));
	return values.flatMap(({ key, value }) => {
		const topology = domains[normalizeDomainKey(key)]?.topology;
		if (!isPersisted(topology)) return [returnedBy(step)];
		const record = z.record(z.string(), z.unknown()).parse(value);
		if ([{ label: topology.persistedAs, id: String(record[topology.id]) }, ...referencedNames(record[LinkRelations.CONTEXT.rel])].some(named)) return [];
		const level = recordLevel(record);
		return [level === undefined ? returnedBy(step) : { level }];
	});
}

/** What the record and the events of a step state of its result `result`: the whole of it, or, where it quotes a value read at the more confidential level `quotes`, how the step ended and the parts its verdict
 *  is judged by. */
export function recordedResult(result: TActionResult, quotes: AccessLevel | undefined): TActionResult {
	if (quotes === undefined) return result;
	const { premises } = result;
	const judged = { verdict: verdictOf(result), ...(premises === undefined ? {} : { premises }) };
	return result.ok ? { ok: true, ...judged } : { ok: false, errorMessage: quotedReason(quotes), ...judged };
}

/** What a caller is told of a call that passed and whose result quotes a value at `level`, which the call doesn't read. */
export const unreadSaid = (level: AccessLevel): string => `the call returned a value at ${level}, which the call doesn't read`;

/** What a caller outside the proof, as a model, a caller over RPC or MCP, or the reader of an address is, is returned of a step's result. Only `returnedResult` makes one, so a result reaches such a
 *  caller through that decision alone. `withheld` is the verdict of a call that passed and whose products the call doesn't read. */
export type TReturnedResult = TStepResult & { withheld?: TWithheld } & z.BRAND<"ReturnedToCaller">;

/** What the caller of a step is returned of its result where the caller is outside the proof: the whole of it, or, where it quotes a value that the step's call doesn't read (`unread`), what the
 *  step's record states of it, with that level and, where the step passed with products, the verdict that withholds them (`withheldAt`). */
// X-DECISION: a failure whose reason quotes such a value is returned without the cause of its refusal too, since the cause states a field and an issue of the step that read the value.
// X-DECISION: a call that passed and whose value is withheld stays a call that passed, and states the read its caller lacks as the gate's refusal of that read does, so a transport refuses the
// answer with the request of that read as its remedy and a turn states the level to its model. The step took effect, which its record states.
export function returnedResult(result: TStepResult): TReturnedResult {
	const { unread, name, in: line, seqPath } = result;
	if (unread === undefined) return result as TReturnedResult;
	return {
		...recordedResult(result, unread),
		name,
		in: line,
		seqPath,
		unread,
		...(result.ok && result.products !== undefined ? { withheld: withheldAt(unread) } : {}),
	} as TReturnedResult;
}

/** A reference to the record of the part of `whole` whose path ends at `segment`. */
function partOf(whole: TStepRecord, segment: number) {
	const name = parseRecordName(String(whole[SEQ_PATH_FIELD.id]));
	if (name === undefined) throw new Error(`the record ${String(whole[SEQ_PATH_FIELD.id])} is judged by its parts, and its id doesn't state its place in an actuality`);
	return referenceTo(SEQ_PATH_LABEL, formatRecordName({ actuality: name.actuality, path: [...name.path, segment] }));
}

/** The time until which a step's verdict holds: the earliest of `ends`, the ends of the periods it and the steps beneath it compared that hadn't ended, where it compared any. */
export const heldUntil = (ends: readonly string[] = []): Pick<TStepEnded, "validUntil"> =>
	ends.length === 0 ? {} : { validUntil: ends.reduce((one, other) => (other < one ? other : one)) };

/** A step's record at its end, written at `at` (an ISO time): its start with how it ended. The record's time of writing is
 *  its end, so a read of the records written since a given time returns the step's end. */
export const endRecord = (start: TStepRecord, ended: TStepEnded, at: string): TStepRecord => ({
	...start,
	[SEQ_PATH_FIELD.actionStatus]: ended.status,
	[SEQ_PATH_FIELD.endedAtTime]: at,
	[SEQ_PATH_FIELD.recordedAtTime]: at,
	...(ended.verdict === undefined ? {} : { [SEQ_PATH_FIELD.verdict]: ended.verdict }),
	...(ended.validUntil === undefined ? {} : { [SEQ_PATH_FIELD.validUntil]: ended.validUntil }),
	...(ended.error ? { [SEQ_PATH_FIELD.error]: ended.error } : {}),
	...(ended.entailment === undefined ? {} : { [SEQ_PATH_FIELD.entailment]: ended.entailment }),
	...(ended.refusedWrites === undefined || ended.refusedWrites.length === 0 ? {} : { [SEQ_PATH_FIELD.refusedWrites]: [...ended.refusedWrites] }),
	...(ended.contract === undefined ? {} : { [SEQ_PATH_FIELD.contract]: ended.contract }),
	...(ended.premises === undefined ? {} : { [SEQ_PATH_FIELD.premiseCount]: ended.premises.length, [SEQ_PATH_EDGE.premises]: ended.premises.map((path) => partOf(start, path)) }),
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

/** The name of the record of the line at `seqPath` in the actuality `naming` names. Throws where the seqPath doesn't name a line of a feature's level. */
function lineName(naming: TLevelNaming, seqPath: string): TRecordName {
	const path = parseSeqPath(seqPath);
	const [, featureNum, scenario] = path ?? [];
	if (path === null || featureNum === undefined || scenario === undefined) throw new Error(`the line ${seqPath} has no feature number or no scenario number in its seqPath`);
	return { actuality: actualityFeatureOf({ key: naming.key, featureNum }), path };
}

/** The id of the record of the line at `seqPath` in the actuality `naming` names. */
export const lineRecordId = (naming: TLevelNaming, seqPath: string): string => formatRecordName(lineName(naming, seqPath));

/**
 * The record of a line another process ran, from the event that ended it and the time it began, as a reader of that process's events writes
 * it. The process's own dispatch writes the whole record in its own store, and the event states what this one holds.
 */
export function lineRecord(ended: TStepEndEvent, began: number, naming: TLevelNaming, as: TRecordedAs): TStepRecord {
	const name = lineName(naming, ended.id);
	const started: TStepRecord = {
		...startedFields(name, EVENT_TYPE.step, ended.in, as, new Date(began).toISOString(), isNestedEvent(ended)),
		[LinkRelations.PART_OF.rel]: holderOf(name),
		[SEQ_PATH_FIELD.called]: calledOf(ended.stepperName, ended.actionName),
	};
	return endRecord(started, { status: endedStatus(`line ${ended.id}`, ended.status), verdict: ended.verdict, error: ended.error }, new Date(ended.timestamp).toISOString());
}

/** Returns a feature's level record as its trace's records name it. Throws for a record that doesn't state its id
 *  and its file's path, which a feature's start states. */
export function tracedFeatureOf(record: TStepRecord): TTracedFeature {
	const { [SEQ_PATH_FIELD.id]: id, [SEQ_PATH_FIELD.path]: path } = record;
	if (typeof id !== "string" || typeof path !== "string") throw new Error(`a feature's level record must state its id and its file's path, and ${String(id)} doesn't`);
	return { id, path };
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
	as: TRecordedAs,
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
	return {
		...startedFields(name, move.type, heading, as, at, false),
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

/** The values a step's statement binds, each as the `recordedAs` of its domain returns it where the domain declares one. */
const recordedArgs = ({ runtimeArgs, argDomains }: TFeatureStep, domains: TWorld["domains"]): TFeatureStep["runtimeArgs"] =>
	runtimeArgs === undefined
		? undefined
		: Object.fromEntries(
				Object.entries(runtimeArgs).map(([name, value]) => {
					const domain = argDomains?.[name];
					const recordedAs = domain === undefined ? undefined : domains[domain]?.recordedAs;
					return [name, recordedAs === undefined ? value : recordedAs(value)];
				}),
			);

/** A step with the text that `recordedAs` returns in place of each value whose domain declares it, in its values and in each statement it holds. The line of a step that holds
 *  such a value is rendered from its values, and any other step is `featureStep` itself. */
export function withRecordedValues(featureStep: TFeatureStep, domains: TWorld["domains"]): TFeatureStep {
	const { action } = featureStep;
	const statements = new Map(Array.from(featureStep.statements, ([name, held]) => [name, held.map((statement) => withRecordedValues(statement, domains))]));
	const recorded = Object.entries({ ...action.stepValuesMap }).flatMap(([name, value]): [string, TStepValue][] => {
		const held = value.domain === DOMAIN_BACKGROUND_NAMES ? undefined : statements.get(name);
		if (held?.every((statement, at) => statement === featureStep.statements.get(name)?.[at])) return [];
		const recordedAs = domains[value.domain]?.recordedAs;
		if (held === undefined && (recordedAs === undefined || !value.term)) return [];
		const stated =
			held === undefined
				? recordedAs?.(value.value ?? value.term)
				: joinedLine(
						held.map((statement) => statement.in),
						paramDomainKey(value.domain),
					);
		return stated === undefined || stated === value.term ? [] : [[name, { ...value, term: stated, value: stated }]];
	});
	if (recorded.length === 0) return featureStep;
	const stepValuesMap = { ...action.stepValuesMap, ...Object.fromEntries(recorded) };
	const terms = Object.entries(stepValuesMap).map(([name, value]) => [name, writtenValue(value)]);
	return { ...featureStep, in: lineOfAction(action, Object.fromEntries(terms)), action: { ...action, stepValuesMap }, statements };
}

/** Returns a step as its events, its records and its result state it: its line, its values and the values its statement binds, with each of `secrets` obscured, and with the text that `recordedAs` returns in place of a value, where the value's domain declares `recordedAs`. */
// C-DECISION: a call's secrets are obscured in what states the call alone, since a caller whose call is refused would otherwise have its text obscured in
// every later event. The step that sets a secret states it for every event (`stateSecrets`).
export function asRecorded(featureStep: TFeatureStep, domains: TWorld["domains"], secrets: readonly string[]): TFeatureStep {
	const bound = recordedArgs(featureStep, domains);
	const recorded = { ...withRecordedValues(featureStep, domains), ...(bound === undefined ? {} : { runtimeArgs: obscuredData(bound, secrets) }) };
	const { action } = recorded;
	if (action.stepValuesMap === undefined) return recorded;
	return { ...recorded, in: obscuredText(recorded.in, secrets), action: { ...action, stepValuesMap: obscuredData(action.stepValuesMap, secrets) } };
}
