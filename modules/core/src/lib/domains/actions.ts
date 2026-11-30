/**
 * Computes the action a step requires and whether the actions a caller holds allow it. Three callers import these
 * functions: the boundary that checks a call, the statement that narrows a delegation, and a page that selects the
 * delegation for signing a call. Each applies the same rules, so one of them can't allow an action another refuses. The
 * module doesn't import a node module, because a page imports it too.
 */
import * as z from "zod";
import { base64url } from "./content-address.js";
import { ACCESS_BROADEST_FIRST, Access, AccessLevelSchema, narrowerAccess, broadestOf, type AccessLevel, type TTypeLevels } from "./resources.js";
import type { TContractSentences, TStatedContract, TStepContract } from "../steps/domains/contract.js";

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
 *  level after a colon, such as `Read:public`, or a prefix that a trailing `*` ends, which allows every action it begins. */
const ACTION_GRAMMAR = /^(\*|[A-Za-z][\w.-]*(:[\w.-]*)?\*?)$/;

/** An action as a reader states it: what a caller holds or a step requires. A reference to an action takes one, so a step's
 *  method isn't taken for an action. An action a link, a call, a delegation or a step's declaration states is parsed with its
 *  grammar, and a refusal states the grammar's pattern; one this module builds is stated in that grammar. */
export const ActionSchema = z.string().regex(ACTION_GRAMMAR).brand<"Action">();
export type TAction = z.infer<typeof ActionSchema>;

/** A read action at an access level, distinct from non-read actions at the type level so read gates pass through `mayReadAt` and check audience confinement. */
export type TReadAction = TAction & z.BRAND<"ReadAction">;

/** The action a read at `level` requires. */
export const readAction = (level: AccessLevel): TReadAction => `${READ_PREFIX}${level}` as TReadAction;

/** The read action a reader holds to open a record, at the level the record states. */
export const recordReadAction = (record: { accessLevel: AccessLevel }): TReadAction => readAction(record.accessLevel);

/** The level a read action names, or undefined for any other action. */
function readLevelOf(action: string): AccessLevel | undefined {
	if (!action.startsWith(READ_PREFIX)) return undefined;
	const parsed = AccessLevelSchema.safeParse(action.slice(READ_PREFIX.length));
	return parsed.success ? parsed.data : undefined;
}

/** A contract as a step declares it, as its descriptor carries it or as a page's fixture states it, which states whether the step is a read. */
type TReadStated = { contract?: TStepContract | TContractSentences | TStatedContract };

/** The action a step requires, and what it reads.
 *  - `capability`: the action a caller must hold to run the step, where it differs from the step's own name. A group of
 *    steps declares one action, so a delegation can name them together.
 *  - `readsAt`: the level of the content the step reads. A gate refuses the step to a caller that doesn't hold a read at
 *    this level. A read step states it, or states the capability that gates it.
 *  - `contract`: whether the step is a read, which `isRead` returns. */
export type TStepReads = TReadStated & { capability?: string; readsAt?: AccessLevel };

/** Returns whether a step is a read: its contract states `read`, that the step reads and doesn't change a record. A step
 *  without a contract, or with a contract that doesn't state `read`, is a write. A read's call into a running instance from
 *  outside actuality runs it and doesn't record it: it doesn't leave a step record, an announcement, a usage count or a kept
 *  result. Reading actuality isn't a step of actuality, so an instance read for a year doesn't write a year of records of
 *  those reads. A feature runs it as it runs any other step. */
export const isRead = (step: TReadStated): boolean => step.contract?.read === true;

/** The action of a step by its own name, which a step that doesn't declare a capability and doesn't read requires. */
export const namedStepAction = (stepperName: string, stepName: string): TAction => `${stepperName}:${stepName}` as TAction;

/**
 * Returns the action a step requires. A step that declares a capability requires that action. A read without one requires a
 * read at its `readsAt` level. Any other step requires its own name, so a gate refuses a step that doesn't declare a
 * requirement to every caller that doesn't hold that name.
 */
export function requiredAction(stepperName: string, stepName: string, step: TStepReads): TAction {
	if (step.capability !== undefined) return ActionSchema.parse(step.capability);
	if (!isRead(step)) return namedStepAction(stepperName, stepName);
	if (step.readsAt === undefined) throw new Error(`${stepperName}.${stepName} reads and doesn't state readsAt or a capability. State readsAt as the level of its read.`);
	return readAction(step.readsAt);
}

/** The fields a gate or a listing reads from a step: the action the step requires, and its `readsAt` level where it states one. */
export type TCalled = { capability: TAction; readsAt?: AccessLevel };

/** Returns the actions `stated` names: one, several, or an empty list where a call doesn't state any. */
export const actionsOf = (stated: string | string[] | undefined): string[] => (stated === undefined ? [] : [stated].flat());

/** Returns the action a caller holding `held` lacks to call `step`. That is the step's required action, or else a read at
 *  the step's `readsAt` level. Returns undefined where the caller holds both. */
export function lackedAction(held: string | string[] | undefined, step: TCalled): TAction | undefined {
	if (!allowsAction(held, step.capability)) return step.capability;
	if (step.readsAt && !allowsAction(held, readAction(step.readsAt))) return readAction(step.readsAt);
	return undefined;
}

/** Returns whether a caller holding `held` may call `step`. It returns true where `lackedAction` returns undefined. A
 *  listing of a caller's steps calls this function, and so does a gate that reads only what a caller holds. The gate of a
 *  dispatched step calls `mayRun`. */
export function mayCall(held: string | string[] | undefined, step: TCalled): boolean {
	return lackedAction(held, step) === undefined;
}

/** Internal allowance matcher shared by `capabilityAllows`, `lackedAction`, `readCeilingOf`, and `mayReadAt`. */
function allowsAction(delegated: string | string[] | undefined, required: string): boolean {
	if (!delegated) return false;
	const asked = readLevelOf(required);
	return (Array.isArray(delegated) ? delegated : [delegated]).some((entry) => {
		if (entry === "*" || entry === required) return true;
		if (entry.endsWith("*")) return required.startsWith(entry.slice(0, -1));
		const held = readLevelOf(entry);
		return held !== undefined && asked !== undefined && narrowerAccess(held, asked) === asked;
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
 * Returns whether a caller holding `held` confined to `audience` may read a record at `level`. Combines the caller's read
 * ceiling check with audience confinement so non-store read paths check both together.
 */
export function mayReadAt(held: string | string[] | undefined, level: AccessLevel, audience: string | undefined, inAudience: () => boolean): boolean {
	return allowsAction(held, readAction(level)) && visibleInAudience(level, audience, inAudience);
}

/** Returns the broadest read level that a caller's actions allow, or undefined where it doesn't hold a read. */
export function readCeilingOf(delegated: string | string[] | undefined): AccessLevel | undefined {
	return ACCESS_BROADEST_FIRST.find((level) => allowsAction(delegated, readAction(level)));
}

/** The action that following actuality's events requires. It is a read at the narrowest level. Each event states the
 *  level of the content it reveals, and a follower receives the events its read level allows. */
export const FOLLOWS_THE_RUN = readAction(Access.public);

/** The action that reading actuality's artifacts requires. It is a private read. A capture records the pages that
 *  actuality's steps opened, and one of those pages can be a person's own page. */
export const READS_THE_RUNS_ARTIFACTS = readAction(Access.private);

/** The action that reading a served folder's files requires. It is a read at the narrowest level: a deployment serves a
 *  site to every browser by allowing it without a delegation. */
export const READS_A_SERVED_FOLDER = readAction(Access.public);

/** Returns the action that writing a record at `level` requires where `level` is more public than the writer's read
 *  level. Such a write exposes what the writer read to more readers. A caller holds it only by the action's name or by an
 *  entry ending in `*` that matches it. */
export const writeAction = (level: AccessLevel): string => `${WRITE_PREFIX}${level}`;

/** The bounds on a caller. `ceiling` is the broadest level it may read, and is undefined where a ceiling doesn't bound
 *  the caller. `held` is the actions it holds. `audience`, where it is stated, is the one audience, such as a group, whose private
 *  records the caller reads: a caller whose capability names an audience as its target reads the public and opened records within
 *  its ceiling and the private records posted in that audience alone. */
export type TAccessBound = { ceiling: AccessLevel | undefined; held: string | string[] | undefined; audience?: string };

/** Whether a record at `level`, which `inAudience` states is posted in the bound's audience, is visible to a caller confined to
 *  `audience`: a public or opened record is, and a private one where it is posted there. A caller without an audience reads its
 *  records by its ceiling alone. */
export const visibleInAudience = (level: AccessLevel | undefined, audience: string | undefined, inAudience: () => boolean): boolean =>
	audience === undefined || level !== Access.private || inAudience();

/** The audience of a call, as fields of a read scope, or the refusal of a call that two audiences confine. */
export type TNarrowedAudience = { audience?: string } | { refused: string };

/** Returns `audience` as the optional field of a call, a caller or a verdict. The field is absent when `audience` is undefined. */
export const audienceFields = (audience: string | undefined): { audience?: string } => (audience === undefined ? {} : { audience });

/** Returns the refusal of a confined write into the record `label` `id`, where it is a private record outside `audience` or a record the
 *  store doesn't hold. The refusal reads the same for both, so it doesn't reveal to a confined caller whether a record outside its audience
 *  exists (RFC 9110 §15.5.5). */
export const outsideAudience = (label: string, id: string, audience: string): string =>
	`${label} "${id}" isn't a record of ${audience}. A call confined to an audience writes into that audience's records and into records outside every other audience. Make the call without the audience, or write a record of ${audience}`;

/** Returns the refusal of a write that opens the private record `label` `id`, which an audience holds, at `level`. Every reader at
 *  `level` reads an opened or public record, whatever its audience, so opening a record of an audience is a write of its own. */
export const widenedInAudience = (label: string, id: string, level: AccessLevel): string =>
	`${label} "${id}" is a private record of an audience, and the write states ${level}. A reader at ${level} reads the record outside its audience. Remove the record's audience edge, then write it at ${level}`;

/** Returns the refusal of a removal of the record `label` `id` when a private record outside `audience` holds an edge to it. The
 *  refusal doesn't name that private record, because the caller doesn't read it. */
export const heldOutsideAudience = (label: string, id: string, audience: string): string =>
	`a private record outside ${audience} holds an edge to ${label} "${id}". A call confined to an audience removes a record only where each record that holds an edge to it is in that audience. Make the call without the audience`;

/** Whether `narrowed` is a refusal. */
export const audienceRefused = <T extends object>(narrowed: T | { refused: string }): narrowed is { refused: string } => "refused" in narrowed;

/** Returns the one audience that `audiences` state, such as a call's path, capability and envelope, as fields of a read scope. Returns
 *  a refusal when they state two. A call reads the private records of one audience at most. */
export function narrowedAudience(...audiences: ReadonlyArray<string | undefined>): TNarrowedAudience {
	const stated = [...new Set(audiences.filter((audience): audience is string => audience !== undefined))];
	const [audience, ...others] = stated;
	if (others.length > 0) return { refused: `the call is confined to ${stated.join(" and ")}. A call reads the private records of one audience. Make the call within one of them` };
	return audienceFields(audience);
}

/** Returns the level that bounds a read requesting `asked`. It is `asked` narrowed to the caller's ceiling. Every store
 *  bounds every read by this level, and returns a record where `withinAccess` holds for the record at this level. */
export function seenAt(asked: AccessLevel, ceiling: AccessLevel | undefined): AccessLevel {
	return ceiling ? narrowerAccess(asked, ceiling) : asked;
}

/**
 * Returns the level of a written record. Every store writes at this level. A record of a type that declares one level is
 * written at that level, and a write that states another level is refused. A record of a type that declares several levels
 * is written at the level it states where the type declares that level. Where it doesn't state one, it is written at the
 * narrower of the type's broadest level and the writer's ceiling, so a writer reads back what it wrote. A write that a
 * ceiling doesn't bound is actuality's own. A writer can copy what it read into what it writes, so a level more public than
 * its ceiling requires `writeAction` of that level: a writer that lacks the action is refused a stated level and a type's
 * single level, and receives its ceiling in place of a broadest level. A write that doesn't state a level of a type that
 * doesn't declare one is refused.
 */
export function writtenAt(stated: AccessLevel | undefined, declared: TTypeLevels | undefined, bound: TAccessBound): AccessLevel {
	if (stated !== undefined) {
		if (declared !== undefined && !declared.levels.includes(stated))
			throw new Error(
				`a record of ${declared.type} is written at ${stated}, and the type declares its records at ${declared.levels.join(", ")}. Write the record at a declared level, or declare ${stated} on the type.`,
			);
		return withinBound(stated, bound);
	}
	if (declared === undefined)
		throw new Error(
			"a write that doesn't state a level is refused, and the record's type doesn't declare one. State accessLevel on the record, or declare its type with accessLevel.",
		);
	const [only, ...others] = declared.levels;
	if (only !== undefined && others.length === 0) return withinBound(only, bound);
	const level = followedLevel(declared.levels, bound);
	if (declared.levels.includes(level)) return level;
	throw new Error(
		`a record of ${declared.type} that doesn't state a level is written at the writer's ceiling ${level}, which the type doesn't declare: it declares ${declared.levels.join(", ")}. State a declared level on the record.`,
	);
}

/** Returns the level a write takes where it follows its writer: the narrower of the broadest of `levels` and the writer's
 *  ceiling, or the ceiling where the writer doesn't hold the write action of that narrower level. */
function followedLevel(levels: readonly AccessLevel[], bound: TAccessBound): AccessLevel {
	const broadest = broadestOf(levels);
	const { ceiling } = bound;
	if (!ceiling) return broadest;
	const level = narrowerAccess(ceiling, broadest);
	return mayWriteAt(level, bound) ? level : ceiling;
}

/** Returns `level` where the writer may write at it, and otherwise throws with the write action it requires. */
function withinBound(level: AccessLevel, bound: TAccessBound): AccessLevel {
	if (mayWriteAt(level, bound)) return level;
	throw new Error(
		`writing at ${level} requires ${writeAction(level)}. The caller doesn't hold it and reads at ${String(bound.ceiling)}. Write at that level or a more private one, or hold the action.`,
	);
}

/** Returns whether `writtenAt` writes at every level a caller states. It does where a ceiling doesn't bound the caller, or
 *  where the caller holds the write action of each level more public than its ceiling. A store calls this before it reads
 *  the level of the record a write targets. */
export function writesAtEveryLevel(bound: TAccessBound): boolean {
	return ACCESS_BROADEST_FIRST.every((level) => mayWriteAt(level, bound));
}

function mayWriteAt(level: AccessLevel, { ceiling, held }: TAccessBound): boolean {
	return !ceiling || narrowerAccess(ceiling, level) === ceiling || capabilityAllows(held, writeAction(level));
}

/** Returns the write action of each of `levels` more public than `ceiling`, which a caller that reads at `ceiling` holds to
 *  write records at those levels. */
export const writeActionsAbove = (ceiling: AccessLevel, levels: readonly AccessLevel[]): string[] =>
	[...new Set(levels)].filter((level) => !mayWriteAt(level, { ceiling, held: undefined })).map(writeAction);

/** Returns the actions that reading at `ceiling` and writing records at each of `levels` require. They are the read, and
 *  the write action of each level more public than the ceiling. */
export const actionsToReadAndWrite = (ceiling: AccessLevel, levels: AccessLevel[]): string[] => [readAction(ceiling), ...writeActionsAbove(ceiling, levels)];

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

/** Returns the permission a delegation grants: the actions it allows, and its target and expiry where it states them. */
export function permissionOf(delegation: TDelegation): TPermission {
	const { invocationTarget: target, expires } = delegation;
	return { actions: delegatedActions(delegation), ...(typeof target === "string" ? { target } : {}), ...(typeof expires === "string" ? { expires } : {}) };
}

/** The entry that names every action. Actuality holds it, and a delegation that doesn't restrict an action allows it. */
export const EVERY_ACTION = "*";

/** Returns the actions a delegation allows. They are the actions it lists, or every action where it doesn't list one.
 *  zcap-LD writes a delegation that doesn't restrict an action without `allowedAction`. */
export function delegatedActions(delegation: { allowedAction?: unknown }): TAction[] {
	const listed = delegation.allowedAction;
	return z.array(ActionSchema).parse(listed === undefined ? [EVERY_ACTION] : (Array.isArray(listed) ? listed : [listed]).filter((action) => typeof action === "string"));
}

/** The type a deployment records a ZCAP-LD capability as, a root or a delegation. */
export const CAPABILITY_LABEL = "Capability";

/** What identifies a capability's record. A delegation is the content address of its parent, the key that signs it, its
 *  controller, its target, the actions it allows, its expiry and the nonce its proof states, which its signer states as its id
 *  before signing, since ZCAP-LD lets a delegation's signer state any absolute URI. The signature covers the nonce, and each
 *  signing states another, so two signings of the same terms are two delegations, each revoked apart. A root is identified by
 *  the id it states, which ZCAP-LD derives from its target (`urn:zcap:root:`). */
export const CAPABILITY_KEYS = [
	{ address: ["parentCapability", "delegator", "controller", "invocationTarget", "allowedAction", "expires", "nonce"] },
	{ inverseFunctional: "id" },
] as const;

/** The octets of a delegation proof's nonce. */
const PROOF_NONCE_OCTETS = 16;

/** Returns a nonce for a delegation's proof options (Data Integrity 1.0 §2.1), random for each signing. */
export const newProofNonce = (): string => base64url(crypto.getRandomValues(new Uint8Array(PROOF_NONCE_OCTETS)));

/** Returns the `allowedAction` that a delegation of `actions` lists. It is undefined where `actions` includes
 *  `EVERY_ACTION`, since zcap-LD narrows a delegation by the exact actions its parent lists and reads a listed `*` as an
 *  action's name. */
export function allowedActionFor(actions: string[]): string[] | undefined {
	return actions.includes(EVERY_ACTION) ? undefined : actions;
}

/**
 * Returns the action a holder invokes under `delegation` for a call that requires `required` at `target`. The delegation
 * allows the call where it lists an action that allows `required` or doesn't list an action, `target` is at or under its
 * `invocationTarget`, and its expiry is later than `now`. A delegation that lists actions is matched on those actions, so
 * the action used is one it names and can differ from `required`. Returns undefined where the delegation doesn't
 * allow the call.
 */
export function actionUnder(delegation: TDelegation, required: string, target: string, now = Date.now()): string | undefined {
	const over = typeof delegation.invocationTarget === "string" ? delegation.invocationTarget : undefined;
	const expires = typeof delegation.expires === "string" ? Date.parse(delegation.expires) : Number.NaN;
	if (!over || !(target === over || target.startsWith(over.endsWith("/") ? over : `${over}/`)) || !(expires > now)) return undefined;
	// A delegation that doesn't restrict an action applies to `required`.
	if (delegation.allowedAction === undefined) return required;
	return delegatedActions(delegation).find((action) => capabilityAllows(action, required));
}

/** What a holder delegates to another key. `parent` is the held delegation it narrows, `allowedAction` lists the new
 *  delegation's actions, and `expires` states when the new delegation ends. */
export type TNarrowing = { parent: TDelegation; allowedAction: string[] | undefined; expires: string };

/**
 * Returns how a holder narrows what it holds for another key. It selects the first held delegation that allows every
 * action in `to.wanted` at the target. The new delegation lists the parent's action that allows each requested action,
 * since zcap-LD narrows a delegation by the exact actions its parent lists. The new delegation ends at `to.expires`, or at
 * the parent's expiry where that is earlier. Returns undefined where every held delegation lacks one of the actions.
 */
export function narrowing(held: TDelegation[], to: { wanted: string[]; expires: string; target: string }): TNarrowing | undefined {
	for (const parent of held) {
		const listed = to.wanted.map((action) => actionUnder(parent, action, to.target));
		if (listed.some((action) => action === undefined)) continue;
		const parentEnds = typeof parent.expires === "string" ? parent.expires : undefined;
		const expires = parentEnds && Date.parse(parentEnds) < Date.parse(to.expires) ? parentEnds : to.expires;
		return { parent, allowedAction: allowedActionFor([...new Set(listed as string[])]), expires };
	}
	return undefined;
}

/** The actions on actuality's own authority. `delegate` permits stating and delegating the authority. `revoke` permits
 *  revoking a capability the authority delegated. `name` permits naming the sites that connect to this instance. */
export const AUTHORITY_CAPABILITIES = { delegate: "Authority:delegate", revoke: "Authority:revoke", name: "Authority:name" } as const;
