/**
 * Holds the record of the call in progress, for the duration of that call.
 *
 * A call's record states the action it names, the actions its caller holds, who the caller proved to be and what that
 * proof rests on, the delegation and the attributed agent, the read scope, the ask, the listing it is shown and the step in
 * flight. One AsyncLocalStorage store holds the record instead of `world.runtime`, for two reasons. The async chain scopes
 * the record to the dispatch that set it, so concurrent calls don't read each other's record. The store isn't a mutable
 * field that unrelated code can assign, so a step can't change its authorization by writing to the world. `runInCall` is
 * the one function that sets it, and `callerAt` and `nestedOf` derive the record of an outside caller and of a nested step.
 *
 * The step-stream-context module uses the same pattern for the streaming side-channel.
 *
 * This module doesn't defend against code in this process. Such code can import this module and call `runInCall` itself.
 * The capability check applies to callers that reach a step over a transport (RPC, MCP, a model's tool call). Those
 * callers can't execute code here. A stepper registered in the configuration already executes inside the process.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import * as z from "zod";
import { Access, AccessLevelSchema, narrowerAccess, narrowerCeiling, readMoreWidely, type AccessCeiling, type AccessLevel, VISIBILITIES, type Visibility } from "./resources.js";
import {
	AllowedActionsSchema,
	actionsOf,
	capabilityAllows,
	EVERY_ACTION,
	audienceFields,
	lackedAction,
	narrowedAudience,
	narrowedRecords,
	namesRecord,
	readAction,
	readCeilingOf,
	writtenAt,
	type TAccessBound,
	type TAction,
	type TWriteBound,
	type TRequirements,
	writeAction,
} from "./actions.js";
import type { TTypeLevels } from "./domain-topology.js";
import { QUALIFIER, type TQualifiedBy, type TRequirableQualifier } from "./qualifiers.js";
import { stepMethodName } from "../steps/domains/step-method.js";
import type { TAsOf } from "./value-schemas.js";
import { RestsOnChainSchema, RestsOnSchema, SignedRequestSchema, type TActingFor, type TRestsOn, type TSignedRequest } from "./authority-types.js";
import { isRefusal } from "./util.js";
import { VERDICT, type THaibunLogLevel } from "./protocol.js";
import { stepWrites, type TChange, type TStepWrites } from "../steps/domains/contract.js";
import { refusalError, CausedRefusal, PROVE_KEY, RefusedCall, REMEDY, requestRemedy, rpcRefusalSaid, type TRpcRefusal } from "../transport/domains/rpc-wire.js";
import { ACTOR_BY_CALLER } from "./index-view.js";
import type { TActorResolver } from "../steps/domains/stepper.js";
import { AssumedSetSchema, type TAssumedSet } from "./earl.js";
import { fieldRefusal, REFUSAL_CAUSE } from "./refusal-terms.js";
import { isReadable, readableBy, readsEveryRecord, recordsFields, type TNamedRecord, type TReaderLimit } from "./readable.js";
import { confinedToRecords, grantsWithin, type THeldDelegation, type THeldGrant, type THeldGrants } from "./held-delegations.js";
import { AccessQuery } from "./access-levels.js";
import { callTurnOf, CallTurnSchema, confirmingAll, ConfirmingSchema, turnOfAll, type TCallTurn, type TTurn } from "./turn.js";
import { isWebAddress } from "./web-address.js";
import { outsideReceiver, refuseTurnAbove, turnRefusal } from "../conversation/domains/egress-ceiling.js";
import { connectionOf } from "./egress.js";
import { namesHost } from "./read-hosts.js";
import { CAVEATED_ACTION, HOLDER_KIND, OpeningCaveatSchema, refusingCaveat, type TOpening, type TOpeningCaveat } from "./caveats.js";

/** The actions a call names: one, several, or undefined where the call doesn't state any. */
type TActions = string | string[] | undefined;
const ActionsSchema = z.union([z.string(), z.array(z.string())]).optional();

/** The grant `grant` names, a Note that grants a change request, which an invoked call carries out, and each action the step the granted
 *  proposal states requires, which the call runs. `confirmed` states that a person attests that change request. */
const InvokedBySchema = z.object({ grant: z.string().min(1), actions: AllowedActionsSchema, confirmed: z.boolean() }).strict();
export type TInvokedBy = z.infer<typeof InvokedBySchema>;

/** How a call was made. `direct` is a request signed by a key whose verified chain states a person's key as its holder, which the
 *  request-verification boundary alone states (`verifiedCallerAt`). `agent` is a call attributed to an agent, such as a model's turn,
 *  a call whose chain doesn't state a person as its holder, and a call whose boundary didn't verify its caller's signature. `instance` is actuality's own call. A call derived from another
 *  keeps its kind or narrows it to `agent`, and never states `direct` again. */
export const CALLER_KIND = { direct: "direct", agent: "agent", instance: "instance" } as const;
export type TCallerKind = (typeof CALLER_KIND)[keyof typeof CALLER_KIND];
/** The kind of a call derived from one of the kind `kind`, which isn't a request that a key signed. */
const undirected = (kind: TCallerKind): TCallerKind => (kind === CALLER_KIND.direct ? CALLER_KIND.agent : kind);

/** A step in flight: its path, the action it requires, which it acts as another party for (`actingParty`), the level its logs report at, the writes its contract allows, the outermost step of its call, and the
 *  agent its call is attributed to, which its record names where the step that dispatched it doesn't act for that agent too. A step that
 *  another step didn't dispatch is its own outermost step. `servedAt` is the origins of the instance that runs the step, where it serves any.
 *  `operatorRuns` is the hosts that the deployment states its operator runs (`operatorHosts`): those its `OPERATOR_HOSTS` lists and the host of each service address an option is set to.
 *  `argumentsAt` returns the level the step read the values its arguments name at, where they name any, and `withholds` whether the step read a value that its call isn't returned.
 *  `turns` is each model's turn the step opened, or a step above it opened before, which what the step writes from then on comes from (`turnTaken`). `ends` is the end of each period
 *  that the step, or a step beneath it, compared with the time of verification and that hadn't ended, as ISO times, of which its record states the earliest. */
export type TStepInFlight = {
	seqPath: string;
	action?: string;
	reportsAt: THaibunLogLevel | undefined;
	writes?: TStepWrites;
	/** States in the trace of the step's feature that the step did something outside the store that outlives the feature (`outlivedFeature`). */
	outlived?: () => void;
	outermost: string;
	attributedTo?: string;
	servedAt?: readonly string[];
	operatorRuns?: readonly string[];
	argumentsAt?: () => AccessLevel | undefined;
	withholds?: () => boolean;
	turns: TCallTurn[];
	ends: string[];
};
/** A step as its dispatch states it, before a call runs in it. */
type TDispatchedStep = Omit<TStepInFlight, "outermost" | "turns" | "ends">;

/** What a call reads. `ceiling` is the broadest level the call reads, and is undefined for the instance's own reads. A call whose
 *  caller doesn't hold a read action holds `refusal` in place of a ceiling. `from` is the list of held actions the scope was derived
 *  from, so a dispatch under the same list doesn't derive it again. `audience` is the one audience whose confidential records it reads,
 *  where its boundary names one. */
export type TReadScope = ({ ceiling: AccessCeiling | undefined } | { refusal: TRpcRefusal }) & { from?: string | string[] } & TConfinement;
/** What confines a scope's confidential reads: `audience`, the one audience whose confidential records it reads, `reads`, the types whose
 *  confidential records a component's delegation names (`componentTargetPath`), and `records`, the records that a delegation's target names (`namedByTarget`),
 *  which it reads with the records they own. */
type TConfinement = { audience?: string; reads?: readonly string[]; records?: readonly TNamedRecord[] };

/** Runs a call inside a context, and returns what the call returns. */
type TCallWrapper = <T>(within: () => Promise<T>) => Promise<T>;
/** Opens the context that a statement states around its statements, from the arguments the statement read, or throws the refusal of one that doesn't open. */
export type TEnclosing = () => Promise<TCallWrapper>;

/**
 * The record of one call.
 * - `capabilityAction` is the action the call names, and `held` the actions its caller holds. A step dispatched beneath another
 *   doesn't hold a capabilityAction, and runs under the held action that allows it. `outside` states that the caller is outside
 *   actuality.
 * - `principal` is who proved themselves at the boundary, and `restsOn` the capabilities on which its proof rests.
 * - `callerKind` states how the call was made (`CALLER_KIND`).
 * - `delegation` names the record of the delegation under which the call was made, and `attributedTo` the agent to which the
 *   call is attributed, such as the model whose turn made it. A call derived from it keeps the agent.
 * - `readScope` bounds what the call reads. `stated` holds the read scope of the statement a dispatch states.
 * - `turn` is the model's turn that makes the call, on this instance or on another one: what it opened at bounds what the call sends
 *   outside, and its agents derived what the call writes (`turnBound`). `ask` is the id of the question that turn replies to, where this instance holds it; `repliesTo` the
 *   question a caller outside actuality states its call replies to, as a reader runs a call its turn was refused, which the dispatch of the
 *   call's step refuses unless the caller's key wrote it; `askedIn` the question the work of a dispatched step replies to, which each
 *   step's record names without the call running in the turn; `shown` what a listing of steps shows, and `step` the step in flight, which for a write
 *   another instance sends to this instance's store is the record of that caller's writes here (`runDelegatedWrites`).
 */
const CallContextSchema = z
	.object({
		capabilityAction: ActionsSchema,
		held: ActionsSchema,
		callerKind: z.enum(CALLER_KIND),
		outside: z.literal(true).optional(),
		principal: z.string().optional(),
		restsOn: RestsOnSchema.optional(),
		delegation: RestsOnChainSchema.shape.delegation.optional(),
		attributedTo: z.string().optional(),
		readScope: z.custom<TReadScope>().optional(),
		stated: z.object({ scope: z.custom<TReadScope>().optional() }).optional(),
		/** The read scope of the author of a statement a qualifier narrows the reads of: each statement dispatched inside the qualifier reads its arguments in it. */
		argumentsScope: z.object({ scope: z.custom<TReadScope>().optional() }).optional(),
		/** What the qualifiers around the call state, each by its name (`QUALIFIER`): `asOf` the step or the time it reads at, `atAccess` the level it writes a record at where the write states none and the store
		 *  doesn't hold the record, `atStore` its store, `signingAs` the controller of the held key its requests to other hosts are signed with, and `bearing` the bearer token its HTTP requests send. Work that it
		 *  starts for later doesn't hold them. */
		qualified: z.custom<TQualifiedBy>().optional(),
		/** The level at which another instance read the values that the call's arguments hold, as the call's envelope states it. */
		argumentsAt: AccessLevelSchema.optional(),
		/** The time the `until` around the call ends at, in the clock's milliseconds, which a step that waits for an event waits until at most. */
		deadline: z.number().optional(),
		ask: z.string().optional(),
		turn: CallTurnSchema.optional(),
		repliesTo: z.string().optional(),
		askedIn: z.string().optional(),
		shown: ActionsSchema,
		step: z.custom<TStepInFlight>().optional(),
		/** The caveats of the capability the call rests on, each of which narrows what a step of the call opens (review C2). A call
		 *  without them isn't attenuated. */
		caveats: z.array(OpeningCaveatSchema).optional(),
		/** The grants the call holds beside each other, where its caller is an agent. Each step it dispatches runs under one of them (`underGrant`), whose actions `held` then states. */
		grants: z.custom<THeldGrants>().optional(),
		/** What bounds the reads of each step of a call that holds grants, before the grant it runs under bounds them too: the scope of the call and of the statements around the step. So a step reads under its own
		 *  grant and not also under that of the step above it. */
		grantScope: z.custom<TReadScope>().optional(),
		/** The action that the call's caller asks for, where none of its grants allows the step the call is for, which then holds no action. */
		lacks: z.string().optional(),
		/** Set within a read from outside, which isn't recorded as actuality's step. Each step it runs beneath it, such as a waypoint's
		 *  proof the read evaluates, is part of the read, so it isn't recorded or announced either, and its verdict is the same. */
		unrecorded: z.literal(true).optional(),
		/** Set within the read of a backup that stays on this computer, whose reads return the fields that have a meaning only here. */
		hostFields: z.literal(true).optional(),
		/** The assertion set whose hypothesis the call's reads of EARL assertions compose (`assuming {set}, {statements}`). A call that
		 *  states it holds read actions alone, isn't recorded, and the store refuses each write it makes. */
		assuming: AssumedSetSchema.optional(),
		/** The grant the call carries out, and the actions it granted, where the call is an invoked change request's (`runInvoked`). The
		 *  dispatch gate runs an action the quorum lists only in such a call, and only an action it granted. */
		invokedBy: InvokedBySchema.optional(),
		/** The actions the call takes only as the call of a granted change request that a person attests, as a statement around it states them (`runConfirming`). The call holds them here
		 *  alone, whether the statement is around its turn or inside it, and what leaves the call states them (`turnBound`, `callBounds`). */
		confirming: ConfirmingSchema.optional(),
		/** The signed request the call arrived as, which the request-verification boundary verified and states (`verifiedCallerAt`). An
		 *  attestation the call writes stores it as its proof. */
		signedRequest: SignedRequestSchema.optional(),
		/** Set where the call runs text that another party wrote, as a saved declaration's lines are (`runAnothersText`): the call holds what it may do and is nobody's own act, so nothing in it signs
		 *  as a party but under a delegation of the action, and no request of it is signed as this instance. A line that `holding only` narrows holds less too, and is its feature's own text, so its requests are
		 *  this instance's. */
		anothersText: z.literal(true).optional(),
		/** The actions with which this instance started the work, as its own and for later (`startedCall`). While the call holds that list, no statement narrowed the work (`isOwnWork`). */
		startedHolding: ActionsSchema,
		/** Set where the call proves a statement of this instance's own feature later (`laterCall`), so it names a party as the statement does (`isOwnStatement`). A ticker's or a hook's own work isn't one. */
		provesStatement: z.literal(true).optional(),
		/** Each statement that encloses the one in progress and opens a context for it, outermost first, which a later proof of the statement opens again (`laterCall`). */
		enclosing: z.custom<readonly TEnclosing[]>().optional(),
	})
	.strict();
export type TCallContext = z.infer<typeof CallContextSchema>;

const callStore = new AsyncLocalStorage<TCallContext>();

/** The call of actuality's own work outside every call, which a call derived from it starts from. */
const ACTUALITY_CALL: TCallContext = { callerKind: CALLER_KIND.instance };
/** The call in progress, or actuality's own call outside every call, for a call derived from it. */
export const callInForce = (): TCallContext => inCall() ?? ACTUALITY_CALL;

/** The level the call in progress writes its records at, where a combinator states it (`at {accessLevel}, {statement}`), or undefined
 *  where it doesn't. */
export const callWriteLevel = (): AccessLevel | undefined => inCall()?.qualified?.atAccess;

/** Whether the qualifier `name` is stated for `call`, by a statement that encloses it or by the envelope that carried it. */
export const callStates = (call: TCallContext | undefined, name: TRequirableQualifier): boolean => call?.qualified?.[name] !== undefined;

/** Returns `call` with what `stated` states, in place of what a qualifier further out states of the same name. */
export const qualifiedBy = (call: TCallContext, stated: TQualifiedBy): TCallContext => ({ ...call, qualified: { ...call.qualified, ...stated } });

/** Returns `context`, which a statement opened around its statements with `open`, as one that each call inside it states. */
export const enclosedBy =
	(open: TEnclosing, context: TCallWrapper): TCallWrapper =>
	(within) =>
		context(() => {
			const call = callInForce();
			return runInCall({ ...call, enclosing: [...(call.enclosing ?? []), open] }, within);
		});

/** Runs `within` inside each statement of `enclosing`, outermost first, whose contexts open now. */
async function runEnclosed<T>([open, ...inner]: readonly TEnclosing[], within: () => Promise<T>): Promise<T> {
	return open === undefined ? await within() : await enclosedBy(open, await open())(() => runEnclosed(inner, within));
}

// C-DECISION: what encloses a statement is opened again at each later proof, and not copied from the call, so every statement that opens a context encloses a later proof as it does the first, one that a stepper
// declares later too. A capability that lapsed, or a key that the call may no longer sign with, refuses the proof.
/** Returns the wrapper of each later proof of a statement of the call in force, such as one that repeats: a call of its own that holds `held` and what limits the call in force (`startedCall`), inside each statement that
 *  encloses it. The proof is part of the step in progress where it runs. */
export function laterCall(held: string[]): TCallWrapper {
	const starter = inCall();
	const started = startedCall(starter, held);
	const proves = isOwnStatement(starter) ? { provesStatement: true as const } : {};
	return (within) => runInCall({ ...started, ...proves, step: inCall()?.step }, () => runEnclosed(starter?.enclosing ?? [], within));
}

/** Returns the level a writer states on a record of `declared`'s type where the writer's input doesn't state one: the level the call
 *  writes at, where a combinator states it (`at access`), else the type's level within the writer's bound (`writtenAt`). */
export const callLevelOf = (declared: TTypeLevels): AccessLevel => writtenAt(callWriteLevel(), declared, writeBound());

/** Returns the level of a record of `declared`'s type that states the level the call in progress reads at, as a step's record and a standing query do, whatever level its arguments were read at. */
export const callReadLevelOf = (declared: TTypeLevels): AccessLevel => writtenAt(undefined, declared, { ...writeBound(), argumentsAt: undefined });

/** Returns the level up to which the call in force, which reads at `reads`, is returned a value: `reads`, or unrestricted where its caller doesn't hold a read action or the call names the confidential records it reads. */
// X-DECISION: the step of a caller without a read is recorded at confidential, since nothing states who else may read it, and that level isn't one the caller reads. A call that names records reads at confidential through
// a store alone, which returns it those records and what they own. Each is returned unrestricted values, those whose action its caller holds, and the records it names.
export function returnedLevel<L extends AccessLevel>(reads: L): L | typeof Access.unrestricted {
	const scope = inCall()?.readScope;
	return (scope !== undefined && "refusal" in scope) || callConfinement().records !== undefined ? Access.unrestricted : reads;
}

/** The named store targeted by `at store {store}, {statement}`, or undefined when using the default store. */
export const callStoreName = (): string | undefined => inCall()?.qualified?.atStore;

/** Runs `within` with `world.shared.getStore()` resolving to the named store `name`. */
export function runAtStore<T>(name: string | undefined, within: () => T): T {
	if (name === undefined) return within();
	const call = inCall();
	if (call === undefined) throw new Error(`a step at the store ${name} was started outside a call, so no caller's actions limit it. Run it inside a call`);
	return runInCall(qualifiedBy(call, { atStore: name }), within);
}

/** The bearer token that `bearing {token}, {statement}` states for the call in progress, which a step sends with each HTTP request it makes, or undefined where none encloses it. */
export const callBearer = (): string | undefined => inCall()?.qualified?.bearing;

/** Runs `within` with each HTTP request its steps make sending `token` as a bearer token (RFC 6750). */
export const runBearing = <T>(token: string, within: () => T): T => runInCall(qualifiedBy(callInForce(), { bearing: token }), within);

/** Runs `within` with `level` as the level its call writes at, where a combinator or a call's envelope states one; outside that, in the
 *  call in force. A writer whose input doesn't state a record's level states this level (`callLevelOf`), within the type's levels and
 *  the caller's write bound. */
export function runWritingAt<T>(level: AccessLevel | undefined, within: () => T): T {
	if (level === undefined) return within();
	const call = inCall();
	if (call === undefined) throw new Error(`a write at ${level} was started outside a call, so no caller's actions limit it. Run it inside a call`);
	return runInCall(qualifiedBy(call, { atAccess: level }), within);
}

/** The levels a call's envelope states: the level the caller reads at, the level a combinator around the call states for its writes, and the level at
 *  which the caller read the values it sends. */
export type TEnvelopeLevels = { readingAt?: Visibility | undefined; writingAt?: AccessLevel | undefined; argumentsAt?: AccessLevel | undefined };

/** Runs `within` as the call in progress at the levels its envelope states. `argumentsAt` is a limit and not a stated level: what the call records or
 *  derives from its arguments, and states no level for, is read by no more readers than the arguments are. */
export const runAtLevels = <T>({ readingAt, writingAt, argumentsAt }: TEnvelopeLevels, within: () => Promise<T>): Promise<T> =>
	runInCall({ ...callInForce(), argumentsAt }, () => runReadingAt(readingAt, () => runWritingAt(writingAt, within)));

/** Returns the level at which the values that the arguments of the step in flight name were read, by the step or by the instance that sent its
 *  call, or undefined where they name none. */
export const callArgumentsAt = (): AccessLevel | undefined => {
	const call = inCall();
	return call?.step?.argumentsAt?.() ?? call?.argumentsAt;
};

/** Runs `within` with `deadline` as the time its call's waits end at, or the call's own where that is sooner; outside a call, as it is. */
export function runBefore<T>(deadline: number | undefined, within: () => T): T {
	const call = inCall();
	if (deadline === undefined || call === undefined) return within();
	return runInCall({ ...call, deadline: Math.min(deadline, call.deadline ?? deadline) }, within);
}

/** The time the `until` around the call in force ends at, or undefined where none encloses it. */
export const callDeadline = (): number | undefined => inCall()?.deadline;

/** Runs `within` as the call `call` states. */
export function runInCall<T>(call: TCallContext, within: () => T): T {
	return callStore.run(call, within);
}

/** Returns the record of the call in progress, or undefined outside a call, where the code doesn't hold an action or read records. */
export function inCall(): TCallContext | undefined {
	return callStore.getStore();
}

/** The refusal of a read of records in a call whose caller doesn't hold a read action. Its remedy requests the narrowest read
 *  action from a key that delegates it. */
const WITHOUT_READ: TRpcRefusal = {
	error: "reading records requires a read action, and the caller isn't allowed any",
	remedy: { do: "request", action: readAction(Access.unrestricted) },
	verdict: VERDICT.unknown,
};
/** The message of the refusal of a read without a read action: its cause, then its remedy in words. */
export const WITHOUT_READ_REFUSAL = rpcRefusalSaid(WITHOUT_READ);

/** Returns the read scope at the broadest read that `held` allows, narrowed by `scope`. A scope derived from `held` itself is
 *  returned as it is, so a dispatch under the same list doesn't derive it again. Where `held` doesn't hold a read action, the
 *  scope refuses each read of records. A scope that refuses each read keeps its refusal. Every scope keeps the audience of `scope`,
 *  so a caller without a read action still writes within its audience. */
// X-DECISION: a scope that names records reads them at confidential, whatever the read that `held` states, since a list of actions states what is held over the instance (`confinedToRecords`). A step
// beneath the call, or a statement that holds fewer actions, reads them too while it holds a read, and `reading at` leaves them out.
function heldScope(scope: TReadScope | undefined, held: TActions): TReadScope {
	if (scope !== undefined && held !== undefined && scope.from === held) return scope;
	const ceiling = readCeilingOf(held);
	if (ceiling === undefined) return { refusal: WITHOUT_READ, from: held, ...confinementOf(scope) };
	if (scope !== undefined && "refusal" in scope) return scope;
	const reads = scope?.records === undefined ? ceiling : scope.records.length === 0 ? Access.unrestricted : Access.confidential;
	return { ceiling: narrowerCeiling(scope?.ceiling, reads), from: held, ...confinementOf(scope) };
}

/** Returns `call` holding `held` alone, with each of its grants holding what the grant and `held` both allow, so a statement that holds fewer actions narrows every grant a step beneath it may run under. */
const holding = (call: TCallContext, held: TActions): TCallContext => ({
	...call,
	capabilityAction: held,
	held,
	...(call.grants === undefined ? {} : { grants: grantsWithin(call.grants, actionsOf(held)) }),
});

/** The functions of this module that set or widen what a call holds, reads or writes, or restore a call: its authority, the writes
 *  its step's contract allows, the scope of its statement, its turn, its attribution and the step at which it reads actuality, and the one that
 *  admits a connection which its turn doesn't bound. A repository's
 *  callPrimitives rule lists the files that import each, which are the boundaries of a call. A function that only narrows a call, such
 *  as runReadingAt and runNested, is imported by any file. */
export const CALL_PRIMITIVES = [
	"runInCall",
	"callerAt",
	"startedCall",
	"runAuthorizedWith",
	"runAnothersText",
	"readerAt",
	"runReadingAsTheInstance",
	"recordingTheCall",
	"runUnrecorded",
	"runAsPart",
	"runReadingHostFields",
	"runReadingEveryTypeAt",
	"runWritingIn",
	"writingAsCycle",
	"runDelegatedWrites",
	"runAsTaken",
	"readingAsStated",
	"resumingCall",
	"runAttributedTo",
	"runAsOf",
	"runAsOfTime",
	"runInTurn",
	"runAsInstance",
	"holdingGrants",
	"runAssuming",
	"runInvoked",
	"verifiedCallerAt",
	"admitNamedConnection",
	"mountedStore",
] as const;
export type TCallPrimitive = (typeof CALL_PRIMITIVES)[number];

/** The audience a scope confines its reads to, as the fields of a scope that keeps it. */
const audienceOf = (scope: TReadScope | undefined): { audience?: string } => audienceFields(scope?.audience);
/** The audience and the types a scope confines its confidential reads to, as the fields of a scope that keeps them. */
const confinementOf = (scope: TReadScope | undefined): TConfinement => ({
	...audienceOf(scope),
	...(scope?.reads === undefined ? {} : { reads: scope.reads }),
	...(scope?.records === undefined ? {} : { records: scope.records }),
});
/** Whether a scope states something that confines its confidential reads. */
const isConfined = (scope: TConfinement | undefined): boolean => scope?.audience !== undefined || scope?.reads !== undefined || scope?.records !== undefined;

/** Who a boundary states a call is: the actions it holds, the actions its request presented where they are narrower, as a
 *  transport's caller states them, the principal it acts as, the capabilities on which that principal's proof rests, and the
 *  audience whose confidential records it reads, where the boundary serves the calls of one audience. */
export type TBoundaryCaller = {
	held: string[];
	capabilityAction?: string[];
	principal: string | undefined;
	restsOn?: TRestsOn;
	/** The model's turn that made the call, where a turn on another instance or a page a turn acted on made it. */
	turn?: TTurn;
	/** The actions that a person confirms before the call takes them, where a statement on another instance states them. A caller holds itself to them alone, so its proof doesn't cover them. */
	confirming?: TTurn["confirming"];
	/** The question the call states it replies to, which the dispatch of its step checks that the caller's key wrote. */
	repliesTo?: string;
	caveats?: TOpeningCaveat[];
	/** The signed request the boundary verified, which only `verifiedCallerAt` states on the call. */
	signedRequest?: TSignedRequest;
} & TConfinement;

/**
 * Returns the record of the caller a boundary states, in place of the record of the code that reached the boundary: it
 * invokes what its request presented, or what it holds where the caller doesn't state that, acts as its principal outside any
 * step under the delegation its proof presents, and reads at the broadest read it holds, or is refused each read of records
 * where it doesn't hold a read. The boundary didn't verify the caller's own signature, so the call is `agent`. A server's
 * request reaches its handler in the async context in which the server began listening, so each boundary and route runs
 * under this record to hold what it states rather than what that step held.
 */
export const callerAt = (caller: TBoundaryCaller): TCallContext => boundaryCall(caller, CALLER_KIND.agent);

/**
 * Returns the record of the caller a request-verification boundary states from a verified request's proof, as `callerAt` does, and
 * states it `direct` where the caller proved a key whose verified chain states a person's key as its holder (`chainHolder`). Every
 * other caller is `agent`: one whose chain states a software agent or doesn't state a holder, and one without a verified chain. It is
 * the one function that states a `direct` call, and the callPrimitives rule lists the boundaries that import it.
 */
export function verifiedCallerAt(caller: TBoundaryCaller): TCallContext {
	const { principal, restsOn, signedRequest } = caller;
	const direct = principal !== undefined && restsOn?.holder === HOLDER_KIND.person;
	const call = boundaryCall(caller, direct ? CALLER_KIND.direct : CALLER_KIND.agent);
	return signedRequest === undefined ? call : { ...call, signedRequest: SignedRequestSchema.parse(signedRequest) };
}

/** The signed request the call in force arrived as, which the request-verification boundary verified, or undefined where the call didn't
 *  arrive as one. */
export const callSignedRequest = (): TSignedRequest | undefined => inCall()?.signedRequest;

const MOUNTED: unique symbol = Symbol("a mounted store");
/** Whose act a request to another host is, which the code that sends the request states: this instance's own store, where it is mounted from that host and holds the caller to what it may read and write
 *  (`mountedStore`), a caller from outside, whose delegation to a key of this instance the request presents, or the call in progress itself, which `signer` names a held key for where a statement does. A
 *  model's turn is the agent's act, whoever asked for the turn: it is signed only with a key whose party delegated that to `agent`, and only under
 *  a delegation that the other host itself made to the key, since a caller there delegated its own calls alone. */
export type TRequestFor =
	| { readonly [MOUNTED]: true }
	| { readonly delegator: string }
	| { readonly signer: string | undefined }
	| { readonly agent: string; readonly signer: string | undefined };

/** The act of a store that this instance mounts from another host. The callPrimitives rule lists the files that mount one, and nothing else makes this value. */
export const mountedStore = (): TRequestFor => ({ [MOUNTED]: true });

/** The refusal of a step on another host for a call that is unsigned and so proves no caller's key, which says to sign the call. */
export const UNSIGNED_OUTSIDE_CALL_REFUSAL =
	"a step on another host can run for a caller only when the caller has delegated to this instance, and this call isn't signed, so no caller's key is proven. Sign the call";

/** The refusal of a request that saved lines send to another host where this instance runs them, which says how to name who signs it. */
export const ANOTHERS_REQUEST_REFUSAL =
	"a saved line's request to another host isn't signed as this instance, since whoever saved the line wrote it. Run the saved waypoint within `signing as` the party whose key signs the request, or state the line in the feature";

/** The remedy of a request that no `signing as` surrounds: the step that names who signs it. */
const SIGNING_AS = { do: REMEDY.call, step: stepMethodName(QUALIFIER.signingAs.stepper, QUALIFIER.signingAs.step) } as const;

/** The act of the call in progress, for a request that it sends: the agent's whose turn it is, the key that a statement named, whose party the call was found to act as (`runSigningAs`), the caller from
 *  outside whose call it is, or this instance's own, a statement that holds fewer actions among it, whose steps each require their action here first. Throws for a caller from outside that didn't prove a key, since it can't have delegated to a key of this instance. */
export function requestInCall(): TRequestFor {
	const call = inCall();
	const agent = attributedAgentOf(call);
	if (agent !== undefined) return { agent, signer: call?.qualified?.signingAs };
	if (call?.qualified?.signingAs !== undefined) return { signer: call.qualified.signingAs };
	if (call?.outside !== true) {
		if (isAnothersText(call)) throw new RefusedCall({ error: ANOTHERS_REQUEST_REFUSAL, remedy: SIGNING_AS, verdict: VERDICT.unknown });
		return { signer: undefined };
	}
	if (call.principal === undefined) throw new RefusedCall({ error: UNSIGNED_OUTSIDE_CALL_REFUSAL, remedy: PROVE_KEY, verdict: VERDICT.unknown });
	return { delegator: call.principal };
}

/** The record of the caller `caller` a boundary states, made as `callerKind` states. */
function boundaryCall(caller: TBoundaryCaller, callerKind: TCallerKind): TCallContext {
	const { held, principal, restsOn, turn, confirming, repliesTo, caveats } = caller;
	const confinement = confinementOf({ ceiling: undefined, ...caller });
	return CallContextSchema.parse({
		capabilityAction: caller.capabilityAction ?? held,
		held,
		callerKind,
		outside: true,
		...(principal === undefined ? {} : { principal }),
		...(turn === undefined ? {} : { turn: callTurnOf(turn) }),
		...confirmingAll({ confirming }, turn),
		...(repliesTo === undefined ? {} : { repliesTo }),
		...(caveats === undefined ? {} : { caveats }),
		...(restsOn === undefined ? {} : { restsOn, delegation: restsOn.delegation }),
		readScope: heldScope(isConfined(confinement) ? { ceiling: undefined, ...confinement } : undefined, held),
	});
}

/**
 * Returns the call that work `starter` started runs in later, such as a ticker's tick. It holds `held` alone and everything that limits `starter`: who called and the delegation the call rests on, the
 * agent it is attributed to, the model's turn, the caveats, the actions that a person confirms, and what confines its reads. It is outside where `starter` is, or where a caller proved a key.
 */
// C-DECISION: the fields left out are named, and every other is kept, so a limit that a call gains later holds the work left for later too. Those left out state one moment of `starter`: the step, its
// statement and its arguments' scope, the question it replies to, the times it reads at and waits until, and what it chose or was granted for that statement alone.
export function startedCall(starter: TCallContext | undefined, held: string[]): TCallContext {
	const {
		step: _step,
		stated: _stated,
		argumentsScope: _argumentsScope,
		shown: _shown,
		ask: _ask,
		askedIn: _askedIn,
		repliesTo: _repliesTo,
		deadline: _deadline,
		signedRequest: _signedRequest,
		invokedBy: _invokedBy,
		unrecorded: _unrecorded,
		hostFields: _hostFields,
		startedHolding: _startedHolding,
		enclosing: _enclosing,
		qualified: _qualified,
		provesStatement: _provesStatement,
		...kept
	} = starter ?? ACTUALITY_CALL;
	return {
		...holding(kept, held),
		callerKind: undirected(kept.callerKind),
		...(kept.principal === undefined ? {} : { outside: true }),
		...(isOwnWork(starter) ? { startedHolding: held } : {}),
		readScope: heldScope(kept.readScope, held),
	};
}

/** Returns the turns that the step in progress of `call` opened, or none inside one of them, whose own model alone writes there. */
function turnsBeside(call: TCallContext | undefined): readonly TCallTurn[] {
	const opened = call?.step?.turns ?? [];
	return call?.turn !== undefined && opened.includes(call.turn) ? [] : opened;
}

/** Returns `call` inside the step `step`: each write, log and record of the call names that step, and the outermost step of
 *  the call stays the first step the call ran. */
export function inStep(call: TCallContext | undefined, step: TDispatchedStep): TCallContext {
	return { ...(call ?? ACTUALITY_CALL), step: { ...step, turns: [...turnsBeside(call)], ends: [], outermost: call?.step?.outermost ?? step.seqPath } };
}

/**
 * Returns the record of the work of a step dispatched under `call`, inside `step` where the work is a step's. The work doesn't
 * state a capabilityAction, since a caller didn't name it: a step it dispatches runs under the held action that allows it, within
 * the chain the caller presented. The read scope in force is the statement's scope, and the work reads at the broadest read its
 * caller holds. The work keeps the call's kind and the agent the call is attributed to, so a write beneath an agent's call is the agent's.
 * It replies to the question the call states, since a step is dispatched only where the caller may reply to it.
 */
export function nestedOf(call: TCallContext | undefined, step?: TDispatchedStep): TCallContext {
	const { capabilityAction: _presented, repliesTo, ...within } = call ?? ACTUALITY_CALL;
	const nested = {
		...within,
		...(repliesTo === undefined ? {} : { askedIn: repliesTo }),
		stated: call?.argumentsScope ?? { scope: call?.readScope },
		readScope: heldScope(call?.readScope, call?.held),
	};
	return step === undefined ? nested : inStep(nested, step);
}

/** Returns whether `call` is the work beneath a step rather than the step a caller named. `nestedOf` drops its capabilityAction,
 *  so the record states which it is, whether or not the work runs inside a step. */
export const isNested = (call: TCallContext | undefined): boolean => call?.capabilityAction === undefined;

/**
 * Returns the action `call` lacks to run `step`, or undefined where it may run it. It is the one gate of a dispatched step.
 * The step a call names is checked against the call's capabilityAction, which is ZCAP-LD's check of an invocation, and
 * against each other action it requires among the actions held (`actionsRequired`). A step dispatched beneath another is checked
 * against the actions held alone, so the chain the caller presented bounds every nested step, and the instance's own authority doesn't. The scope the call
 * reads in is compared last (`unreadIn`), as a statement or the audience of a capability narrows it below what the caller holds.
 */
export function mayRun(call: TCallContext | undefined, step: TRequirements): string | undefined {
	if (call?.lacks !== undefined) return call.lacks;
	if (!isNested(call) && !capabilityAllows(call?.capabilityAction, step.capability)) return step.capability;
	return lackedAction(call?.held, step) ?? unreadIn(call, step);
}

/** Returns the read action that `call` lacks, by the scope that bounds its reads, for what `step` reads, or undefined where its scope reaches it. What the instance itself holds has a level and no
 *  audience, so a scope confined to an audience or to types reaches it at the levels that every reader within its ceiling reads. The store confines the records the step reads. */
export function unreadIn(call: TCallContext | undefined, { readsAt, readsRecordsAt }: TRequirements): TAction | undefined {
	const scope = call?.readScope;
	if (scope === undefined) return undefined;
	// A scope that names records reads those alone, so a step that reads confidential records of the whole store is past it.
	const reaches = (level: AccessLevel, within: TConfinement): boolean =>
		"ceiling" in scope && isReadable(readableBy({ ceiling: scope.ceiling, ...within }, AccessQuery.all), { level }, () => false);
	if (readsAt !== undefined && !reaches(readsAt, confinementOf(scope))) return readAction(readsAt);
	return readsRecordsAt !== undefined && !reaches(readsRecordsAt, recordsFields(scope.records)) ? readAction(readsRecordsAt) : undefined;
}

/** Returns whether `call` is actuality acting as itself: an outside caller isn't present and the call holds every action. */
export const actsAsItself = (call: TCallContext | undefined): boolean => call?.outside !== true && capabilityAllows(call?.held, EVERY_ACTION);

/** Whether `call` is this instance's own work: no caller from outside, no agent, no change request and no narrowed statement started it. A granted request's arguments are its writer's. Work that the instance left for later holds the actions that it needs alone, and
 *  is still its own. */
export const isOwnWork = (call: TCallContext | undefined): boolean =>
	call === undefined ||
	(!isAnothersText(call) &&
		call.invokedBy === undefined &&
		(actsAsItself(call) || (call.outside !== true && call.startedHolding !== undefined && call.startedHolding === call.held)));

/** Whether `call` is a statement of this instance's own feature. */
// C-DECISION: a feature's author names the party in a statement. In a ticker, a hook or a route the DID comes from data that a caller may have written, so work outside a statement is this
// instance's own identity alone, and takes another party from a record.
export const isOwnStatement = (call: TCallContext | undefined): boolean =>
	isOwnWork(call) && call?.step !== undefined && (call.startedHolding === undefined || call.provesStatement === true);

/**
 * Runs `within` with `capability` as the authorization of every step it dispatches in this process. `capability` is both
 * what the call invokes and what it holds. A delegation holder invokes the held action that allows each step, so what
 * it may invoke and what it holds are one list. Actuality's own feature and a statement that narrows what it holds are
 * such holders.
 */
export function runAuthorizedWith<T>(capability: TActions, within: () => Promise<T>): Promise<T> {
	return runInCall(holding(callInForce(), capability), within);
}

/** Runs `within`, text that another party wrote, holding `held` alone, those of the actions recorded for the text that the call in force holds. Its arguments are its writer's, so they are read as widely as `held` reads. */
export function runAnothersText<T>(held: string[], within: () => Promise<T>): Promise<T> {
	const { argumentsScope: _author, ...call } = callInForce();
	return runInCall({ ...holding(call, held), anothersText: true, readScope: heldScope(call.readScope, held) }, within);
}

/** Returns a read action at each level whose records the call in force reads whole. A call that an audience or a list of types confines reads the records that every reader does, since an action states neither. */
export function readsHeld(): TAction[] {
	const scope = inCall()?.readScope;
	if (scope !== undefined && "refusal" in scope) return [];
	const reads = readableBy(accessBound(), AccessQuery.all);
	return VISIBILITIES.filter((level) => isReadable(reads, { level }, () => false)).map(readAction);
}

/** Returns each write action that the call in force holds. A call writes at the level it reads at without one (`mayWriteAt`), so that one isn't among them where the call lacks it. */
export const writeActionsHeld = (): string[] => VISIBILITIES.map(writeAction).filter((action) => capabilityAllows(inCall()?.held, action));

/** The authority that actuality's own features hold. Actuality acts for the instance itself, so a step that its features
 *  state is the instance's own act. A statement that narrows the authority for part of a feature states the narrower one. */
export const RUN_AUTHORITY = [EVERY_ACTION];

/** Runs `within` as the instance's own act, in a call of its own that holds `RUN_AUTHORITY`, apart from the call in progress. A supervisor
 *  writes the records of a run it started this way, since the records state what the run did, not what the caller that started it may do. */
export function runAsInstance<T>(within: () => T): T {
	return runInCall({ capabilityAction: RUN_AUTHORITY, held: RUN_AUTHORITY, callerKind: CALLER_KIND.instance }, within);
}

/** Returns what a listing of steps shows the calling step. That is what the caller it acts for holds, else what its own
 *  caller holds. */
export function shownTo(): TActions {
	const call = inCall();
	return call?.shown ?? call?.held;
}

/** Returns the principal of an authority act. It returns the root where actuality acts as itself: an outside caller isn't
 *  present and the call holds every action. Else it returns the key the caller proved, with the person the key's delegation rests on.
 *  That key acts only within its delegation. Else it returns undefined. */
export function actingFor(): TActingFor | undefined {
	const call = inCall();
	if (actsAsItself(call)) return { root: true };
	if (!call?.principal) return undefined;
	return { root: false, controller: call.principal, ...(call.restsOn?.holder === HOLDER_KIND.person ? { person: call.restsOn.person } : {}) };
}

// A narrowed feature line is recorded as the instance's, and authority checks, such as recording a delegation, presenting a capability or
// removing another's record, use `actingFor`, which holds the instance's authority to a call that holds every action.
/** Returns whom a write of the call is attributed to: `actingFor`, and else the instance for actuality's own call that a statement
 *  narrowed (`holding only`), which states no principal and isn't outside, since a narrowed call is still the instance's act. */
export function attributedFor(): TActingFor | undefined {
	const call = inCall();
	return actingFor() ?? (call !== undefined && call.outside !== true ? { root: true } : undefined);
}

/** The refusal of narrowing a principal's acting outside a call in progress, which says to run it inside a call. */
export const actingOutsideCallRefusal = (principal: string): string =>
	`acting for ${principal} is possible only inside a call in progress, because it narrows what that call may do. Run it inside a call`;

/** Runs `within` acting for `principal`, outside actuality's own call, holding what the call holds: a removal the store attributes then
 *  admits only `principal`'s records, as a federated Undo removes only its sender's reaction. It narrows what the call may do. What it writes is
 *  automatic, whoever made the call, since `principal` didn't sign it, so it doesn't restate a claim that a person corrected. */
export function runActingFor<T>(principal: string, within: () => T): T {
	const call = inCall();
	if (call === undefined) throw new Error(actingOutsideCallRefusal(principal));
	return runInCall({ ...call, outside: true, principal, callerKind: undirected(call.callerKind) }, within);
}

/** Returns `call` with the writes its step's contract allows replaced by `writes`, as a step's call states them once its arguments
 *  are read. A call outside a step stays as it is. */
export const writingIn = (call: TCallContext, writes: TStepWrites): TCallContext => (call.step === undefined ? call : { ...call, step: { ...call.step, writes } });

/** Runs `within`, a cycle of `stepperName` that writes as its own act beside the step in flight, with the writes `changes` lists in place
 *  of the writes the step's contract allows, so the store checks what the cycle writes against the cycle's own list, apart from a
 *  contract that doesn't name the cycle's records. Outside a call, it runs as it is. */
export function writingAsCycle<T>(stepperName: string, changes: readonly TChange[], within: () => T): T {
	const call = inCall();
	if (call === undefined) return within();
	const writes = stepWrites({ contract: { changes: [...changes] } }, stepperName, () => undefined);
	if (writes === undefined) throw new Error(`${stepperName} must list the changes its cycle writes, so the store can check them`);
	return runWritingIn(writes, within);
}

/** Runs `within` without the audience, the types and the named records that confine the call in progress. `within` writes actuality's record of the call, such as
 *  the step's record and the facts of its products. The instance writes that record, so what confines the caller's reads doesn't bound it. */
export function recordingTheCall<T>(within: () => T): T {
	const call = inCall();
	const scope = call?.readScope;
	if (call === undefined || scope === undefined || !isConfined(scope)) return within();
	const { audience: _audience, reads: _reads, records: _records, ...unconfined } = scope;
	return runInCall({ ...call, readScope: unconfined }, within);
}

/** Returns the writes the contract of the step in progress allows: the step this call is part of, or the step of another
 *  instance whose store call this is. Undefined outside a step, and for a step on the contracts baseline. */
export const writesInFlight = (): TStepWrites | undefined => inCall()?.step?.writes;

/** States that the step in flight did something outside the store that outlives its feature, which the feature's trace then states. What does such an act in some calls of a step alone, such as making
 *  a key at a place that holds none, calls it where the act is done; a step that does one in every call states its Action type (`outlivesFeature`). Outside a step it states nothing. */
export const outlivedFeature = (): void => inCall()?.step?.outlived?.();

/**
 * Runs `within` at the broadest level `ceiling` allows, narrowed by the ceiling in force.
 *
 * An opt-in ceiling would leave each read that omitted it unbounded. The boundary that receives a call sets the caller's
 * ceiling once. That ceiling bounds every read inside the call, whichever level the read states, as `readableBy` decides. A
 * call inside a boundary therefore doesn't read above the boundary's ceiling. A model turn that reads at its context's resolved level is such a call. A scope set
 * inside a call whose caller doesn't hold a read action keeps that call's refusal.
 */
export function runReadingAt<T>(ceiling: Visibility | undefined, within: () => Promise<T>): Promise<T> {
	const call = callInForce();
	const narrowed = (scope: TReadScope | undefined): TReadScope =>
		scope !== undefined && "refusal" in scope ? scope : { ceiling: narrowerCeiling(scope?.ceiling, ceiling), from: scope?.from, ...confinementOf(scope) };
	return runInCall({ ...call, readScope: narrowed(call.readScope), ...(call.grants === undefined ? {} : { grantScope: narrowed(call.grantScope) }) }, within);
}

/**
 * Runs a check a store makes of a write it was given, reading at `ceiling` as `runReadingAt` does, of the caller's audience, and of
 * every type: the types a component's delegation names confine what the component reads, and the check decides whether the store
 * writes the record, so a type the delegation leaves out can't stop the check or be read past it.
 */
export function runReadingEveryTypeAt<T>(ceiling: Visibility, within: () => Promise<T>): Promise<T> {
	const call = inCall();
	const scope = call?.readScope;
	if (scope === undefined || "refusal" in scope || scope.reads === undefined) return runReadingAt(ceiling, within);
	const { reads: _reads, ...unconfined } = scope;
	return runInCall({ ...callInForce(), readScope: unconfined }, () => runReadingAt(ceiling, within));
}

/** Returns the ceiling in force, or undefined where a ceiling doesn't bound the caller. A line of actuality's own
 *  features isn't bounded by a ceiling. Throws the scope's refusal where the caller doesn't hold a read action. */
export function readingAt(): AccessCeiling | undefined {
	const scope = inCall()?.readScope;
	if (scope === undefined) return undefined;
	if ("refusal" in scope) throw new RefusedCall(scope.refusal);
	return scope.ceiling;
}

/** Runs the statement `within` with its steps' reads bounded to `ceiling`, as `runReadingAt` bounds them, and its arguments read in the
 *  scope its author wrote it in: the scope in force here, or the one an enclosing statement of this kind kept. A statement's arguments are
 *  its author's, so the bound narrows what its steps read and not what the author already reads. */
export function runStatementReadingAt<T>(ceiling: Visibility, within: () => Promise<T>): Promise<T> {
	const call = callInForce();
	return runInCall({ ...call, argumentsScope: call.argumentsScope ?? { scope: call.readScope } }, () => runReadingAt(ceiling, within));
}

/** Returns the limit of the call in progress: its ceiling, or the one that reaches every level for actuality's own work, which a ceiling doesn't
 *  bound. Throws the scope's refusal where the caller doesn't hold a read action. */
export const readCeiling = (): AccessCeiling => readCeilingWithin(undefined);

/** Returns the limit of what a typed value of the call, such as a question, reads where it states a level of its own: the narrower of the call's
 *  limit and `stated`. A stated level narrows and doesn't widen, and an absent one leaves the call's limit. */
export const readCeilingWithin = (stated: Visibility | undefined): AccessCeiling => narrowerCeiling(narrowerCeiling(readingAt(), stated), Access.confidential);

/** Returns the level of what the call in progress may have read where a typed value of the call states a level of its own: the narrower
 *  of the call's ceiling and `stated`. Throws outside a call, as `readLevel` does. */
export function readLevelWithin(stated: Visibility | undefined): AccessCeiling {
	const level = readLevel();
	return stated === undefined ? level : narrowerAccess(level, stated);
}

/** Returns the level of what the call in progress may have read: the call's ceiling. Throws outside a call, since the
 *  instance's own work reads without a ceiling and doesn't state a level. */
export function readLevel(): AccessCeiling {
	const ceiling = readingAt();
	if (ceiling === undefined) throw new Error("readLevel returns the read level of a call, and this code runs outside one. Run it inside dispatchStep or runReadingAt.");
	return ceiling;
}

/** Runs `within` in the read scope of the dispatched statement, so `within` reads the statement's arguments in that scope.
 *  A statement's arguments are its author's, so they are read in the author's scope, and the step reads in its own. Outside
 *  a dispatch it runs `within` in the scope in force. */
export function readingAsStated<T>(within: () => Promise<T>): Promise<T> {
	const call = inCall();
	return call?.stated === undefined ? within() : runInCall({ ...call, readScope: call.stated.scope }, within);
}

/** Returns what confines the confidential reads of the call in progress: its audience, and the types its component's delegation names, as fields of
 *  the envelope to another instance. */
export const callConfinement = (): TConfinement => confinementOf(inCall()?.readScope);

/** Returns the bound of the call in progress: its ceiling, what its caller holds, and the audience it reads, where its scope names one.
 *  Throws the scope's refusal where the caller doesn't hold a read action. */
export function accessBound(): TAccessBound {
	const call = inCall();
	return { ceiling: readingAt(), held: call?.held, ...confinementOf(call?.readScope) };
}

/** Whether the call in progress reads records. A caller that doesn't hold a read action reads none, and a read it makes is refused. */
export function callReadsRecords(): boolean {
	const scope = inCall()?.readScope;
	return !(scope !== undefined && "refusal" in scope);
}

/** Whether the call in progress reads every record of the store, so that a record it doesn't read isn't held. */
export function callReadsEveryRecord(): boolean {
	return callReadsRecords() && readsEveryRecord(readableBy(accessBound(), AccessQuery.all));
}

/** Returns the model's turn the call in progress runs in, opened here or on the instance that sent the call, and undefined outside a
 *  turn. The model writes each argument of its calls from what the turn reads, so what the turn opened at bounds what a call of the turn sends
 *  outside, whatever level, actions or audience a qualifier around the call narrows it to, and its agents derived what the call writes. It states the actions
 *  that a person confirms before the call takes them, so a page that the call acts on is held to them. */
export const turnBound = (): TTurn | undefined => {
	const call = inCall();
	return call?.turn === undefined ? undefined : { ...call.turn, ...confirmingAll(call) };
};

/** What bounds the call in force wherever its work goes: its turn, and the actions that a statement around it states a person confirms, as the fields of an
 *  envelope that carries them to another instance. */
export const callBounds = (): Pick<TCallContext, "turn" | "confirming"> => {
	const call = inCall();
	return { ...(call?.turn === undefined ? {} : { turn: call.turn }), ...confirmingAll(call) };
};

// C-DECISION: a step holds what a turn it opened returned from the turn's opening on, so what it writes from then on is of the turn, as an ask's answer is. What it wrote before, as the
// question, isn't. A step beside it or above it that reads the answer later isn't in the turn, since a line that a person wrote states what that step writes.
/** Returns the model's turn that what the call in progress writes comes from: the turn the call runs in, and each turn its step, or a step above it, opened. Undefined where a model took no part. */
export function turnTaken(call: TCallContext | undefined = inCall()): TCallTurn | undefined {
	return turnOfAll([call?.turn, ...turnsBeside(call)]);
}

/** Runs `within`, a write that comes from the turns the step that ran in `call` took part in, as a call of those turns. */
export function runAsTaken<T>(call: TCallContext | undefined, within: () => T): T {
	const turn = turnTaken(call);
	return turn === undefined ? within() : runInCall({ ...callInForce(), turn }, within);
}

/** Returns the bound of the writes and events of the call in progress: the call's ceiling, what its caller holds, whether it reads records, and
 *  what confines its confidential reads, with the level its arguments were read at where the call itself doesn't read that level. The call writes into confidential records of its audience only. A caller that doesn't hold a read action hasn't
 *  read a record, so a ceiling doesn't bound its writes, and the level its arguments were read at does, since its statement's author or the instance that sent the call read them. Its write is gated by the
 *  write's own action, and `writtenAt` writes it at the level it states or its type declares. */
// C-DECISION: `reading at` narrows what a step reads and states no level to write at, and the step still reads its arguments as its author does. So what the step writes and states no level for, a record
// or an event, is at least as confidential as those arguments, and a line that writes a confidential value at a wider level states that level (`at access`).
export function writeBound(): TWriteBound {
	const { readScope: scope, held, step } = { ...inCall() };
	const refused = scope !== undefined && "refusal" in scope;
	const ceiling = refused ? undefined : scope?.ceiling;
	const readAt = callArgumentsAt();
	const argumentsAt = refused || (ceiling !== undefined && readAt !== undefined && readMoreWidely(ceiling, readAt)) ? readAt : undefined;
	return { ceiling, held, readsRecords: !refused, argumentsAt, ...(step?.withholds?.() === true ? { withholds: true } : {}), ...confinementOf(scope) };
}

/** Returns `call` as it is made under a presented capability: it holds the actions `held` that the capability allows, its reads are also confined to the `audience` and the `records` the capability
 *  states, and its openings are also bounded by the capability's `caveats`. Returns a refusal when the call already has another audience or names none of those records. A capability presented inside a
 *  call reaches at most as far as the call, so the call's caveats and the capability's each apply. */
export function confinedCall(call: TCallContext | undefined, { held, audience, records, caveats }: THeldDelegation): TCallContext | { refused: string } {
	const narrowed = narrowedAudience(call?.readScope?.audience, audience);
	if (isRefusal(narrowed)) return narrowed;
	const named = narrowedRecords(call?.readScope?.records, records);
	if (isRefusal(named)) return named;
	const own = confinedToRecords({ held, ...recordsFields(records) }, named.records);
	if (isRefusal(own)) return own;
	const scope = call?.readScope;
	const { grants: _grants, grantScope: _grantScope, ...kept } = call ?? ACTUALITY_CALL;
	const confined = { ...kept, capabilityAction: own.held, held: own.held, ...(caveats === undefined ? {} : { caveats: [...(call?.caveats ?? []), ...caveats] }) };
	return narrowed.audience === undefined && own.records === undefined
		? confined
		: { ...confined, readScope: { ...(scope === undefined ? { ceiling: undefined } : scope), ...narrowed, ...recordsFields(own.records) } };
}

/** Returns `scope` naming `records` as the confidential records it reads, in place of any it names, or leaving them unconfined where `records` is undefined. */
function readingRecords(scope: TReadScope | undefined, records: readonly TNamedRecord[] | undefined): TReadScope {
	const { records: _named, ...rest } = scope ?? { ceiling: undefined };
	return { ...rest, ...recordsFields(records) };
}

/** Returns `call`, whose caller is an agent, holding `grants` beside each other and nothing else. What it does outside a step, such as a read of what a step returned, holds the reads of those over the instance. `reads`, where it
 *  is stated, is the confidential records that the steps read by name now, in place of those that the call states: each is the agent's own conversation or one that a grant names. */
// X-DECISION: a grant made while a turn runs can name a record that the turn's call didn't state as it began. Its chain shows that the person who signed it reads that record, so the turn reads it from its next call.
export function holdingGrants(call: TCallContext, grants: THeldGrants, reads?: { records?: readonly TNamedRecord[] }): TCallContext {
	const ceiling = readCeilingOf(grants.grants.flatMap(({ held, records }) => (records === undefined ? held : [])));
	const held = ceiling === undefined ? [] : [readAction(ceiling)];
	const grantScope = reads === undefined ? call.readScope : readingRecords(call.readScope, reads.records);
	const caveats = call.caveats === undefined ? {} : { caveats: call.caveats };
	return { ...call, capabilityAction: held, held, readScope: heldScope(grantScope, held), grants: { ...grants, ...caveats }, ...(grantScope === undefined ? {} : { grantScope }) };
}

/** Returns `call`, which holds grants, as a step of it runs under `grant`: with the actions, the caveats, the reads and the records of that grant alone, or with no action where none allows the step. Its grants stay beside it, for
 *  the steps beneath. A grant over the instance leaves the confidential records that the call names as they are. */
export function underGrant(call: TCallContext, grant: THeldGrant | { lacks: TAction }): TCallContext | { refused: string } {
	const { caveats: _caveats, delegation: _delegation, lacks: _lacks, readScope: _readScope, grants, grantScope, ...kept } = call;
	const asked = { ...kept, ...(grants?.caveats === undefined ? {} : { caveats: grants.caveats }), ...(grantScope === undefined ? {} : { readScope: grantScope }) };
	const confined = confinedCall(asked, "lacks" in grant ? { held: [] } : { ...grant, ...recordsFields(grant.records ?? grantScope?.records) });
	if (isRefusal(confined)) return confined;
	return {
		...confined,
		readScope: heldScope(confined.readScope, confined.held),
		...(grants === undefined ? {} : { grants }),
		...(grantScope === undefined ? {} : { grantScope }),
		...("lacks" in grant ? { lacks: grant.lacks } : { delegation: grant.delegation }),
	};
}

/** Returns the read action that no grant gives `call`, which holds grants, for the step `step`: the step reads past what bounds every grant of the call, such as the records that it reads by name. Returns undefined where a
 *  grant could give it. */
export const unreadUnderAnyGrant = (call: TCallContext | undefined, step: TRequirements): TAction | undefined =>
	call?.grants === undefined || call.grantScope === undefined ? undefined : unreadIn({ ...call, readScope: heldScope(call.grantScope, [readAction(Access.confidential)]) }, step);

/** Returns each action that `call`, or else the call in force, holds: under any of its grants, where it holds them. */
export const actionsHeld = (call = inCall()): string[] => {
	return call?.grants === undefined ? actionsOf(call?.held) : [...new Set(call.grants.grants.flatMap(({ held }) => held))];
};

/** A request as a server receives it: it holds an empty list of actions, acts as an unnamed principal outside any step, and
 *  is refused each read of records. Node serves a request in the async context in which its server began listening, so a
 *  request would otherwise hold what the step that started the server held. A route states what it holds: a boundary that
 *  verifies the request's proof runs as that caller, a route that reads unrestricted records states an unrestricted read, and a route
 *  that writes acts through a declared step. */
export const REQUEST_CALL = callerAt({ held: [], principal: undefined });
/** Returns `REQUEST_CALL` within `turn`, the model's turn that the request states, held to the actions that the turn states a person confirms. */
export const requestCallIn = (turn: TTurn): TCallContext => ({ ...REQUEST_CALL, turn: callTurnOf(turn), ...confirmingAll(turn) });

/** Whether the call in progress is a request that hasn't proved who sent it: a caller outside actuality that states neither a key nor the
 *  delegation it rests on, outside every step. C-DECISION: anyone who reaches the port can send such a request, so what one logs is a line
 *  on the console, cut to a bounded length, and isn't a record: a sender without a key would otherwise add records to the store. */
export function inUnprovedRequest(): boolean {
	const call = inCall();
	return call?.outside === true && call.principal === undefined && call.restsOn === undefined && call.step === undefined;
}

/** Returns the record of a caller that holds a read at `level` alone: a route that serves a document readers at that level may
 *  read, such as a DID document or a status list, states its read this way. */
export const readerAt = (level: Visibility): TCallContext => callerAt({ held: [readAction(level)], principal: undefined });

/**
 * Runs `within` as the instance itself, without the ceiling or the audience of the call that contains it. The authority's own
 * operations call it, to verify a chain a caller presents, return the delegations of a key, and delegate, invoke or revoke for a
 * caller that holds the action each act requires. A boundary whose rule bounds what a caller receives calls it too, such as the Note
 * a reader is served. Each reads the instance's records and returns the verdict, the act's result, or what its rule gives the caller.
 * The callPrimitives rule lists each file that calls it.
 */
export function runReadingAsTheInstance<T>(within: () => Promise<T>): Promise<T> {
	return runInCall({ ...callInForce(), readScope: { ceiling: undefined } }, within);
}

/** The agent `call` is attributed to, such as the model whose turn made it, which every call derived from it keeps; undefined for a call
 *  that isn't attributed to an agent. */
export const attributedAgentOf = (call: TCallContext | undefined): string | undefined => call?.attributedTo;

/** Whether the text that `call` runs is another party's than the one that the call is made as: a model's, in a turn, or that of whoever saved the lines (`runAnothersText`). */
export const isAnothersText = (call: TCallContext | undefined): boolean => attributedAgentOf(call) !== undefined || call?.anothersText === true;

/** The agent the step in flight acts for: the one its call is attributed to, or undefined for a step that isn't attributed to an agent. */
export const stepAttributedTo = (): string | undefined => attributedAgentOf(inCall());

/** How the call in force was made, and the agent it is attributed to, which an EARL assertion's mode reads (`assertionAttribution`).
 *  Actuality's own work outside every call is the instance's. */
export type TCallAttribution = { readonly callerKind: TCallerKind; readonly agent: string | undefined };
export const callAttribution = (call: TCallContext | undefined): TCallAttribution => ({ callerKind: (call ?? ACTUALITY_CALL).callerKind, agent: attributedAgentOf(call) });

/** Returns `call` attributed to the agent `agent`, as `agent`, where it doesn't already state an agent: an agent once stated stays. It states no grant that `call` carries out, since the quorum approved
 *  that call's arguments and the agent writes its own. */
export const attributedCall = (call: TCallContext | undefined, agent: string): TCallContext => {
	const { invokedBy: _granted, ...within } = call ?? ACTUALITY_CALL;
	return { ...within, callerKind: CALLER_KIND.agent, attributedTo: within.attributedTo ?? agent };
};

/** Runs `within` as the work beneath the call in progress, which holds less than its caller and never more (`nestedOf`). */
export function runNested<T>(within: () => T): T {
	return runInCall(nestedOf(inCall()), within);
}

/** Returns a runner that runs work in the call in progress now, as it is, such as the work a proof performs for a line it began
 *  earlier. Outside a call, the runner runs the work as it is. */
export function resumingCall(): <T>(within: () => T) => T {
	const call = inCall();
	return (within) => (call === undefined ? within() : runInCall(call, within));
}

/** Runs `within` outside the step in progress, in the call in force, as a call whose steps actuality doesn't record, such as a read that
 *  a report makes of what a view shows. A step it calls is its own outermost step rather than one nested beneath. */
export function runUnrecorded<T>(within: () => T): T {
	return runInCall({ ...callInForce(), step: undefined, unrecorded: true }, within);
}

/** Runs `within` as part of the step in progress, whose record states what its steps write: actuality doesn't record those steps, such as the statements a ticker
 *  proves at each tick, whose work has one record. */
export function runAsPart<T>(within: () => T): T {
	return runInCall({ ...callInForce(), unrecorded: true }, within);
}

/** Runs `within`, whose reads return the fields that have a meaning only on this computer (`isHostOnly`), as a backup kept on it holds them. The
 *  step that writes the backup requires the read of the host's files of its caller. */
export function runReadingHostFields<T>(within: () => T): T {
	return runInCall({ ...callInForce(), hostFields: true }, within);
}

/** Whether the reads of the call in progress return the fields that have a meaning only on this computer. */
export const readsHostFields = (): boolean => inCall()?.hostFields === true;

/** Runs `within` attributed to the agent `agent`, as `agent`, so each step it calls records that agent, where the call in force doesn't
 *  already state one (`attributedCall`). The agent isn't the call's principal, which only a boundary sets. */
export function runAttributedTo<T>(agent: string, within: () => T): T {
	return runInCall(attributedCall(inCall(), agent), within);
}

/** Runs `within` as of the step of actuality `asOf`, so each read of actuality at a step reads it at that step. */
export function runAsOf<T>(asOf: Exclude<TAsOf, string>, within: () => T): T {
	return runInCall(qualifiedBy(callInForce(), { asOf }), within);
}

/** Returns the call in force as a caller that holds the actions `held` alone, at the caller's ceiling. */
const holdingAlone = (held: readonly string[]): TCallContext => {
	const actions = [...held];
	return { ...holding(callInForce(), actions), readScope: heldScope(inCall()?.readScope, actions) };
};

/** Runs `within` as of the time `asOf`, an ISO time, so each comparison with the time of verification compares with it, as a caller that holds the actions `held` alone: those its
 *  statements read through, so a caller that states a time doesn't write by it. */
export function runAsOfTime<T>(asOf: string, held: readonly string[], within: () => T): T {
	return runInCall(qualifiedBy(holdingAlone(held), { asOf }), within);
}

/** The field of a call's record that states the hypothesis, and the placeholders of `assuming {set}, {statements}`, which a refusal
 *  under it names. */
export const ASSUMING_FIELD = "assuming";
export const ASSUMING_PLACEHOLDER = { set: "set", statements: "statements" } as const;
/** Why a call under a hypothesis is refused: an `assuming` inside it, and a write it makes. */
export const ASSUMING_ISSUE = { nested: "nested", writes: "writes" } as const;

/** The assertion set whose hypothesis the call in progress reads under, or undefined outside `assuming`. */
export const callAssuming = (): TAssumedSet | undefined => inCall()?.assuming;

/** The refusal of a hypothesis stated inside a call that already states one: the inner `assuming` doesn't replace
 *  the outer, so the statements are read under one set. */
export const nestedAssumingRefusal = (outer: TAssumedSet): CausedRefusal =>
	refusalError(
		fieldRefusal(ASSUMING_FIELD, ASSUMING_ISSUE.nested),
		`the call is already inside an assuming over the assertion set ${outer.set.id}, and an assuming can't be nested inside another. Use one assuming whose set has every member`,
	);

/** The refusal of a write of `label` `id` the call makes under the hypothesis `assuming`: a hypothesis writes no record, so its remedy
 *  states the write outside `assuming`. */
export const assumedWriteRefusal = (assuming: TAssumedSet, label: string, id: string | undefined): CausedRefusal =>
	new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: ASSUMING_FIELD, issue: ASSUMING_ISSUE.writes },
		{ do: REMEDY.edit, field: ASSUMING_PLACEHOLDER.statements },
		`a write of ${label}${id === undefined ? "" : ` "${id}"`} was attempted inside an assuming over the assertion set ${assuming.set.id}, and nothing can be written under a hypothesis. Move the write outside assuming`,
	);

// X-DECISION: a call under a hypothesis isn't recorded and writes nothing, so the hypothesis leaves no record but the Note that cites it.
/**
 * Runs `within` under the hypothesis `assuming`, as a caller that holds the actions `held` alone: the read actions and the actions of the
 * combinators and the waypoints its statements read through. Each read of EARL assertions the call makes composes the set, the call
 * keeps the caller's principal and audience at the caller's ceiling, its steps aren't recorded, and the store refuses each write it makes.
 * Refuses a call that already states a hypothesis (`nestedAssumingRefusal`).
 */
export function runAssuming<T>(assuming: TAssumedSet, held: readonly string[], within: () => T): T {
	const call = inCall();
	if (call?.assuming !== undefined) throw nestedAssumingRefusal(call.assuming);
	return runInCall({ ...holdingAlone(held), assuming, unrecorded: true }, within);
}

/** The grant the call in progress carries out and the actions it granted, or undefined outside an invoked change request's call. */
export const callInvokedBy = (): TInvokedBy | undefined => inCall()?.invokedBy;

/**
 * Runs `within` as the call of the granted change request `invokedBy` names, which runs each granted action the quorum lists as an
 * action that runs only as an invoked call, and no other action it lists. The server code that read the grant, its
 * quorum and its reading states it: no boundary, combinator or caller's input does, and the callPrimitives rule lists the file that imports
 * it. The work beneath the call keeps it, so a combinator of the granted step runs the granted actions too.
 */
export function runInvoked<T>(invokedBy: TInvokedBy, within: () => T): T {
	return runInCall({ ...callInForce(), invokedBy: InvokedBySchema.parse(invokedBy) }, within);
}

/** Returns the actions that a person confirms before `call` takes them. */
export const confirmingOf = (call: TCallContext | undefined): readonly TAction[] => call?.confirming ?? [];

/** The field that a refusal of work apart from a call under `confirming` names, its issue, and the placeholder of the statement that starts the work. */
const CONFIRMING_FIELD = "confirming";
const CONFIRMING_ISSUE = { apart: "apart" } as const;
const CONFIRMING_PLACEHOLDER = { statement: "statement" } as const;

/** The refusal of `what`, work apart from the call in force that could take `actions`, which a person confirms before the call takes them. */
export const apartRefusal = (what: string, actions: readonly TAction[]): CausedRefusal =>
	new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: CONFIRMING_FIELD, issue: CONFIRMING_ISSUE.apart },
		{ do: REMEDY.edit, field: CONFIRMING_PLACEHOLDER.statement },
		`${what} acts apart from the call that starts it, so it could take ${actions.join(" and ")} without a person's confirmation. Start it outside the \`${CONFIRMING_FIELD}\` statement, or list the action that starts it among those a person confirms`,
	);

// C-DECISION: the calls of a process or a page don't state what a person confirms, so its start is refused, whatever it is. A call that a person confirmed starts it, since that person confirmed the start.
// A standing query is evaluated apart too, with a read alone, which isn't an action a person confirms (`NamedActionSchema`).
/** Throws `apartRefusal` for `what`, which would act apart from the call in force, where a person confirms an action before the call takes it: one that
 *  `reached` allows, as a capability allows it, where it is known which actions `what` reaches, and otherwise any. */
export function admitApart(what: string, reached?: readonly string[]): void {
	const call = inCall();
	const actions = confirmingOf(call).filter((action) => reached === undefined || capabilityAllows([...reached], action));
	if (actions.length > 0 && call?.invokedBy?.confirmed !== true) throw apartRefusal(what, actions);
}

/** Runs `within` with `actions` among those a person confirms, beside each that the call in force states, so a statement inside doesn't take one out. */
export const runConfirming = <T>(actions: readonly TAction[], within: () => T): T => {
	const call = callInForce();
	return runInCall({ ...call, ...confirmingAll(call, { confirming: actions }) }, within);
};

// C-DECISION: a turn's audience is recorded with its level where the turn opens, since `holding capability` narrows a call's audience as `reading at`
// narrows its level. A turn that opened outside an audience therefore doesn't post to the readers of one audience under a capability over it.
// C-DECISION: a turn that a call of another turn opens names its own model alone, which writes what its calls write. What the step that opened it
// writes from then on is of both, since the first one wrote the step's arguments and the second one the text the step reads.
/** Runs `within` in a turn of the model `agent`, so each step it calls records that agent and `ask`, the question the turn replies to, where one is
 *  recorded. The turn opens at the level and the audience the call in force reads at. A turn that a call of another turn opens keeps what that turn
 *  opened at, since the model of that turn wrote its prompt, and a call of a turn doesn't read more than its turn.
 *
 *  `opensAt` states the level the turn opens at, which its host is sent, where that is narrower than the call in force reads. `records`, where it is stated, is the confidential records that the turn's calls
 *  read (`turnRecords`): each call reads as the call in force does, and of the confidential records it reads those, what they own and the members of each that is a collection. */
// X-DECISION: a turn whose host isn't sent confidential records opens at the level its host is sent, so what bounds a call that sends outside is unchanged, and its calls read its own conversation,
// which is stored confidential and which its host was sent. A turn that a call of such a turn opens keeps the records that turn holds. A caller whose delegation names records opens a turn that
// holds those of `records` that the delegation names: the delegation is the caller's, and it gives the turn's host no other record.
export function runInTurn<T>({ agent, ask, opensAt, records }: { agent: string; ask?: string; opensAt?: Visibility; records?: readonly TNamedRecord[] }, within: () => T): T {
	// X-DECISION: a turn's calls are its model's statements and name their own hosts, so a turn opened inside `bearing` doesn't hold the token that the statement around it states, and what it leaves for
	// later isn't proved inside the statements around the turn. It keeps what limits the turn.
	const { enclosing: _enclosing, ...call } = qualifiedBy(callInForce(), { bearing: undefined });
	const turn: TCallTurn = { ...(call.turn ?? { ceiling: readCeilingWithin(opensAt), ...audienceOf(call.readScope) }), agents: [agent] };
	call.step?.turns.push(turn);
	const named = call.readScope?.records;
	const keeps = records === undefined || (call.turn !== undefined && named !== undefined);
	const read = keeps ? named : records.filter((record) => named === undefined || namesRecord(named, record));
	const readScope = read === undefined ? call.readScope : { ...(call.readScope ?? { ceiling: undefined }), records: read };
	return runInCall({ ...call, readScope, ...(ask === undefined ? {} : { ask }), turn }, within);
}

/** Runs `within` with the writes the step in progress allows replaced by `writes`, which the step's contract states once its arguments
 *  are read. Outside a step, it runs as it is. */
export function runWritingIn<T>(writes: TStepWrites, within: () => T): T {
	const call = inCall();
	return call === undefined ? within() : runInCall(writingIn(call, writes), within);
}

/** Runs `within`, a write another instance makes through the store this instance serves, as the step `step`: the path of the record of that caller's writes here, with
 *  the writes the contract of the caller's own step allows. Throws inside a step, since that step's writes bound `within` and `step` doesn't replace them. */
export function runDelegatedWrites<T>(step: Pick<TStepInFlight, "seqPath" | "writes">, within: () => T): T {
	const call = inCall();
	if (call?.step !== undefined)
		throw new Error(`a store call tried to apply the write limits of another instance's step inside the step ${call.step.seqPath}, which has its own write limits`);
	return runInCall(inStep(call, { ...step, reportsAt: undefined }), within);
}

/** Refuses `opening` where a caveat of the call in force doesn't admit it: a step that binds, starts a process or connects out under a
 *  caveated capability opens only what each caveat admits (review C2). A call without caveats isn't attenuated. */
export function admitOpening(opening: TOpening): void {
	const caveats = inCall()?.caveats;
	const refusing = caveats === undefined ? undefined : refusingCaveat(caveats, opening);
	if (refusing === undefined) return;
	const { caveat, stated, held } = refusing;
	throw refusalError(
		{ refused: { cause: REFUSAL_CAUSE.exceeds, bound: caveat.type, stated, held }, remedy: requestRemedy(opening.action) },
		openingOutsideCaveatRefusal(opening, caveat),
	);
}

/** Admits a connection to `address`, which a stored record holds and `what` names: a caveat of the call in force bounds its host and port.
 *  `what` doesn't hold the address, which may state a user and a password. */
export const admitNamedConnection = (what: string, address: string | URL): void => admitOpening({ action: CAVEATED_ACTION.egress, what, ...connectionOf(address) });

/** Returns the origins that the instance that runs the step in flight serves. Outside a step, it serves none. */
export function servedOrigins(): readonly string[] {
	const served = inCall()?.step?.servedAt;
	return served === undefined ? [] : served;
}

/** Whether `address` is at an origin that the instance that runs the step in flight serves, such as the address of an ActivityPub actor it hosts. */
export const isServedHere = (address: string): boolean => URL.canParse(address) && servedOrigins().includes(new URL(address).origin);

/** Whether the instance that runs the step in flight could serve `address`: at an origin that it serves, or at any where it doesn't state its origins, as a process that writes to the instance's
 *  store without serving it doesn't. */
export const isServedHereOrUnknown = (address: string): boolean => isServedHere(address) || (inCall()?.step !== undefined && servedOrigins().length === 0 && isWebAddress(address));

/** Whether a model's turn that opened at `turn` reads above what a receiver outside the instance's records receives. */
export const isAboveOutside = (turn: TReaderLimit): boolean => turnRefusal(outsideReceiver("another host"), turn) !== undefined;

/** Whether the call in force is of a model's turn that `isAboveOutside` holds for. */
export function isTurnHeld(): boolean {
	const turn = turnBound();
	return turn !== undefined && isAboveOutside(turn);
}

/** Throws in a model's turn that `isTurnHeld` holds, for what a call of it sends to `receiver`, outside the instance's records. */
export const refuseTurnOutside = (receiver: string): void => refuseTurnAbove(outsideReceiver(receiver), turnBound());

/** Whether the deployment of the step in flight states that its operator runs the host of `address`, at its port: an entry of its `OPERATOR_HOSTS` or the address an endpoint option is set to holds them, as an entry of a config's
 *  `readsHosts` holds a host. A name and an address are separate entries, so a host stated by one isn't stated by the other. Outside a step, nothing is stated. */
// X-DECISION: an address doesn't state who runs its host, and neither does a place on this machine or in a config's `readsHosts`, which states the hosts a process reaches. The deployment's one statement does,
// and each place that determines what a host receives reads it by this function, which takes no parameter for the kind of caller.
// X-DECISION: the statement admits a connection that a step opens (`admitConnection`). A page of a held turn stays held to this instance's own origins (`refuseTurnAt`), since a page loads from each host
// its document names.
export function operatorRuns(address: string | URL): boolean {
	const { host, port } = connectionOf(address);
	return namesHost(inCall()?.step?.operatorRuns ?? [], host, port);
}

/** Throws as `refuseTurnOutside` does, for what a call sends to `address`, unless this instance serves its origin. The refusal names the address by its host. */
export function refuseTurnAt(address: string | URL): void {
	if (!isServedHere(String(address))) refuseTurnOutside(connectionOf(address).host);
}

/** Admits a connection to `address`, which a step's argument states and `what` names, as `admitNamedConnection` does, and refuses it in a model's
 *  turn that opened above what a receiver outside the instance's records receives, unless the deployment states that its operator runs the address's host (`operatorRuns`),
 *  which receives what a turn reads at any level. The refusal names the address by its host. */
// C-DECISION: the model writes a step's arguments from what its turn reads, so an address it states carries those reads to whoever receives the request,
// and each caller that connects to a stated address is refused here, in the one function that admits it. This instance's own origins are excepted, since
// it holds the records, and so is a host that the deployment states its operator runs. `admitNamedConnection` admits an address read from a stored record that no such turn wrote, so a turn that reads at confidential still verifies
// a stored credential.
export function admitConnection(what: string, address: string | URL): void {
	admitNamedConnection(what, address);
	if (!operatorRuns(address)) refuseTurnAt(address);
}

/** Admits the start of `what`, a process outside this one, from `executable`, which serves at `host` and `port`, where a caveat of the call in force allows
 *  it, and refuses it in a model's turn that `isTurnHeld` holds and where a person confirms an action before the call takes it (`admitApart`). */
// C-DECISION: the model states what is started and what it runs, and a started process connects wherever it chooses outside the turn. A child takes no bound
// from the call that starts it, so the start is refused, whatever the process is.
export function admitSpawn(what: string, { executable, host, port }: { executable: string; host: string; port: number }): void {
	admitOpening({ action: CAVEATED_ACTION.spawn, what, executable, host, port });
	refuseTurnOutside(what);
	admitApart(what);
}

/** Whether something bounds where the call in force connects: a caveat of its capability, or a turn whose reads an outside receiver doesn't receive.
 *  A client that follows redirects itself holds each one to `admitConnection` in such a call. */
export const isConnectionBounded = (): boolean => inCall()?.caveats !== undefined || isTurnHeld();

/** The refusal of `opening` where `refusing`, a caveat of the call's capability, doesn't admit it: the opening, the host, port or executable it names,
 *  and the caveat that refuses it. */
export const openingOutsideCaveatRefusal = (opening: TOpening, refusing: TOpeningCaveat): string => {
	const named = [
		opening.host === undefined ? "" : `host ${opening.host}`,
		opening.port === undefined ? "" : `port ${opening.port}`,
		opening.executable === undefined ? "" : `executable ${opening.executable}`,
	]
		.filter((part) => part !== "")
		.join(", ");
	return `${opening.what} (${opening.action} of ${named}) isn't allowed by the capability's ${refusing.type} caveat ${JSON.stringify(refusing)}. Request a delegation whose caveat allows it`;
};

/** The refusal of a tally that finds who acted by a resolver no loaded stepper registers. */
export const actorUnresolvedRefusal = (actorBy: string): string =>
	`a tally finds who acted through the actor resolver "${actorBy}", and none of the loaded steppers registers a resolver with that name. Load the stepper that registers it`;

/** Returns the actor the call in progress acts as by a tally's `actorBy`: the key it proved, or the actor the resolver of that name returns. */
export function callerActor(resolvers: Readonly<Record<string, TActorResolver>> | undefined, actorBy: string): string | undefined {
	const call = inCall();
	if (actorBy === ACTOR_BY_CALLER) return call?.principal;
	const resolver = resolvers?.[actorBy];
	if (resolver === undefined) throw new Error(actorUnresolvedRefusal(actorBy));
	return resolver(call);
}
