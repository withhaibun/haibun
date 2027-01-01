/**
 * Computes the action a step requires and whether the actions a caller holds allow it. Three callers import these
 * functions: the boundary that checks a call, the statement that narrows a delegation, and a page that selects the
 * delegation for signing a call. Each applies the same rules, so one of them can't allow an action another refuses. The
 * module doesn't import a node module, because a page imports it too.
 */
import { ITSELF } from "./record-identity.js";
import * as z from "zod";
import { base64url } from "./base64.js";
import { isReadable, readableBy, type TNamedRecord, type TReadBound } from "./readable.js";
import {
	ACCESS_BROADEST_FIRST,
	Access,
	AccessQuery,
	LinkRelations,
	narrowerAccess,
	moreRestricted,
	readMoreWidely,
	narrowerCeiling,
	broadestOf,
	VISIBILITIES,
	VisibilitySchema,
	visibilityOf,
	widestCreated,
	type AccessCeiling,
	type AccessLevel,
	type Visibility,
	type TTypeLevels,
} from "./resources.js";
import type { TContractSentences, TStatedContract, TStepContract } from "../steps/domains/contract.js";
import type { TProcessGrant } from "../steps/domains/stepper.js";
import type { TOwnRoot } from "./authority-types.js";
import { OUTSIDE_ACTION, type TOutsideAction } from "./vocabularies.js";
import { notRecordOf, REFUSAL_CAUSE, RefusalError, RELOAD } from "./refusal-terms.js";
import type { TRefusalCause } from "./refusal.js";
import type { TRemedy } from "../transport/domains/rpc-wire.js";
import { itemAt } from "./item-at.js";

const READ_PREFIX = "Read:";
const WRITE_PREFIX = "Write:";

/** Returns the actions a comma-separated list names. A feature, an option and a delegation write actions in this form. */
export function actionList(listed: string | undefined): string[] {
	if (listed === undefined) return [];
	return listed
		.split(",")
		.map((action) => action.trim())
		.filter((action) => action.length > 0);
}

/** The grammar of an action: every action (`*`), a name such as `store.read`, a stepper's name and one of its steps or a read's
 *  level after a colon, such as `Read:unrestricted`, or a prefix that a trailing `*` ends, which allows every action it begins. */
const ACTION_GRAMMAR = /^(\*|[A-Za-z][\w.-]*(:[\w.-]*)?\*?)$/;

/** An action as a reader states it: what a caller holds or a step requires. A reference to an action takes one, so a step's
 *  method isn't taken for an action. An action a link, a call, a delegation or a step's declaration states is parsed with its
 *  grammar, and a refusal states the grammar's pattern; one this module builds is stated in that grammar. */
export const ActionSchema = z.string().regex(ACTION_GRAMMAR).brand<"Action">();
/** An action that names one action: not every action, not a prefix that a trailing `*` ends, and not a read, so a list of them holds each
 *  action it names and no other. */
export const NamedActionSchema = ActionSchema.refine(
	(action) => !action.endsWith("*") && !action.startsWith(READ_PREFIX),
	"name one action: not every action, not a prefix that a trailing * ends, and not a read",
);
/** Whether `action` names one action or one read: not every action and not a prefix that a trailing `*` ends. */
export const namesOne = (action: string): boolean => NamedActionSchema.safeParse(action).success || readLevelOf(action) !== undefined;
/** The actions a capability allows: one action at least, since an empty list doesn't state every action or none. */
export const AllowedActionsSchema = z.array(ActionSchema).min(1);
export type TAction = z.infer<typeof ActionSchema>;

/** The zcap property by which a capability states a caveat, a condition on its use beyond its actions, target and expiry. */
export const ZCAP_CAVEAT = "caveat";
/** The type of the caveat that states the actions a holder may take under a capability. */
export const ACTION_CAVEAT = "ActionCaveat";
/** A caveat of the actions a holder may take under a capability: one or more, each in the form every action has. ZCAP-LD compares a
 *  delegation's `allowedAction` with its parent's by the exact text of each action, so a delegation lists actions its parent lists, and
 *  this caveat states the actions it holds of them. */
export const ActionCaveatSchema = z.object({ type: z.literal(ACTION_CAVEAT), action: AllowedActionsSchema });
export type TActionCaveat = z.infer<typeof ActionCaveatSchema>;

/** A read action at an access level, distinct from non-read actions at the type level so read gates pass through `mayReadAt` and check audience confinement. */
export type TReadAction = TAction & z.BRAND<"ReadAction">;

/** The read action of a step that reads nothing itself (`READS_NOTHING_ITSELF`), distinct at the type level, since a step whose capability is another read action also states what it reads. */
export type TReadsNothing = TReadAction & z.BRAND<"ReadsNothing">;

/** The action a read at `level` requires. */
export const readAction = (level: Visibility): TReadAction => `${READ_PREFIX}${level}` as TReadAction;

/** The read action a reader holds to open a record, at the level the record states. */
export const recordReadAction = (record: { accessLevel: AccessLevel }): TReadAction => readAction(visibilityOf(record.accessLevel));

/** The level a read action names, or undefined for any other action. */
function readLevelOf(action: string): Visibility | undefined {
	if (!action.startsWith(READ_PREFIX)) return undefined;
	const parsed = VisibilitySchema.safeParse(action.slice(READ_PREFIX.length));
	return parsed.success ? parsed.data : undefined;
}

/** The most restricted level a step states of what it reads, or undefined where it states none. */
const levelRead = ({ readsAt, readsRecordsAt }: Pick<TStepReads, "readsAt" | "readsRecordsAt">): Visibility | undefined =>
	readsAt === undefined || readsRecordsAt === undefined ? (readsAt ?? readsRecordsAt) : moreRestricted(readsAt, readsRecordsAt);

/** The level of the read a step requires of its caller, which its record's readers read at too, or undefined where it requires none. */
export const levelRequired = ({ capability, ...step }: Pick<TStepReads, "capability" | "readsAt" | "readsRecordsAt">): Visibility | undefined =>
	levelRead(step) ?? (capability === undefined ? undefined : readLevelOf(capability));

/** What a value that a step returned states of who reads it: its level, and `heldBy`, the action whose holders read it at any level, where a read returned what only they read. */
export type TReturned = { readonly level: AccessLevel; readonly heldBy?: TAction };

/** Returns what a value states that `step` returned and that states no level of its own: the level of the read the step requires of its caller, or else confidential, since nothing states who may read it. A read
 *  that states an action of its own in place of a level, such as a read of the host's files, returned what the holders of that action read, and so did a step that admits a key's own root
 *  (`admitsOwnRoot`): it is made for a key that holds nothing else, and its result goes to the caller of that call alone. The step's record states the value as confidential. */
export function returnedBy(step: TStepReads): TReturned {
	const level = levelRequired(step);
	if (level !== undefined) return { level };
	return {
		level: Access.confidential,
		...((isRead(step) || step.admitsOwnRoot !== undefined) && step.capability !== undefined ? { heldBy: ActionSchema.parse(step.capability) } : {}),
	};
}

/** The verdict of an access decision: the action that was asked for, whether the caller holds it, and, where it doesn't, the premise the caller lacks and its remedy, as the gate refuses a caller
 *  that lacks an action (`widening`). */
export type TAccessVerdict = { readonly asked: TAction } & ({ readonly holds: true } | ({ readonly holds: false } & TWidening));
/** The verdict that a caller isn't returned a value. */
export type TWithheld = Extract<TAccessVerdict, { holds: false }>;

/** The verdict that a caller isn't returned a value at `level`, which states the read of that level as the action the caller lacks. */
export const withheldAt = (level: AccessLevel): TWithheld => ({
	asked: recordReadAction({ accessLevel: level }),
	holds: false,
	...widening(recordReadAction({ accessLevel: level })),
});

/** The verdict of whether a caller that reads at `reads` and holds `held` is returned the value: one at a level the caller reads, or one that a read returned whose action the caller holds. This is
 *  the one place that decides it, for every way a call's result reaches its caller. A value that the caller isn't returned states the action whose holders read it as the one the caller lacks. */
// X-DECISION: the levels alone are compared, as a step's record compares them (`StepLevels.quotes`), and a call that names records is compared at unrestricted (`returnedLevel`). An audience or the types of a delegation confine what a store returns (`readableBy`), and the gate refuses
// a caller confined so the read of what the instance itself holds above unrestricted.
export function returnedTo({ level, heldBy }: TReturned, reads: AccessLevel, held: string | readonly string[] | undefined): TAccessVerdict {
	if (!readMoreWidely(reads, level)) return { asked: recordReadAction({ accessLevel: level }), holds: true };
	if (heldBy === undefined) return withheldAt(level);
	return allowsAction(held, heldBy) ? { asked: heldBy, holds: true } : { asked: heldBy, holds: false, ...widening(heldBy) };
}

/** Whether a caller that reads at `reads` and holds `held` is returned the value, as `returnedTo` decides it. */
export const isReturned = (returned: TReturned, reads: AccessLevel, held: string | readonly string[] | undefined): boolean => returnedTo(returned, reads, held).holds;

/** A step as `isRead` reads it: its contract as the step declares it, as its descriptor carries it or as a page's fixture states
 *  it, the process grants it declares, and why it admits a key's own root. */
type TReadStated = { contract?: TStepContract | TContractSentences | TStatedContract; processGrants?: readonly TProcessGrant[]; admitsOwnRoot?: TOwnRoot };

/** The actions a step requires, and what it reads.
 *  - `capability`: the action a caller must hold to run the step, where it differs from the step's own name. A group of
 *    steps declares one action, so a delegation can name them together.
 *  - `alsoRequires`: the actions a caller must hold beside that one, as an upload to a page also requires the read of the host's files.
 *  - `readsRecordsAt`: the level of the records the step reads through a store, or through another reader that confines them to what its caller reads. A caller
 *    confined to an audience or to types may call the step, and receives the records it reads.
 *  - `readsAt`: the level of what the instance holds itself and the step reads, such as a source file, a process's health or the browser that is attached. It has
 *    a level and no audience, so above unrestricted the gate refuses the step to a caller confined to an audience or to types.
 *  A gate refuses the step to a caller that doesn't read at each level it states. A read states one of the two, or both. In their place, a read that reads
 *  nothing itself, such as a combinator, states `READS_NOTHING_ITSELF` as its `capability`, and a read of what only the holders of an action of its own
 *  read, such as the host's files, states that action. */
// U-DECISION: a step states every action it requires, so the gate refuses a caller that lacks one before the step runs, and a listing states it. A
// step checks an action itself only where an argument of the call determines whether it is required, such as a page's address that opens a file.
export type TStepReads = TReadStated & { capability?: string; readsAt?: Visibility; readsRecordsAt?: Visibility; alsoRequires?: readonly TAction[] };

/** The grant of a step that starts a process, which acts outside the store. */
const STARTS_A_PROCESS: TProcessGrant = "child-process";

/** The schema.org Action types of a read, both ConsumeActions: a ReadAction, and a ViewAction, which opens a view a person reads. */
const READ_ACTIONS: readonly TOutsideAction[] = [OUTSIDE_ACTION.read, OUTSIDE_ACTION.view];

/** The schema.org Action types of a step that reads what it acts on and changes nothing, as an HTTP safe method does. A CheckAction
 *  inspects something outside actuality, so it isn't a read a caller holding a read may call, and a waypoint's proof may run it. */
const SAFE_ACTIONS: readonly TOutsideAction[] = [OUTSIDE_ACTION.read, OUTSIDE_ACTION.check];

/** Whether what an act of each schema.org Action type does outside the store outlives the feature, so a later feature may read it. Each Action type states it here alone. A read or a
 *  check changes nothing, a ControlAction acts on actuality itself or its browser, and on what the instance holds and clears as the feature ends, an ActivateAction serves routes of
 *  actuality, and an InformAction reports to actuality's own log. Any other act leaves something. */
const OUTLIVES_FEATURE: Readonly<Record<TOutsideAction, boolean>> = {
	[OUTSIDE_ACTION.read]: false,
	[OUTSIDE_ACTION.view]: false,
	[OUTSIDE_ACTION.check]: false,
	[OUTSIDE_ACTION.control]: false,
	[OUTSIDE_ACTION.activate]: false,
	[OUTSIDE_ACTION.inform]: false,
	[OUTSIDE_ACTION.create]: true,
	[OUTSIDE_ACTION.update]: true,
	[OUTSIDE_ACTION.send]: true,
	[OUTSIDE_ACTION.subscribe]: true,
};

/** Returns whether a declared contract does something outside the store: it states an Action type that isn't safe, or its step
 *  starts a process. */
const actsOutside = ({ contract, processGrants }: { contract: TStepContract; processGrants?: readonly TProcessGrant[] }): boolean =>
	(contract.actionType !== undefined && !READ_ACTIONS.includes(contract.actionType)) || (processGrants?.includes(STARTS_A_PROCESS) ?? false);

/** Returns whether a declared contract writes nothing to the store. */
const writesNothing = (contract: TStepContract): boolean => contract.written === undefined && (contract.changes === undefined || contract.changes.length === 0);

/** Returns whether a step is a read: it states a contract, writes nothing (`written`, `changes`) and does nothing outside the store.
 *  A descriptor and a page's fixture carry this as their contract's `read`, so a page and an RPC call read the same derivation. A
 *  step without a contract is a write. A read's call into a running instance from outside actuality runs it and doesn't record it
 *  unless it states a ViewAction (`leavesRecord`): it doesn't leave a step record, an announcement, a usage count or a kept result.
 *  Reading actuality isn't a step of actuality, so an instance read for a year doesn't write a year of records of those reads. A feature runs it as it runs any other step. */
export function isRead({ contract, processGrants }: TReadStated): boolean {
	if (contract === undefined) return false;
	if ("read" in contract && contract.read !== undefined) return contract.read;
	const declared = contract as TStepContract;
	return writesNothing(declared) && !actsOutside({ contract: declared, processGrants });
}

/** Returns whether a step changes nothing, as an HTTP safe method doesn't: a read, or a step that writes nothing and whose Action type
 *  is safe, such as a CheckAction that inspects something outside actuality or a ReadAction of a page a browser it starts shows. A
 *  waypoint's proof runs only such steps. */
export function isSafe(step: TReadStated): boolean {
	if (isRead(step)) return true;
	const { contract } = step;
	if (contract === undefined || "read" in contract) return false;
	const declared = contract as TStepContract;
	return writesNothing(declared) && declared.actionType !== undefined && SAFE_ACTIONS.includes(declared.actionType);
}

/** Returns whether actuality records a call of the step from outside a feature: a step that isn't a read, and a ViewAction, which
 *  stays a read. A call that requests a read isn't recorded, a ViewAction's included (`recordsCall`). A read of another Action type
 *  isn't recorded, and neither is an InformAction, a page's report to actuality's log or telemetry, whose record would reach the page
 *  and prompt another report. */
// X-DECISION: safety and recording are separate, as an HTTP GET is safe where the server logs it. A ViewAction, the ConsumeAction of
// a view a person opens, states a recorded read, and the descriptor's contract carries it to a page and an RPC caller. A page's view
// is restored from its record. A view reads its step again to follow actuality by a call that requests a read, which leaves no
// record, so a read that each call must record, such as an unseal, states an Action type that isn't a read's.
export const leavesRecord = (step: TReadStated): boolean =>
	step.contract?.actionType === OUTSIDE_ACTION.view || (!isRead(step) && step.contract?.actionType !== OUTSIDE_ACTION.inform);

/** Returns whether actuality records a call of the step that states what it requests: a step whose call leaves a record, unless the
 *  call requests a read, which leaves none. */
export const recordsCall = (step: TReadStated, asks: "read" | "act" | undefined): boolean => asks !== "read" && leavesRecord(step);

/** Returns whether a caller's own call of the step requests a read: the step is a read whose call actuality doesn't record. A call of a
 *  ViewAction requests an act, since it opens a view and leaves its record. A view that follows actuality reads the same step again by
 *  requesting a read, and actuality doesn't record a call that requests a read. */
export const requestsRead = (step: TReadStated): boolean => isRead(step) && !leavesRecord(step);

/** Returns whether a step's effects outlive its feature outside the store, so a feature that runs it states that it left
 *  something there (`OUTSIDE_STORE`): it acts outside the store, and its Action type isn't one whose effects end with the feature. */
export function outlivesFeature({ contract, processGrants }: TReadStated): boolean {
	if (contract === undefined || "read" in contract) return false;
	const declared = contract as TStepContract;
	return actsOutside({ contract: declared, processGrants }) && (declared.actionType === undefined || OUTLIVES_FEATURE[declared.actionType]);
}

/** The action of a step by its own name, which a step that doesn't declare a capability and doesn't read requires. */
export const namedStepAction = (stepperName: string, stepName: string): TAction => `${stepperName}:${stepName}` as TAction;

/** Why a read is refused as its step is declared: it states neither a level of what it reads nor an action of its own. */
export const unstatedReadRefusal = (stepperName: string, stepName: string): string =>
	`${stepperName}.${stepName} is a read and doesn't state what it reads. State \`readsRecordsAt\`, the level of the records it reads through the store, or \`readsAt\`, the level of what the instance itself holds, or \`capability: READS_NOTHING_ITSELF\` where the step reads nothing itself`;

/**
 * Returns the action a step requires. A step that declares a capability requires that action. A read without one requires a read at the level it states, and is
 * refused where it states none. So is a read whose capability is a read action, which says who may call it and not what it reads. Any other step requires its
 * own name, so a gate refuses a step that doesn't declare a requirement to every caller that doesn't hold that name.
 */
export function requiredAction(stepperName: string, stepName: string, step: TStepReads): TAction {
	const { capability } = step;
	const level = levelRead(step);
	const statesAction = capability !== undefined && (capability === READS_NOTHING_ITSELF || readLevelOf(capability) === undefined);
	if (isRead(step) && level === undefined && !statesAction) throw new Error(unstatedReadRefusal(stepperName, stepName));
	if (capability !== undefined) return ActionSchema.parse(capability);
	return isRead(step) && level !== undefined ? readAction(level) : namedStepAction(stepperName, stepName);
}

/** The action of a read that reads nothing itself, which any caller holding a read holds: a combinator, whose statement's steps each pass their
 *  own gate, and a view, whose data loads through its own gated reads. */
export const READS_NOTHING_ITSELF = readAction(Access.unrestricted) as TReadsNothing;

/** The fields that state what a call of a step requires, which its descriptor and its signature state. */
export const RequirementFields = {
	/** The action a caller holds to call the step. */
	capability: ActionSchema,
	/** The levels of what the step reads, where it states them: of what the instance itself holds, and of the records it reads (`TStepReads`). A caller's read must reach each. */
	readsAt: VisibilitySchema.optional(),
	readsRecordsAt: VisibilitySchema.optional(),
	/** The actions a caller holds beside `capability` to call the step, where the step states them. */
	alsoRequires: z.array(ActionSchema).min(1).optional(),
};
/** What a call of a step requires, as a gate, a listing and a page read it. */
export type TRequirements = z.infer<z.ZodObject<typeof RequirementFields>>;

/** Returns what `step`, a descriptor or another statement of the requirements among other fields, requires. */
export const requirementsOf = ({ capability, readsAt, readsRecordsAt, alsoRequires }: TRequirements): TRequirements => ({
	capability,
	...(readsAt === undefined ? {} : { readsAt }),
	...(readsRecordsAt === undefined ? {} : { readsRecordsAt }),
	...(alsoRequires === undefined ? {} : { alsoRequires }),
});

/** Returns what a call of the step `stepName`, as its stepper declares it, requires. */
export const stepRequirements = (stepperName: string, stepName: string, step: TStepReads): TRequirements =>
	requirementsOf({
		capability: requiredAction(stepperName, stepName, step),
		readsAt: step.readsAt,
		readsRecordsAt: step.readsRecordsAt,
		alsoRequires: step.alsoRequires === undefined ? undefined : [...step.alsoRequires],
	});

/** Returns each action a call of `step` requires, in the order a gate checks them: the step's action, a read at the level of what it reads, and
 *  each action it also requires. */
export function actionsRequired(step: TRequirements): TAction[] {
	const level = levelRead(step);
	return [...new Set([step.capability, ...(level === undefined ? [] : [readAction(level)]), ...(step.alsoRequires ?? [])])];
}

/** Returns the actions `stated` names: one, several, or an empty list where a call doesn't state any. */
export const actionsOf = (stated: string | string[] | undefined): string[] => (stated === undefined ? [] : [stated].flat());

/** Returns the actions a caller holding `held` lacks of those a call of `step` requires, in the order a gate checks them. */
export const lackedActions = (held: string | string[] | undefined, step: TRequirements): TAction[] => actionsRequired(step).filter((action) => !allowsAction(held, action));

/** Returns the first action a caller holding `held` lacks of those a call of `step` requires, or undefined where the caller holds each. */
export const lackedAction = (held: string | string[] | undefined, step: TRequirements): TAction | undefined => lackedActions(held, step)[0];

/** Returns whether a caller holding `held` may call `step`. It returns true where `lackedAction` returns undefined. A
 *  listing of a caller's steps calls this function, and so does a gate that reads only what a caller holds. The gate of a
 *  dispatched step calls `mayRun`. */
export function mayCall(held: string | string[] | undefined, step: TRequirements): boolean {
	return lackedAction(held, step) === undefined;
}

/** Internal allowance matcher shared by `capabilityAllows`, `lackedActions`, `readCeilingOf`, and `mayReadAt`. */
function allowsAction(delegated: string | readonly string[] | undefined, required: string): boolean {
	if (!delegated) return false;
	const asked = readLevelOf(required);
	return [delegated].flat().some((entry) => {
		if (entry === "*" || entry === required) return true;
		if (entry.endsWith("*")) return required.startsWith(entry.slice(0, -1));
		const held = readLevelOf(entry);
		return held !== undefined && asked !== undefined && !readMoreWidely(held, asked);
	});
}

/** Holds reads to `mayReadAt` by excluding branded and literal `Read:...` actions from `capabilityAllows`. */
export type TNonReadAction<T extends string> = T extends TReadAction | `${typeof READ_PREFIX}${string}` ? never : T;

/**
 * Returns whether what a caller holds allows non-read action `required`. An entry allows it where the entry is the action
 * itself, `*`, or a prefix ending in `*` that matches it. Direct `Read:...` checks must call `mayReadAt` so audience
 * confinement is always evaluated.
 */
export function capabilityAllows<T extends string>(delegated: string | string[] | undefined, required: TNonReadAction<T>): boolean {
	return allowsAction(delegated, required);
}

/**
 * Returns whether a caller holding `held` confined to `audience` may read a record at `level`, by the rule each store's reads apply
 * (`readableBy`). A caller that doesn't hold a read action reads no record.
 */
export function mayReadAt(held: string | string[] | undefined, level: AccessLevel, audience: string | undefined, inAudience: () => boolean): boolean {
	const ceiling = readCeilingOf(held);
	return ceiling !== undefined && isReadable(readableBy({ ceiling, ...audienceFields(audience) }, AccessQuery.all), { level }, inAudience);
}

/** Returns the broadest read level that a caller's actions allow, or undefined where it doesn't hold a read. */
export function readCeilingOf(delegated: string | string[] | undefined): AccessCeiling | undefined {
	return narrowerCeiling(
		undefined,
		VISIBILITIES.find((level) => allowsAction(delegated, readAction(level))),
	);
}

/** The action that following actuality's events requires. It is a read at the narrowest level. Each event states the
 *  level of the content it reveals, and a follower receives the events its read level allows. */
export const FOLLOWS_THE_RUN = readAction(Access.unrestricted);

/** The action that reading actuality's artifacts requires. It is a confidential read. A capture records the pages that
 *  actuality's steps opened, and one of those pages can be a person's own page. */
export const READS_THE_RUNS_ARTIFACTS = readAction(Access.confidential);

/** The action that reading a served folder's files requires. It is a read at the narrowest level: a deployment serves a
 *  site to every browser by allowing it without a delegation. */
export const READS_A_SERVED_FOLDER = readAction(Access.unrestricted);

/** Returns the action that writing a record that the readers of `level` read requires, where they are more readers than the writer's read
 *  level reaches. Such a write exposes what the writer read to more readers. A caller holds it only by the action's name or by an
 *  entry ending in `*` that matches it. */
export const writeAction = (level: Visibility): string => `${WRITE_PREFIX}${level}`;

/** The bounds on a caller: what bounds its reads, and `held`, the actions it holds. */
export type TAccessBound = TReadBound & { held: string | string[] | undefined };

/** The bounds on a writer: those on the caller, and `readsRecords`, whether it reads any record. A ceiling bounds neither the instance's own
 *  writes nor those of a caller without a read action, and the instance reads every record and that caller none. `argumentsAt` is the level the
 *  step that writes read its arguments at, where its call doesn't read that level itself. `withholds` is whether that step read a value that its call isn't returned. */
export type TWriteBound = TAccessBound & { readonly readsRecords: boolean; readonly argumentsAt?: AccessLevel | undefined; readonly withholds?: boolean };

/** The types a component's delegation names, as a refusal states them. */
export const typesRead = (reads: readonly string[]): string => (reads.length === 0 ? "no type" : reads.join(", "));

/** The audience of a call, as fields of a read scope, or the refusal of a call that two audiences confine. */
export type TNarrowedAudience = { audience?: string } | { refused: string };

/** Returns `audience` as the optional field of a call, a caller or a verdict. The field is absent when `audience` is undefined. */
export const audienceFields = (audience: string | undefined): { audience?: string } => (audience === undefined ? {} : { audience });

/** Returns the refusal of a confined write into the record `label` `id`, where it is a confidential record outside `audience` or a record the
 *  store doesn't hold. The refusal reads the same for both, so it doesn't reveal to a confined caller whether a record outside its audience
 *  exists (RFC 9110 §15.5.5). */
export const outsideAudience = (label: string, id: string, audience: string): string =>
	`${label} "${id}" ${notRecordOf(audience)}. A call confined to an audience writes into that audience's records and into records outside every other audience. Make the call without the audience, or write a record of ${audience}`;

/** Returns the refusal of a write into the record `label` `id` by a caller whose bound names `records`, where it is a confidential record that they don't name or own, or a record the
 *  store doesn't hold. The refusal reads the same for both. */
export const outsideNamedRecords = (label: string, id: string, records: readonly TNamedRecord[]): string =>
	`${label} "${id}" ${records.length === 0 ? "isn't a confidential record that this call names" : notRecordOf(recordsSaid(records))}. A call that a delegation confines to records writes into those records and the records they own. Make the call under a delegation that names ${label} "${id}"`;

/** Returns the refusal of a write that opens the confidential record `label` `id`, which an audience holds, at `level`. Every reader at
 *  `level` reads a disclosed or unrestricted record, whatever its audience, so opening a record of an audience is a write of its own. */
export const widenedInAudience = (label: string, id: string, level: AccessLevel): string =>
	`${label} "${id}" is a confidential record of an audience, and this write would set its level to ${level}. At ${level}, readers outside the audience could read it. Remove the record's audience edge first, then write it at ${level}`;

/** Returns the refusal of a removal of the record `label` `id` when a confidential record outside `audience` holds an edge to it. The
 *  refusal doesn't name that confidential record, because the caller doesn't read it. */
export const heldOutsideAudience = (label: string, id: string, audience: string): string =>
	`a confidential record outside ${audience} links to ${label} "${id}". A call confined to an audience can remove a record only when every record that links to it is in that audience. Make the call without the audience`;

/** Whether `records` name the record `label` `id`. */
export const namesRecord = (records: readonly TNamedRecord[], { label, id }: TNamedRecord): boolean => records.some((record) => record.label === label && record.id === id);

/** The records a call names, as fields of a read scope, or the refusal of a call that a capability would give other records than it names. */
export type TNarrowedRecords = { records?: readonly TNamedRecord[] } | { refused: string };

/** Returns the records that a call confined to `held` names once a capability that names `presented` is presented in it: the capability's where the call names none, and the call's
 *  own where the capability names some of them or none. Returns a refusal where the capability names a record the call doesn't. */
// X-DECISION: a capability presented inside a call reaches at most as far as the call. A call that names records and is given a capability over another record would read a record
// that neither names alone if the two lists were joined, so it is refused, as a call of one audience given a capability over another is.
export function narrowedRecords(held: readonly TNamedRecord[] | undefined, presented: readonly TNamedRecord[] | undefined): TNarrowedRecords {
	if (held === undefined || presented === undefined) return held === undefined && presented === undefined ? {} : { records: presented ?? held };
	const outside = presented.filter((record) => !namesRecord(held, record));
	if (outside.length > 0)
		return {
			refused: `the call reads the confidential records ${recordsSaid(held)} alone, and the capability names ${recordsSaid(outside)}. Present a capability over a record the call names`,
		};
	return { records: held.filter((record) => namesRecord(presented, record)) };
}
/** Returns named records as a refusal states them. */
export const recordsSaid = (records: readonly TNamedRecord[]): string => records.map(({ label, id }) => `${label} "${id}"`).join(", ");

/** Returns the one audience that `audiences` state, such as a call's path, capability and envelope, as fields of a read scope. Returns
 *  a refusal when they state two. A call reads the confidential records of one audience at most. */
export function narrowedAudience(...audiences: ReadonlyArray<string | undefined>): TNarrowedAudience {
	const stated = [...new Set(audiences.filter((audience): audience is string => audience !== undefined))];
	const [audience, ...others] = stated;
	if (others.length > 0)
		return { refused: `the call is confined to ${stated.join(" and ")}. A call can read the confidential records of only one audience. Make the call within one of them` };
	return audienceFields(audience);
}

/**
 * Returns the level of a written record. Every store writes at this level. A record of a type that declares one level is
 * written at that level, and a write that states another level is refused. A record of a type that declares several levels
 * is written at the level it states where the type declares that level. Where it doesn't state one, it is written at the
 * narrower of the type's broadest level and the writer's ceiling, so a writer reads back what it wrote. A write that a
 * ceiling doesn't bound is actuality's own. A writer can copy what it read into what it writes, so a level more unrestricted than
 * its ceiling requires `writeAction` of that level: a writer that lacks the action is refused a stated level and a type's
 * single level, and receives its ceiling in place of a broadest level. A write that doesn't state a level of a type that
 * doesn't declare one is refused.
 */
/** The phrase that a refusal of a stated level its type doesn't declare states after the record's type. */
export const UNDECLARED_LEVEL_PHRASE = "is being written at";

/** The refusal of a stated level that the record's type doesn't declare, naming the levels the type declares. */
export const undeclaredLevelRefusal = (type: string, stated: AccessLevel, levels: readonly AccessLevel[]): string =>
	`a record of ${type} ${UNDECLARED_LEVEL_PHRASE} ${stated}, and the type only declares the levels ${levels.join(", ")}. Write the record at a declared level, or declare ${stated} on the type.`;

/** The refusal of a write with no stated level, which would take the writer's ceiling where the type declares no level of it. */
export const followedUndeclaredLevelRefusal = (type: string, level: AccessLevel, levels: readonly AccessLevel[]): string =>
	`a record of ${type} with no access level would be written at the writer's ceiling ${level}, and the type doesn't declare that level: it declares ${levels.join(", ")}. Set one of the declared levels on the record.`;

/** The refusal of a write with no stated level, derived from a value read at `readAt`, where the type declares only levels that more readers read. */
export const derivedUndeclaredLevelRefusal = (type: string, readAt: AccessLevel, levels: readonly AccessLevel[]): string =>
	`a record of ${type} with no access level would hold a value read at ${readAt}, and the type only declares the levels ${levels.join(", ")}, which more readers read. Set one of the declared levels on the record.`;

export function writtenAt(stated: AccessLevel | undefined, declared: TTypeLevels | undefined, bound: TAccessBound & Pick<TWriteBound, "argumentsAt">): AccessLevel {
	if (stated !== undefined) {
		if (declared !== undefined && !declared.levels.includes(stated)) throw new Error(undeclaredLevelRefusal(declared.type, stated, declared.levels));
		return withinBound(stated, bound);
	}
	if (declared === undefined)
		throw new Error("the record has no access level, and its type doesn't declare one, so it can't be written. Set accessLevel on the record, or declare accessLevel on its type.");
	const [only, ...others] = declared.levels;
	const level = only !== undefined && others.length === 0 ? withinBound(only, bound) : followedLevel(declared.levels, bound);
	if (bound.argumentsAt !== undefined && readMoreWidely(level, bound.argumentsAt)) return derivedLevel(declared, bound.argumentsAt, bound);
	if (declared.levels.includes(level)) return level;
	throw new Error(followedUndeclaredLevelRefusal(declared.type, level, declared.levels));
}

/** Returns the level of a write derived from a value read at `readAt`: of the levels the type declares that no more readers read than the value, the one most readers read. */
function derivedLevel({ type, levels }: TTypeLevels, readAt: AccessLevel, bound: TAccessBound): AccessLevel {
	const admitted = widestCreated(levels.filter((level) => !readMoreWidely(level, readAt)));
	if (admitted === undefined) throw new Error(derivedUndeclaredLevelRefusal(type, readAt, levels));
	return withinBound(admitted, bound);
}

/** Returns the level a write takes where it follows its writer: the narrower of the broadest of `levels` and the writer's
 *  ceiling, or the ceiling where the writer doesn't hold the write action of that narrower level. */
function followedLevel(levels: readonly AccessLevel[], bound: TAccessBound): AccessLevel {
	const broadest = visibilityOf(broadestOf(levels));
	const { ceiling } = bound;
	if (!ceiling) return broadest;
	const level = narrowerAccess(ceiling, broadest);
	return mayWriteAt(level, bound) ? level : ceiling;
}

/** Returns `level` where the writer may write at it, and otherwise throws the `lacks-action` refusal of the write action it requires,
 *  whose remedy requests the action. */
function withinBound(level: AccessLevel, bound: TAccessBound): AccessLevel {
	if (mayWriteAt(level, bound)) return level;
	const action = writeAction(visibilityOf(level));
	const { refused, remedy } = widening(action);
	throw new RefusalError(
		refused,
		remedy,
		`writing at ${level} requires the action ${action}, which the caller isn't allowed. The caller reads at ${String(bound.ceiling)}. Write at that level or a more confidential one, or get the action delegated.`,
	);
}

/** Returns whether `writtenAt` writes at every level a caller states. It does where a ceiling doesn't bound the caller, or
 *  where the caller holds the write action of each level more unrestricted than its ceiling. A store calls this before it reads
 *  the level of the record a write targets. */
export function writesAtEveryLevel(bound: TAccessBound): boolean {
	return ACCESS_BROADEST_FIRST.every((level) => mayWriteAt(level, bound));
}

/** Whether a writer within `bound` writes a record at `level`. */
export function mayWriteAt(level: AccessLevel, { ceiling, held }: TAccessBound): boolean {
	return !ceiling || !readMoreWidely(level, ceiling) || capabilityAllows(held, writeAction(visibilityOf(level)));
}

/** Returns the write action of each visibility that a writer within `bound` writes at. */
export const writesHeld = (bound: TAccessBound): string[] => VISIBILITIES.filter((level) => mayWriteAt(level, bound)).map(writeAction);

/** Returns the write action of each of `levels` more unrestricted than `ceiling`, which a caller that reads at `ceiling` holds to
 *  write records at those levels. */
export const writeActionsAbove = (ceiling: Visibility, levels: readonly AccessLevel[]): string[] =>
	[...new Set(levels.map(visibilityOf))].filter((level) => !mayWriteAt(level, { ceiling, held: undefined })).map(writeAction);

/** Returns the actions that reading at `ceiling` and writing records at each of `levels` require. They are the read, and
 *  the write action of each level more unrestricted than the ceiling. */
export const actionsToReadAndWrite = (ceiling: Visibility, levels: AccessLevel[]): string[] => [readAction(ceiling), ...writeActionsAbove(ceiling, levels)];

/** A delegation as its holder presents it. `allowedAction` lists the actions it allows, `invocationTarget` names the target
 *  it covers, and `expires` states when it ends. */
export type TDelegation = Record<string, unknown> & { allowedAction?: unknown; invocationTarget?: unknown; expires?: unknown };

/** What a containment holds within its bound, as ODRL reads a capability: the actions it allows, the target it covers, when it
 *  ends, and the time of its use. A delegation, a grant and a call are each one. */
export type TPermission = { actions: readonly string[]; target?: string; expires?: string; usedAt?: string };

/** What a candidate holds beyond its bound: an action, a target, or an expiry or a time of use past the bound's expiry. */
export const EXCEEDS = { action: "action", target: "target", expires: "expires" } as const;
/** The expiry a candidate exceeds by where it doesn't end and its bound does. */
export const NEVER_EXPIRES = "never";
/** One witness of a candidate that exceeds its bound: what it holds beyond the bound, by kind. */
export type TExceeding = { kind: keyof typeof EXCEEDS; value: string };
/** The witness of a candidate that exceeds its bound, as a refusal names it. */
export const witnessOf = (exceeding: readonly TExceeding[]): string => exceeding.map(({ kind, value }) => `${kind} ${value}`).join(", ");

/** Returns the permission a delegation grants: the actions it holds, and its target and expiry where it states them. */
export function permissionOf(delegation: TDelegation): TPermission {
	const { invocationTarget: target, expires } = delegation;
	return { actions: delegatedActions(delegation), ...(typeof target === "string" ? { target } : {}), ...(typeof expires === "string" ? { expires } : {}) };
}

/** The entry that names every action. Actuality holds it, and a delegation that doesn't restrict an action allows it. */
export const EVERY_ACTION = "*";

/** The prefix of a zcap-LD root capability's id, which the specification derives from the root's target. */
export const ZCAP_ROOT_PREFIX = "urn:zcap:root:";

/** The purpose zcap-LD gives the proof that delegates a capability. */
export const DELEGATION_PURPOSE = "capabilityDelegation";

/** Returns the proof that delegates `delegation`, or undefined for a root, which has none. A document can carry other proofs, which any holder of it can
 *  add and which its delegator's signature doesn't cover, so each reader of who delegated a capability, when and from what reads this one. */
export const delegationProofOf = ({ proof }: TDelegation): Readonly<Record<string, unknown>> | undefined =>
	[proof]
		.flat()
		.find((stated): stated is Record<string, unknown> => typeof stated === "object" && stated !== null && "proofPurpose" in stated && stated.proofPurpose === DELEGATION_PURPOSE);

/** Returns the key that signed `delegation`: the controller of its proof's verification method, or undefined for a root. */
export function delegatorKeyOf(delegation: TDelegation): string | undefined {
	const method = delegationProofOf(delegation)?.verificationMethod;
	return typeof method === "string" ? method.split("#")[0] : undefined;
}

/** Returns the capabilities `delegation` descends through, root first, as its proof states them: each by its id, and a parent that isn't the root as its
 *  document. */
export function chainLinksOf(delegation: TDelegation): readonly unknown[] {
	const chain = delegationProofOf(delegation)?.capabilityChain;
	return Array.isArray(chain) ? chain : [];
}

/** Returns the parent document a delegation carries as the last link of its chain, as zcap-LD embeds a parent that isn't the root, where it carries one
 *  under the id `parentCapability` names. */
export function carriedParentOf(delegation: TDelegation): TDelegation | undefined {
	const last = chainLinksOf(delegation).at(-1);
	return typeof last === "object" && last !== null && "id" in last && last.id === delegation.parentCapability ? (last as TDelegation) : undefined;
}

/** A key that delegated a capability of a chain, and the actions the capability it signed from allows it. */
export const DelegatorSchema = z.object({ key: z.string().min(1), allowedAction: z.array(ActionSchema) });
export type TDelegator = z.infer<typeof DelegatorSchema>;

/** Returns each key that delegated a capability of the chain that ends at `delegation`, the nearest first and the key that signs under the
 *  root last, as the documents the delegation carries state them. A root has none. A link whose parent isn't the root and isn't carried ends
 *  the list, since the document doesn't state what its delegator may do. */
export function delegatorsOf(delegation: TDelegation): TDelegator[] {
	const key = delegatorKeyOf(delegation);
	const { parentCapability } = delegation;
	if (key === undefined || typeof parentCapability !== "string") return [];
	if (parentCapability.startsWith(ZCAP_ROOT_PREFIX)) return [{ key, allowedAction: [ActionSchema.parse(EVERY_ACTION)] }];
	const parent = carriedParentOf(delegation);
	return parent === undefined ? [] : [{ key, allowedAction: listedActions(parent) }, ...delegatorsOf(parent)];
}

/** Returns the key nearest the holder among `delegators` that may delegate `action`, or undefined where none may. */
export const delegatorAllowing = (delegators: readonly TDelegator[], action: string): string | undefined =>
	delegators.find(({ allowedAction }) => allowsAction(allowedAction, action))?.key;

/** The refusal of a field of a delegation that states its actions, `allowedAction` or `caveat`, which a reader can't resolve, with the issue
 *  of its read. The holder reads again what its key holds. */
const unreadActions = (field: string, issue: string, detail: string): RefusalError => new RefusalError({ cause: REFUSAL_CAUSE.invalid, field, issue }, RELOAD.authority, detail);

/** The issue of a caveat that names an action its capability's listed actions don't allow, and of a chain that holds no action. */
export const ACTIONS_ISSUE = { widens: "caveat_widens", holdsNothing: "holds_nothing" } as const;

/** The refusal of the capability `id`, one of whose caveats names `action`, which no action it lists allows. */
export const caveatWidensRefusal = (id: unknown, action: string): string =>
	`capability ${String(id)} has an ${ACTION_CAVEAT} that names ${action}, which no action the capability lists allows, and a caveat only narrows`;

/** The refusal of the capability `id`, whose chain holds no action. */
const holdsNothingRefusal = (id: unknown): string => `capability ${String(id)} holds no action: the actions it lists and the caveats of its chain allow none in common`;

/** Whether a document is a root capability, or is delegated from one. */
const isUnderRoot = ({ id, parentCapability: parent }: TDelegation): boolean =>
	(typeof id === "string" && id.startsWith(ZCAP_ROOT_PREFIX)) || (typeof parent === "string" && parent.startsWith(ZCAP_ROOT_PREFIX));

/**
 * Returns the listed actions of a delegation's zcap-LD document: its `allowedAction`, or what it inherits where it states none. These
 * are what zcap-LD compares by their exact text and what identifies a record. No decision reads them: `delegatedActions` returns
 * what a delegation holds. A document that lists none (`[]`) is refused. A document without `allowedAction` lists what its parent
 * lists, as zcap-LD reads it (`documentActions`): every action where its parent is the root, or a root itself, and otherwise the
 * actions of the parent document it carries. A document whose parent isn't the root and that doesn't carry its parent is refused.
 */
export function listedActions(delegation: TDelegation): TAction[] {
	const listed = delegation.allowedAction;
	if (listed !== undefined) {
		const parsed = AllowedActionsSchema.safeParse(Array.isArray(listed) ? listed : [listed]);
		if (parsed.success) return parsed.data;
		const { rel } = LinkRelations.ALLOWED_ACTION;
		throw unreadActions(
			rel,
			itemAt(parsed.error.issues, 0).code,
			`capability ${String(delegation.id)} has ${rel} ${JSON.stringify(listed)}, which isn't a list of one or more actions`,
		);
	}
	return isUnderRoot(delegation) ? [ActionSchema.parse(EVERY_ACTION)] : listedActions(carriedElse(delegation));
}

/** Returns the parent document a delegation that isn't delegated from a root carries. A document that doesn't carry it is refused, since
 *  what its chain allows can't be read from it. */
function carriedElse(delegation: TDelegation): TDelegation {
	const carried = carriedParentOf(delegation);
	if (carried !== undefined) return carried;
	const { rel } = LinkRelations.ALLOWED_ACTION;
	throw unreadActions(
		rel,
		"invalid_type",
		`capability ${String(delegation.id)} is delegated from ${String(delegation.parentCapability)}, which is neither the root nor included in its proof, so the actions its chain allows can't be determined`,
	);
}

/** Returns each `ActionCaveat` a delegation's document states. One that isn't a list of one or more actions is refused. */
export function actionCaveatsOf(delegation: TDelegation): TActionCaveat[] {
	// A document's list can hold any value, a null among them, so each entry is read as unknown.
	const stated: unknown[] = [delegation[ZCAP_CAVEAT] ?? []].flat();
	const ofActions = stated.filter((caveat) => typeof caveat === "object" && caveat !== null && "type" in caveat && caveat.type === ACTION_CAVEAT);
	return ofActions.map((caveat) => {
		const parsed = ActionCaveatSchema.safeParse(caveat);
		if (parsed.success) return parsed.data;
		throw unreadActions(
			ZCAP_CAVEAT,
			itemAt(parsed.error.issues, 0).code,
			`capability ${String(delegation.id)} has an ${ACTION_CAVEAT} ${JSON.stringify(caveat)}, which doesn't name one or more actions`,
		);
	});
}

/** Returns the actions `actions` and `bound` both allow: each of `actions` that `bound` allows, and each of `bound` that one of `actions`
 *  allows. */
// X-DECISION: two actions neither of which allows the other have nothing in common here, also where a third action would be allowed by
// both (a prefix that begins two read levels, and one read level). The result is then narrower than the exact one, and never wider.
export const actionsWithin = <A extends string>(actions: readonly A[], bound: readonly A[]): A[] => [
	...new Set(actions.flatMap((action) => (allowsAction(bound, action) ? [action] : bound.filter((held) => allowsAction(action, held))))),
];

/** The refusal of an invocation of `invoked`, which allows no action its capability's chain holds. */
export const invokedUnheldRefusal = (invoked: string): string => `the request invokes ${invoked}, and the capability it presents holds no action that ${invoked} allows`;

/** Returns the first of `actions` that no action of `allowing` allows, or undefined where each is allowed. */
const unallowed = (actions: readonly string[], allowing: readonly string[]): string | undefined => actions.find((action) => !allowsAction(allowing, action));

/** Returns the first action a caveat of `caveats` names that no action of `listed` allows, or undefined where each is allowed. */
const beyondListed = (listed: readonly string[], caveats: readonly TActionCaveat[]): string | undefined =>
	unallowed(
		caveats.flatMap(({ action }) => action),
		listed,
	);

/** Returns what `listed` holds within each of `caveats`. */
const withinCaveats = <A extends string>(listed: readonly A[], caveats: readonly { action: readonly A[] }[]): A[] =>
	caveats.reduce((held, { action }) => actionsWithin(held, action), [...listed]);

/** Returns the documents of the chain that ends at `delegation`, the one delegated from the root first, as each carries its parent. */
const carriedChain = (delegation: TDelegation): TDelegation[] => (isUnderRoot(delegation) ? [delegation] : [...carriedChain(carriedElse(delegation)), delegation]);

/**
 * Returns the held actions of a delegation: the actions it lists, bounded by each `ActionCaveat` of its chain. Every decision and every
 * view reads these, and they are the whole answer: no caller bounds them again. The chain is the one the document carries, read whole
 * also where the document lists its own actions, so a document whose parent isn't the root and that doesn't carry it is refused. A
 * caveat that names an action its capability's listed actions don't allow would widen, and a chain that holds no action allows
 * nothing, so each is refused.
 */
export function delegatedActions(delegation: TDelegation): TAction[] {
	return carriedChain(delegation).reduce<TAction[]>(
		(held, link) => {
			const [listed, caveats] = [listedActions(link), actionCaveatsOf(link)];
			const widens = beyondListed(listed, caveats);
			if (widens !== undefined) throw unreadActions(ZCAP_CAVEAT, ACTIONS_ISSUE.widens, caveatWidensRefusal(link.id, widens));
			const within = actionsWithin(withinCaveats(listed, caveats), held);
			if (within.length === 0) throw unreadActions(ZCAP_CAVEAT, ACTIONS_ISSUE.holdsNothing, holdsNothingRefusal(link.id));
			return within;
		},
		[ActionSchema.parse(EVERY_ACTION)],
	);
}

/** The type a deployment records a ZCAP-LD capability as, a root or a delegation. */
export const CAPABILITY_LABEL = "Capability";

/** What identifies a capability's record. A delegation is the content address of its parent, the key that signs it, its
 *  controller, its target, the actions it allows, its expiry and the nonce its proof states, which its signer states as its id
 *  before signing, since ZCAP-LD lets a delegation's signer state any absolute URI. The signature covers the nonce, and each
 *  signing states another, so two signings of the same terms are two delegations, each revoked apart. A root is identified by
 *  the id it states, which ZCAP-LD derives from its target (`urn:zcap:root:`). */
export const CAPABILITY_IDENTITY = [
	{ key: ["parentCapability", "delegator", "controller", "invocationTarget", "allowedAction", "expires", "nonce"] },
	{ named: "id", by: ITSELF },
] as const;

/** The octets of a delegation proof's nonce. */
const PROOF_NONCE_OCTETS = 16;

/** Returns a nonce for a delegation's proof options (Data Integrity 1.0 §2.1), random for each signing. */
export const newProofNonce = (): string => base64url(crypto.getRandomValues(new Uint8Array(PROOF_NONCE_OCTETS)));

/** The actions a delegation's document states: the actions it lists, `EVERY_ACTION` among them where its parent doesn't restrict an
 *  action, and the caveat that bounds them, where what it holds is less than it lists. A signer builds a document from both. */
export type TStatedActions = { allowedAction: string[]; actionCaveat: TActionCaveat[] };

/** The caveats of a delegation whose listed actions are what it holds. */
export const LISTED_ALONE: TActionCaveat[] = [];

/** Returns the actions a delegation's document states, each `ActionCaveat` with the actions it lists or inherits. */
export const statedActions = (delegation: TDelegation): TStatedActions => ({ allowedAction: listedActions(delegation), actionCaveat: actionCaveatsOf(delegation) });

/** Returns the fields of the zcap-LD document of a delegation that state its actions: `allowedAction`, or no such field where the
 *  listed actions include `EVERY_ACTION`, since zcap-LD narrows a delegation by the exact actions its parent lists and reads a listed
 *  `*` as an action's name; and `caveat`, which holds `caveats`, the other caveats the delegation states, and each `ActionCaveat`. The
 *  two fields are built together, so no signer writes the listed actions without the caveat that bounds them. */
// X-DECISION: a zcap-LD document states every action by leaving out `allowedAction`, as the specification and @digitalbazaar/zcap read
// it, so the owner's delegation of every action is written and verified without the field. Every type and record in this repository,
// and in an application built on it, states the actions; only the signed document leaves the field out, here and where
// `listedActions` reads a document.
export const documentActions = <C extends object>(
	{ allowedAction, actionCaveat }: TStatedActions,
	caveats: readonly C[],
): { allowedAction?: string[]; caveat: (C | TActionCaveat)[] } => ({
	...(allowedAction.includes(EVERY_ACTION) ? {} : { allowedAction: [...allowedAction] }),
	[ZCAP_CAVEAT]: [...caveats, ...actionCaveat],
});

/** Whether `delegation` states an expiry later than `now`. */
export const isUnexpired = ({ expires }: TDelegation, now: number): boolean => typeof expires === "string" && Date.parse(expires) > now;

/** Whether `target` is at or under `over`, the target a delegation states, as zcap-LD attenuates a target by its path. */
export const reachesTarget = (over: string | undefined, target: string): boolean => !!over && (target === over || target.startsWith(over.endsWith("/") ? over : `${over}/`));

/**
 * Returns the action a holder invokes under `delegation` for a call that requires `required` at `target`. The delegation
 * allows the call where its held actions allow `required`, `target` is at or under its `invocationTarget`, and its expiry is later
 * than `now`. zcap-LD matches an invocation on the actions a delegation lists, so the action used is one it lists and can differ
 * from `required`, and `required` itself under a delegation that doesn't restrict an action. Returns undefined where the delegation
 * doesn't allow the call.
 */
export function actionUnder(delegation: TDelegation, required: string, target: string, now: number): string | undefined {
	const over = typeof delegation.invocationTarget === "string" ? delegation.invocationTarget : undefined;
	if (!reachesTarget(over, target) || !isUnexpired(delegation, now)) return undefined;
	if (!allowsAction(delegatedActions(delegation), required)) return undefined;
	const listed = listedActions(delegation);
	// A document that states every action by leaving out the field applies to `required`; a listed action is the one the invocation names.
	if (delegation.allowedAction === undefined && listed.includes(ActionSchema.parse(EVERY_ACTION))) return required;
	return listed.find((action) => allowsAction(action, required));
}

/** How a call is signed: the delegation it presents, the action it invokes under it, and the first action the call requires that the delegation doesn't hold. */
export type TSignedUnder = { readonly delegation: TDelegation; readonly invoked: string; readonly lacks: TAction | undefined };

/** Returns how a holder of `delegations` signs a call of `step` at `target`: under the first that holds every action the call requires beside `without`, the actions that need no delegation, and otherwise
 *  under the first that allows the step's own action, whose refusal states what it lacks. Returns undefined where none allows that action. */
// C-DECISION: a call presents one delegation, so what several delegations hold is never joined: a page signs by this rule, and what a site offers the page is what this rule finds one delegation to allow.
export function signedUnder(delegations: readonly TDelegation[], step: TRequirements, target: string, now: number, without: readonly string[]): TSignedUnder | undefined {
	const allowing = delegations.flatMap((delegation): TSignedUnder[] => {
		const invoked = actionUnder(delegation, step.capability, target, now);
		return invoked === undefined ? [] : [{ delegation, invoked, lacks: lackedAction([...without, ...delegatedActions(delegation)], step) }];
	});
	return allowing.find(({ lacks }) => lacks === undefined) ?? allowing[0];
}

/** What a holder delegates to another key. `parent` is the held delegation it narrows, the stated actions are what the new delegation's
 *  document lists and the caveat that bounds them, and `expires` states when the new delegation ends. */
export type TNarrowing = TStatedActions & { parent: TDelegation; expires: string };

/** The refusal of a delegation that would allow `action`, which no delegation its signer holds allows with the rest: the action as
 *  the cause, and its request from a key that delegates it as the remedy. A delegation narrows its parent and never widens it. */
export type TWidening = { refused: Extract<TRefusalCause, { cause: typeof REFUSAL_CAUSE.lacksAction }>; remedy: TRemedy };
export const widening = (action: string): TWidening => ({ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: { do: "request", action } });

/** Returns whether `result` is the refusal of a delegation that would widen its parent. */
export const isWidening = <T extends object>(result: T | TWidening): result is TWidening => "refused" in result && "remedy" in result;

/** Returns the first of `actions` that `listed` doesn't list, as zcap-LD compares a delegation's actions with its parent's by their exact
 *  text, or undefined where it lists each. A list that includes `EVERY_ACTION` restricts no action. */
export const unlistedAction = (actions: readonly string[], listed: readonly string[]): string | undefined =>
	listed.includes(EVERY_ACTION) ? undefined : actions.find((action) => !listed.includes(action));

/** Returns the first action that a delegation stating `stated` would give beyond `parent`, or undefined where it narrows the parent:
 *  an action it lists that the parent doesn't list, as zcap-LD compares them, where the parent restricts an action; an action a caveat
 *  names that no action it lists allows; or an action it would hold that the parent's held actions don't allow. A holder so delegates
 *  a listed action onward only with the caveat that bounds it. */
export function widenedAction({ allowedAction, actionCaveat }: TStatedActions, parent: TDelegation): string | undefined {
	return (
		unlistedAction(allowedAction, listedActions(parent)) ??
		beyondListed(allowedAction, actionCaveat) ??
		unallowed(withinCaveats(allowedAction, actionCaveat), delegatedActions(parent))
	);
}

/** What a delegation narrowed of the capability it is delegated from, by the kinds of `EXCEEDS`: what that capability allows and what the delegation does. A
 *  kind the delegation passes on whole isn't stated. */
export type TAttenuation = { action?: { from: readonly string[]; to: readonly string[] }; target?: { from: string; to: string }; expires?: { from: string; to: string } };

/** Returns the permission of the capability that `delegation` is delegated from: its parent's as the document carries it, or, under the root, every action at the target
 *  the root's id states, without an end. */
const permissionOver = (delegation: TDelegation, parent: string): TPermission =>
	parent.startsWith(ZCAP_ROOT_PREFIX) ? { actions: [EVERY_ACTION], target: decodeURIComponent(parent.slice(ZCAP_ROOT_PREFIX.length)) } : permissionOf(carriedElse(delegation));

/** Returns what `delegation` narrowed of the capability it is delegated from, read from its document, which carries its parent. The actions are the held ones, so
 *  a caveat narrows them where the delegation lists what its parent lists. A root narrows nothing. */
export function attenuationOf(delegation: TDelegation): TAttenuation {
	const { parentCapability } = delegation;
	if (typeof parentCapability !== "string") return {};
	const [over, under] = [permissionOver(delegation, parentCapability), permissionOf(delegation)];
	const { target, expires } = under;
	const endsEarlier = expires !== undefined && (over.expires === undefined || Date.parse(expires) < Date.parse(over.expires));
	return {
		...(unallowed(over.actions, under.actions) === undefined ? {} : { action: { from: over.actions, to: under.actions } }),
		...(target === undefined || over.target === undefined || target === over.target ? {} : { target: { from: over.target, to: target } }),
		...(endsEarlier ? { expires: { from: over.expires ?? NEVER_EXPIRES, to: expires } } : {}),
	};
}

/**
 * Returns how a holder narrows what it holds for another key. It selects the first held delegation whose held actions allow every
 * action in `to.wanted` at the target at the time `to.now`. The new delegation lists the parent's action that allows each requested action,
 * since zcap-LD narrows a delegation by the exact actions its parent lists, and states an `ActionCaveat` of the requested actions where
 * one of them isn't itself an action it lists, so it holds the requested actions and nothing else its parent lists. The new delegation
 * ends at `to.expires`, or at the parent's expiry where that is earlier or `to` states none. Where every held delegation lacks one of the actions, returns
 * the refusal of the first requested action that no held delegation allows, or else of the first one the first held delegation lacks.
 */
export function narrowing(held: TDelegation[], to: { wanted: string[]; expires?: string; target: string; now: number }): TNarrowing | TWidening {
	const under = (parent: TDelegation) => to.wanted.map((action) => actionUnder(parent, action, to.target, to.now));
	for (const parent of held) {
		const listed = under(parent);
		if (listed.some((action) => action === undefined)) continue;
		const parentEnds = typeof parent.expires === "string" ? parent.expires : undefined;
		const expires = parentEnds !== undefined && (to.expires === undefined || Date.parse(parentEnds) < Date.parse(to.expires)) ? parentEnds : to.expires;
		if (expires === undefined) throw new Error(`a delegation from ${String(parent.id)}, which doesn't end, must state when it ends`);
		const allowedAction = [...new Set(listed as string[])];
		const actionCaveat = to.wanted.every((action) => allowedAction.includes(action))
			? LISTED_ALONE
			: [ActionCaveatSchema.parse({ type: ACTION_CAVEAT, action: [...new Set(to.wanted)] })];
		return { parent, allowedAction, actionCaveat, expires };
	}
	const unheld = to.wanted.find((action) => held.every((parent) => actionUnder(parent, action, to.target, to.now) === undefined));
	if (unheld !== undefined) return widening(unheld);
	// Each action is held, and no one held delegation allows them all.
	const lacked = to.wanted.find((_, at) => under(itemAt(held, 0))[at] === undefined);
	if (lacked === undefined) throw new Error(`a narrowing of ${to.wanted.join(", ")} found no held delegation, and every action is held`);
	return widening(lacked);
}

/** The actions on actuality's own authority. `delegate` permits stating and delegating the authority. `revoke` permits
 *  revoking a capability the authority delegated. `name` permits naming the sites that connect to this instance. `signRequest` permits signing a
 *  request to another host as the party that delegates it. */
export const AUTHORITY_CAPABILITIES = { delegate: "Authority:delegate", revoke: "Authority:revoke", name: "Authority:name", signRequest: "Authority:signRequest" } as const;
