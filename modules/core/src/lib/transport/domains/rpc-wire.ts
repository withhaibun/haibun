/**
 * The domain of the transport: the JSON-RPC wire between a haibun host and its callers, which every sender and every
 * server of a call reads. It states the request envelope, the handshake, a refusal and its remedy, and the reader of a
 * streamed response.
 *
 * The browser conduit sends the same envelopes and reads the same streams as rpc-client. rpc-client imports node-only
 * capability context, so the wire is a separate module. The browser and the server callers both import this module, so
 * both send a field added to the envelope. The client adapters send what this module states, and the step infrastructure
 * reads the refusals it states.
 */
import { MEDIA_TYPE } from "../../domains/media-types.js";
import * as z from "zod";
import { AccessLevelSchema, SEQ_PATH_LABEL, VisibilitySchema } from "../../domains/resources.js";
import { CallTurnSchema, ConfirmingSchema } from "../../domains/turn.js";
import { VERDICT, type TActionResult, type TArtifactEvent, type TContractRefusal, type TStatedRefusal, type TVerdict } from "../../domains/protocol.js";
import { ActionSchema, type TAction } from "../../domains/actions.js";
import type { TProveRequest } from "../ports.js";
import { SourceLinkSchema, sourceLinkSaid } from "../../domains/source-link.js";
import { individualRemedy, OPEN_REF, OpenedRefSchema, openedRefSaid } from "../../domains/references.js";
import { CAUSED_REFUSAL, causeSaid, parseIssueOf, REFUSAL_CAUSE, RefusalCauseSchema, RefusalError, RELOAD, REMEDY, type TRefusalCause } from "../../domains/refusal.js";
import { fieldRefusal, instructed, type TCausedRefusal } from "../../domains/refusal-terms.js";
import { NamedRecordSchema } from "../../domains/readable.js";

/** Identifies the actuality whose records a host holds. A host starts with a new one. A store that keeps its records
 *  across processes replaces it with the id stored beside those records. */
export const ActualityIdSchema = z.uuid();
export type TActualityId = z.infer<typeof ActualityIdSchema>;
/** Returns a new actualityId for records that start empty. */
export const newActualityId = (): TActualityId => crypto.randomUUID();

/** The route under which a host serves calls. The method name follows it in the path. */
export const RPC_ROUTE = "/rpc/";

/** The route that streams actuality's events to a follower. */
export const SSE_ROUTE = "/sse";

/** The header that carries the actualityId a request reads. A follower of actuality's events sends it. An MCP call can send it. */
export const ACTUALITY_HEADER = "actuality-id";

/** The handshake method. The host's response holds its hostId and site, and the actualityId that every other call states. */
export const ACTION_BEGIN = "action.begin";

/** The action a call holds to state `ofFeature`, which logs its step as a step of the caller's feature: an instance's `on host` calls
 *  hold it through the authority that lets them call, and a page's key, delegated what its reader may do, doesn't. */
export const OF_FEATURE_ACTION: TAction = ActionSchema.parse("Actuality:featureStep");

/** The RPC protocol version this code implements. The handshake response states it, and a client refuses a handshake response at
 *  another version. A call doesn't state it: the actualityId a call states names one process, which runs one version. A change to
 *  the wire requires a higher version. rpc-wire.test.ts compares the wire's shape with the shape recorded for this version. */
export const RPC_PROTOCOL = 69;

/** What every call's envelope holds. */
export const RpcEnvelopeSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.string(),
	/** The step's arguments. A call to a step without arguments states an empty record. */
	params: z.record(z.string(), z.unknown()),
	capability: z.string().optional(),
	stream: z.boolean().optional(),
	/** The path of the step the call acts under. The server dispatches the call's step at a path it assigns under it, or at a
	 *  path of its own where the call doesn't state one. A caller doesn't state the path of the step itself. A call that states
	 *  ACTION_BEGIN begins an action: the server allocates the action's path once its gate admits the call, dispatches the step
	 *  under it, and states the step's path, under which the action's later calls act. */
	under: z.union([z.array(z.number()).min(1), z.literal(ACTION_BEGIN)]).optional(),
	/** The call runs a step of the caller's feature, as `on host {hostId}, <step>` does. The server logs that step at the level of a
	 *  feature's own step. It logs the step of every other call, such as a page's polling, at trace. A call states it only where its
	 *  capability allows OF_FEATURE_ACTION. */
	ofFeature: z.literal(true).optional(),
	/** The access level at which the caller reads. A server bounds the call to the narrower of this level and its own ceiling.
	 *  A caller can read at a narrower level than it holds and can't read at a wider one. */
	readingAt: VisibilitySchema.optional(),
	/** The level at which a step the caller calls writes a new record it derives, where the step's input doesn't state the record's
	 *  level and a combinator states one (`at access`). The server writes at it within the record's type's levels and the caller's
	 *  write bound, so a caller doesn't write wider than it may. */
	writingAt: AccessLevelSchema.optional(),
	/** The level at which the caller read the values its arguments hold, where the caller's line names them. It limits what the server records of the
	 *  call and what the call derives without a stated level, and it isn't a level the caller states for them, which `writingAt` is. */
	argumentsAt: AccessLevelSchema.optional(),
	/** The audience of a confined caller. The server adds it to the audiences that already confine the call. A call that a confined
	 *  caller makes to another instance stays within the caller's audience. */
	audience: z.string().min(1).optional(),
	/** The types whose confidential records a component's call reads, which the component's delegation names. The server reads no confidential record of
	 *  another type for the call, and an empty list reads none. */
	// C-DECISION: a call states its types beside its audience, so a component reads no more through another instance than it reads here. The
	// server only narrows by them: a call that states no types reads what its proof and its level allow.
	reads: z.array(z.string().min(1)).readonly().optional(),
	/** The records that the delegation of a confined caller names, whose confidential records alone, with the records they own, the call reads. The server only narrows by them, as it does by `reads`:
	 *  a call that a confined caller makes to another instance reads no more there than it reads here. */
	records: z.array(NamedRecordSchema).readonly().optional(),
	/** The model's turn that makes the call: what it opened at, and its agents. The server runs the call as a call of that turn, so what the call
	 *  sends outside the server is checked against it, and the record of what the call writes states its agents. The server refuses a call that acts
	 *  and states a turn without a proof that covers it. `readingAt` and `audience` state what the call itself reads, which a qualifier inside the turn narrows. */
	turn: CallTurnSchema.optional(),
	/** The actions that a statement around the call states a person confirms (`QUALIFIER.confirming`). The server runs each of them only as the call of a change request that a person attests. */
	confirming: ConfirmingSchema.optional(),
	/** The question a reader's call replies to, as a reader runs a call its turn was refused with the page's own key. The server records
	 *  the step as a reply to it where the caller is the question's author, and doesn't run the call in the turn. */
	askedIn: z.string().min(1).optional(),
	/** Whether the call requests a read or an action. A read doesn't leave a record in actuality. A server refuses a read
	 *  of a method that doesn't declare itself a read. A call that doesn't state `asks` requests an action. */
	asks: z.enum(["read", "act"]).optional(),
	method: z.string(),
});

/** Incoming JSON-RPC 2.0 request (POST /rpc/:method): the handshake, or a call that states `actualityId`. The
 *  `actualityId` names the actuality whose records the call reads. */
// X-DECISION: a request states no version; the handshake response states it and the client checks it there, and a call's actualityId names one process, which runs one version
export const rpcRequestSchema = (actualityId: z.ZodType<TActualityId>) =>
	z.union([RpcEnvelopeSchema.extend({ method: z.literal(ACTION_BEGIN) }), RpcEnvelopeSchema.extend({ actualityId })], {
		// Reports the first issue of the last branch. That branch parses every call except the handshake.
		error: (issue) => issue.errors.at(-1)?.[0]?.message,
	});
type TRpcRequestSchema = ReturnType<typeof rpcRequestSchema>;
/** One call as its host parsed it: the envelope fields it stated, beside the id that names it among its caller's calls. */
export type TRpcRequest = z.infer<TRpcRequestSchema>;

/** The body of a host's handshake response. `lastRequestAt` states when the host's web server last served a request from outside, apart
 *  from a handshake, or null before it serves one. `requestsInFlight` states, at the moment of the handshake, how many such requests the
 *  server is serving: each whose response hasn't ended, a live stream it holds open among them. A handshake of its own is never one. */
export const HandshakeSchema = z.object({
	protocol: z.literal(RPC_PROTOCOL),
	hostId: z.number(),
	site: z.string().min(1),
	actualityId: ActualityIdSchema,
	serving: z.boolean(),
	lastRequestAt: z.iso.datetime({ offset: true }).nullable(),
	requestsInFlight: z.number().int().min(0),
});
export type THandshake = z.infer<typeof HandshakeSchema>;

/** The remedy of a call that doesn't prove a key holding this instance's delegation. */
export const PROVE_KEY = { do: "prove-key" } as const;

/** The remedy that opens the source of a refused declaration, such as a waypoint whose proof applies itself again. */
export const OPEN_DECLARATION = "open-declaration";
/** The remedy that opens the file and line of a declaration through its source link. */
export const OpenDeclarationSchema = z.object({ do: z.literal(OPEN_DECLARATION), source: SourceLinkSchema });
export type TOpenDeclaration = z.infer<typeof OpenDeclarationSchema>;

/** The remedy that opens a reference: its kind and the target the kind names, such as an individual by its address. */
export const OpenRefSchema = z.object({ do: z.literal(OPEN_REF), ref: OpenedRefSchema });
export type TOpenRef = z.infer<typeof OpenRefSchema>;
/** The remedy that names the step that reads further or acts next, by its method, with the parameters the refusal states of the call, if any. */
export const CallStepSchema = z.object({ do: z.literal(REMEDY.call), step: z.string().min(1), params: z.record(z.string(), z.unknown()).optional() });
/** The remedy of a call that failed for a cause that another call of its step may not meet, such as an instance that was starting: the step, by its method. */
export const CallAgainSchema = z.object({ do: z.literal(REMEDY.again), step: z.string().min(1) });
/** The remedy that a person performs where no call and no control of a page does, such as an address to open the page at, or a setting of the deployment. */
export const InstructSchema = z.object({ do: z.literal(REMEDY.instruct), instruction: z.string().min(1) });
/** The remedy of a call that holds only with the person's verification of that very request. The caller signs the call again without
 *  sending it, and calls `step` with the signed request as its `request` parameter. The step holds the request under a challenge and
 *  returns the challenge. The person then opens `page` at the challenge (`approvalAddress`), reviews the request the challenge binds, and
 *  approves it, which sends it unchanged. */
export const ApproveCallSchema = z.object({ do: z.literal(REMEDY.approve), step: z.string().min(1), page: z.string().startsWith("/") });
export type TApproveCall = z.infer<typeof ApproveCallSchema>;
/** The parameter of an approve remedy's step that holds the signed request, as the JSON of a `TRpcCall`. */
export const APPROVAL_REQUEST_PARAM = "request";
/** What an approve remedy's step returns: the challenge the request is held under. */
export const CallChallengeSchema = z.object({ challenge: z.string().min(1) });
/** The fragment parameter of an approval page that names the challenge a request is held under. A fragment isn't sent to the instance. */
export const APPROVE_FRAGMENT = "approve";
/** The label of the link a refusal offers to the approval page on the request it holds. */
export const APPROVE_CALL_LABEL = "Approve this call";
/** The address of the approval `page` on the request held under `challenge`. */
export const approvalAddress = (page: string, challenge: string): string => `${page}#${APPROVE_FRAGMENT}=${encodeURIComponent(challenge)}`;
/** The remedy of a delegation the instance doesn't sign, since it doesn't hold the key of `parent`'s controller, which is the caller (zcap-LD:
 *  a capability's controller signs each delegation from it). The caller signs `delegation`, the document without its id and its proof, as a
 *  child of `parent` with its own key, and calls `step` with the signed document as its `delegation` parameter, which records it. */
export const DelegateSchema = z.object({
	do: z.literal(REMEDY.delegate),
	step: z.string().min(1),
	parent: z.looseObject({ id: z.string().min(1), controller: z.string().min(1), invocationTarget: z.string().min(1) }),
	delegation: z.looseObject({ controller: z.string().min(1), invocationTarget: z.string().min(1), expires: z.iso.datetime({ offset: true }) }),
});
export type TDelegate = z.infer<typeof DelegateSchema>;
/** The parameter of a delegate remedy's step that holds the signed delegation, as its JSON. */
export const DELEGATION_PARAM = "delegation";

/** The remedy of a credential the instance doesn't sign, since it doesn't hold the key of its `issuer`, which is the caller. The caller signs `credential`, the
 *  document without its proof, as an assertion of its issuer with its own key, its proof stating `nonce`, which the instance issued for this credential and
 *  accepts once, and calls `step` with the signed document as its `credential` parameter, which verifies and records it. */
export const SignSchema = z.object({ do: z.literal(REMEDY.sign), step: z.string().min(1), credential: z.looseObject({ issuer: z.string().min(1) }), nonce: z.string().min(1) });
export type TSign = z.infer<typeof SignSchema>;
/** The parameter of a sign remedy's step that holds the signed credential, as its JSON. */
export const CREDENTIAL_PARAM = "credential";

/** What the person can do about a refused call or a refused step. A page offers each remedy as a control. `sign-in` holds
 *  the URL of the site where the person signs in. That site responded in front of the instance. `reload` names what the
 *  caller reads again: the client, the actuality or the authority. A client older than the instance reloads itself. A
 *  caller that read an earlier actuality reads the instance's actuality again. A caller whose presented authority failed
 *  verification reads what its key holds again. Authority that was revoked or has lapsed fails verification. `request`
 *  names the action a caller lacks, which it requests from a key that delegates it. `prove-key` is the remedy of a call that
 *  doesn't prove a key holding this instance's delegation: the caller presents a key that a holder delegated to, and the
 *  remedy doesn't name an action, so it reads the same whether the step exists. `open` names a reference to open in place of
 *  what was refused, such as the collection of a type whose record actuality doesn't hold. `open-declaration` holds the source link
 *  of a refused declaration, which opens the file and line that state it. `call` names the step that reads further or acts next, by
 *  its method, such as the step that examines a failed test run, with the parameters the refusal states of the call, such as the id of a
 *  record to create. `approve` holds a call for the person's approval of that very request.
 *  `delegate` names a delegation the caller signs with its own key, and `sign` a credential it signs with its own key. `edit` names the input field the person corrects.
 *  `again` names the failed step where another call of it may succeed, and `instruct` states in words what a person does where no call does it. */
export const RemedySchema = z.discriminatedUnion("do", [
	z.object({ do: z.literal("sign-in"), at: z.url() }),
	z.object({ do: z.literal("reload"), what: z.enum(["client", "actuality", "authority"]) }),
	z.object({ do: z.literal("request"), action: z.string().min(1) }),
	z.object({ do: z.literal(PROVE_KEY.do) }),
	OpenRefSchema,
	OpenDeclarationSchema,
	CallStepSchema,
	ApproveCallSchema,
	DelegateSchema,
	SignSchema,
	CallAgainSchema,
	InstructSchema,
	z.object({ do: z.literal(REMEDY.edit), field: z.string().min(1) }),
	z.object({ do: z.literal(REMEDY.wait), until: z.iso.datetime() }),
]);
export type TRemedy = z.infer<typeof RemedySchema>;

/** The statement of a step's contract that refused a call: the statement's sentence, its verdict, the triple that determined the
 *  verdict, and the remedy the verdict determines. The refused step's record holds the statement's proof, which the refusal's
 *  `step` names. */
export const StatementRefusalSchema = z.object({
	statement: z.string().min(1),
	verdict: z.enum([VERDICT.refuted, VERDICT.unknown]),
	decidedBy: z.string().min(1),
	remedy: z.string().min(1),
});
export type TStatementRefusal = z.infer<typeof StatementRefusalSchema>;

export { RELOAD, REMEDY };

/** Formats a version for a refusal message. */
const versionSaid = (version: unknown) => (typeof version === "number" ? `version ${version}` : "a version from before versions were stated");

/** The first sentence of a protocol refusal where the client is the older side. */
export const CLIENT_OLDER_THAN_INSTANCE = "This client is older than the instance";
/** The first sentence of a protocol refusal where the instance is the older side. */
export const INSTANCE_OLDER_THAN_CLIENT = "The instance is older than this client";

/** The remedy of an instance that is older than its client, which whoever runs the instance performs. */
export const UPDATE_INSTANCE = instructed("update this instance to the client's version and restart it, or call it with a client of its own version");

/** The message of a protocol refusal: which side is older, then the version each side states. */
export const protocolMismatchSaid = (older: string, client: unknown, instance: unknown): string =>
	`${older}. The client's RPC protocol is ${versionSaid(client)}. The instance's RPC protocol is ${versionSaid(instance)}.`;

/** Returns the refusal for a client at RPC protocol `client` and an instance at `instance`, or undefined where the
 *  versions match. A side that doesn't state a version is the older one. An older client's remedy is a reload. The
 *  reload loads the client's installed build. The refusal of an older instance doesn't carry a remedy, since the instance
 *  is updated where it is deployed. */
export function protocolRefusal(client: unknown, instance: unknown): TRpcRefusal | undefined {
	if (client === instance) return undefined;
	const clientOlder = typeof client !== "number" || (typeof instance === "number" && client < instance);
	const older = clientOlder ? CLIENT_OLDER_THAN_INSTANCE : INSTANCE_OLDER_THAN_CLIENT;
	return { error: protocolMismatchSaid(older, client, instance), remedy: clientOlder ? RELOAD.client : UPDATE_INSTANCE, verdict: VERDICT.unknown };
}

/** Returns a host's refusal of a call that reads actuality `stated`. The host holds actuality `held`. Returns undefined
 *  where the call states `held` or doesn't state an actuality. A different actuality means the instance replaced its
 *  records after the caller read them, such as on a restart. The remedy reads the instance's actuality again. */
export function actualityRefusal(stated: unknown, held: TActualityId): TRpcRefusal | undefined {
	if (stated === held || stated === undefined) return undefined;
	return {
		error: `The call names actuality ${String(stated)}, and this instance is now at actuality ${held}. This happens when the instance replaced its records after the caller read them, such as on a restart.`,
		remedy: RELOAD.actuality,
		verdict: VERDICT.unknown,
	};
}

/** The refusal of a call that doesn't state `actualityId`. The handshake returns it. */
// X-DECISION: the remedy is `call` with the handshake's method, which the remedy schema states for a step to call, since a handshake is the one call that returns the id.
export const actualityUnstated: TRpcRefusal = {
	error: `This call has no actualityId. Call ${ACTION_BEGIN} first, and send the actualityId from its response with each later call.`,
	remedy: { do: REMEDY.call, step: ACTION_BEGIN },
	verdict: VERDICT.unknown,
};

/** Matches only the host's `actualityId`. A call that states another actualityId fails with the actuality refusal's
 *  message. A call that doesn't state one fails to parse. */
const heldActuality = (actualityId: TActualityId) => z.literal(actualityId, { error: ({ input }) => actualityRefusal(input, actualityId)?.error });

/** The result of a call whose step succeeded without products. A caller reads the step's declaration to determine whether
 *  the step returns products. This result doesn't state that. */
export const ANSWERED_WITHOUT_PRODUCTS = { ok: true } as const;

/** A host's response to a call it didn't serve: a refusal, whose `refused` states its cause and `remedy` what the person does, or a
 *  failure, whose `error` states why. Each states `error` as text. `remedy` states what the person can do, where a remedy exists.
 *  `step` is the id of the refused step's record, where actuality recorded the step. A reader reads the step's proof from that record.
 *  `statement` is the statement of the step's contract that refused the call, where one did. */
const RefusalContextSchema = z.object({
	step: z.string().optional(),
	statement: StatementRefusalSchema.optional(),
	// X-DECISION: a response that is not a result carries the verdict of its step, so the launcher's proof holds the verdict the host's proof holds.
	// A step that fails carries refuted. A call refused before its step runs isn't judged, so it carries unknown, as a step whose statement has no determination does.
	verdict: z.enum(VERDICT).describe("The verdict of the step the host didn't serve, in the host's proof"),
});
// C-DECISION: `delegator` is a field of the response, beside its remedy, and `error` doesn't state it. A step's record, a log and a refusal another host
// relays hold a refusal's cause, its remedy and its text, so the key reaches the caller whose own proof states it and no other reader.
/** A refusal actuality states: its cause and its remedy as data, and `error`, their text, which a client that reads only text shows. The
 *  gate's refusal of an action names `delegator`, the key to request it from, where the caller's own delegation states one that may
 *  delegate it. */
export const StructuredRefusalSchema = RefusalContextSchema.extend({
	refused: RefusalCauseSchema,
	remedy: RemedySchema,
	error: z.string().min(1),
	delegator: z.string().min(1).describe("The key that can delegate the action the caller lacks, as the caller's own delegation states it").optional(),
});
/** A call that failed without a refusal's cause: its message, and its remedy. */
export const FailedCallSchema = RefusalContextSchema.extend({ error: z.string().min(1), remedy: RemedySchema });
export const RpcRefusalSchema = z.union([StructuredRefusalSchema, FailedCallSchema]);
export type TRpcRefusal = z.infer<typeof RpcRefusalSchema>;

/** A host's response to a call: its body, or its refusal. */
export type TRpcAnswer = { kind: "answered"; body: unknown } | ({ kind: "refused" } & TRpcRefusal);

/** Formats a remedy as text: a place that can't offer it as a control states it so, and a control discloses it as its detail. */
export function remedySaid(remedy: TRemedy): string {
	if (remedy.do === "sign-in") return `sign in at ${remedy.at}`;
	if (remedy.do === "request") return `request ${remedy.action} from the owner of a key that can delegate it`;
	if (remedy.do === PROVE_KEY.do)
		return "sign the call with a key that this instance has delegated to. Until a call is signed that way, its refusal doesn't show whether the step exists or which action it requires";
	if (remedy.do === OPEN_REF) return `open ${openedRefSaid(remedy.ref)}`;
	if (remedy.do === OPEN_DECLARATION) return `open the declaration ${sourceLinkSaid(remedy.source)} at ${remedy.source.href}`;
	if (remedy.do === REMEDY.call) return `call ${remedy.step}`;
	if (remedy.do === REMEDY.again) return `call ${remedy.step} again`;
	if (remedy.do === REMEDY.instruct) return remedy.instruction;
	if (remedy.do === REMEDY.edit) return `correct ${remedy.field}`;
	if (remedy.do === REMEDY.wait) return `prove it again after ${remedy.until}`;
	if (remedy.do === REMEDY.approve)
		return `sign the call again without sending it, pass the signed request to ${remedy.step} to get a challenge, and approve the request on ${remedy.page}`;
	if (remedy.do === REMEDY.delegate)
		return `sign the delegation from ${String(remedy.parent.id)} with the key of that capability's controller, and call ${remedy.step} with the signed delegation`;
	if (remedy.do === REMEDY.sign)
		return `sign the credential issued by ${remedy.credential.issuer} with the issuer's key, put the nonce ${remedy.nonce} in its proof, and call ${remedy.step} with the signed credential`;
	if (remedy.what === "client") return "reload the client";
	return remedy.what === "actuality" ? "read this instance's current actuality again" : "read again what the caller's key is allowed";
}

/** A refusal's text, as a log, a page that can't render its fields and an MCP result state it: its cause, then its remedy in words. */
export const refusalSaid = (refused: TRefusalCause, remedy: TRemedy): string => `${causeSaid(refused)} (${remedySaid(remedy)})`;

/** The refusal of a call of `method` whose caller doesn't hold `action`, the action the step requires, with the request of that action as its remedy. */
export const lacksActionCallRefused = (method: string, action: string, delegator?: string): TRpcRefusal => ({
	...callRefused(method, { cause: REFUSAL_CAUSE.lacksAction, action, step: method }, requestRemedy(action)),
	...(delegator === undefined ? {} : { delegator }),
});
/** Whom to request a lacked action from, in words. */
export const delegatorSaid = (delegator: string): string => `The key ${delegator} can delegate it`;

/** A host's refusal as a place that can't offer its remedy as a control states it: a refusal's text, which states its remedy, or a
 *  failure's message, then its remedy in words. */
export const rpcRefusalSaid = (refusal: TRpcRefusal): string => ("refused" in refusal ? refusal.error : `${refusal.error} (${remedySaid(refusal.remedy)})`);

const REFUSED_CALL = "RefusedCall";

/** The error of a refused call. It carries the refusal, so the code that shows it can offer the remedy as a control. */
export class RefusedCall extends Error {
	readonly refusal: TRpcRefusal;
	/** Takes a refusal or a refused response and keeps its reason, its remedy, its step's path and the statement that refused it.
	 *  The message appends the remedy as text. */
	constructor(refusal: TRpcRefusal) {
		super(rpcRefusalSaid(refusal));
		this.name = REFUSED_CALL;
		this.refusal = refusal;
	}
}

/** The name of the error of a call a host didn't serve, which the RPC client throws with the host's refusal where it states one. */
export const RPC_CALL_FAILED = "RpcCallFailed";
const RefusedCallSchema = z.object({ name: z.enum([REFUSED_CALL, RPC_CALL_FAILED]), refusal: RpcRefusalSchema });
/** Returns the refusal a failure carries where the failure is a refused call, or a call the host didn't serve and refused. It matches
 *  the failure by its name because each page bundle holds its own copy of the class. */
export const refusalCarried = (err: unknown): TRpcRefusal | undefined => RefusedCallSchema.safeParse(err).data?.refusal;

/** Returns the refusal a stream's last chunk holds: a refused call's stream ends with its refusal whole, as a refused call's response is one. Returns undefined
 *  where the host ended the stream with a reason alone, which the chunk's `error` states. */
export const streamRefusal = (chunk: { error?: string }): TRpcRefusal | undefined => RpcRefusalSchema.safeParse(chunk).data;

/** The error of a refusal code throws below a step, such as the egress's refusal of a destination or a store's refusal of a write
 *  over a changed record: its cause and its remedy. Its message is the detail the thrower states for the code that called it, or
 *  else their text. The step it ends returns the cause and the remedy as its refusal, whose text is derived from them. */
export class CausedRefusal extends RefusalError {
	constructor(refused: TRefusalCause, remedy: TRemedy, detail?: string) {
		super(refused, remedy, detail ?? refusalSaid(refused, remedy));
	}
}
const CausedRefusalSchema = z.object({ name: z.literal(CAUSED_REFUSAL), refused: RefusalCauseSchema, remedy: RemedySchema });

/** The refusal of a value its schema doesn't parse: the field its first issue is at, below the fields of `under`, and the issue (`parseIssueOf`),
 *  with that field to correct as its remedy. */
export function parseRefused(error: z.ZodError, under: readonly string[]): CausedRefusal {
	const [issue] = error.issues;
	if (issue === undefined) throw new Error(`a failed parse reported no issue: ${error.message}`);
	const field = [...under, ...issue.path.map(String)].join(".");
	return refusalError(fieldRefusal(field, parseIssueOf(issue)), `${field}: ${issue.message}`);
}

/** The cause and remedy a failure carries, as a failed result states them: a thrown refusal's or a refused call's cause and remedy, a
 *  failed call's remedy where it states one, or neither. A thrown refusal is matched by its name, as a refused call is. */
export function carriedRefusal(err: unknown): { refused?: TRefusalCause; remedy?: TRemedy } {
	const caused = CausedRefusalSchema.safeParse(err).data;
	if (caused !== undefined) return { refused: caused.refused, remedy: caused.remedy };
	const refusal = refusalCarried(err);
	if (refusal === undefined) return {};
	if ("refused" in refusal) return { refused: refusal.refused, remedy: refusal.remedy };
	return { remedy: refusal.remedy };
}

/** Whether a refusal reports presented authority that failed verification. */
export const authorityFailed = (refusal: TRpcRefusal | undefined): boolean => refusal?.remedy.do === "reload" && refusal.remedy.what === RELOAD.authority.what;

/** The HTTP status of a refused request whose presented authority fails verification. It is 403 because a 401 requests
 *  HTTP authentication (RFC 9110 §15.5.2). A browser that receives a 401 drops the sign-in it sent for the site. That
 *  sign-in can be a proxy's basic auth. The proxy in front of the instance then refuses each later call to the site. */
export const REFUSED_INVOCATION = 403;

/** The HTTP status of a call its handler or the gate refused: 422, Unprocessable Content. */
export const REFUSED_CALL_STATUS = 422;

/** Returns the refusal of a call whose presented authority failed verification. Its remedy reads what the key holds again. */
export const authorityRefusal = (error: string): TRpcRefusal => ({ error, remedy: RELOAD.authority, verdict: VERDICT.unknown });

/** Returns the refusal of a call a step refused: its cause and remedy, with their text under the method, the refused step's record
 *  and the contract's statement that refused it, where there are. */
export const callRefused = (
	method: string,
	refused: TRefusalCause,
	remedy: TRemedy,
	step?: string,
	statement?: TStatementRefusal,
	verdict: TVerdict = VERDICT.unknown,
): TRpcRefusal => ({
	refused,
	remedy,
	verdict,
	error: `${method}: ${refusalSaid(refused, remedy)}`,
	...(step === undefined ? {} : { step }),
	...(statement === undefined ? {} : { statement }),
});

/** The refusal of a request of `requested` by a caller that doesn't prove a key: the proof it lacked as its cause, with proving a key
 *  as its remedy. The cause and the remedy are the same whatever `requested` names exists, so they don't reveal what actuality holds. */
export const unprovenRefusal = (requested: string): TRpcRefusal => callRefused(requested, { cause: REFUSAL_CAUSE.unproven }, PROVE_KEY);

/** The result of a step actuality refused: the cause and the remedy as data, which a feature asserts and a page renders, and their text
 *  as the result's message. Its verdict is unknown, since a refused call isn't judged. A failure that isn't a refusal states its message
 *  through actionNotOK. */
export function actionRefused(
	refused: TRefusalCause,
	remedy: TRemedy,
	w?: { artifact?: TArtifactEvent; contract?: TContractRefusal; stated?: TStatedRefusal; products?: Record<string, unknown> },
): TActionResult {
	return {
		ok: false,
		errorMessage: refusalSaid(refused, remedy),
		refused,
		remedy,
		...(w?.artifact === undefined ? {} : { artifact: w.artifact }),
		...(w?.contract === undefined ? {} : { contract: w.contract }),
		...(w?.stated === undefined ? {} : { stated: w.stated }),
		...(w?.products === undefined ? {} : { products: w.products }),
	};
}
/** The result of a step that returns `refusal`. */
export const refusedResult = ({ refused, remedy }: TCausedRefusal): TActionResult => actionRefused(refused, remedy);
/** The result of a check that ran and found its statement false for the cause `refusal` states, such as a read of a record that isn't held. */
export const refutedResult = (refusal: TCausedRefusal, w?: Parameters<typeof actionRefused>[2]): TActionResult => ({
	...actionRefused(refusal.refused, refusal.remedy, w),
	verdict: VERDICT.refuted,
});
/** The error a step or the code below it throws for `refusal`, with the detail it states for the code that called it. */
export const refusalError = ({ refused, remedy }: TCausedRefusal, detail?: string): CausedRefusal => new CausedRefusal(refused, remedy, detail);

/** The remedy of a refusal of an action its caller doesn't hold: request that action from a key that delegates it. */
export const requestRemedy = (action: string): TRemedy => ({ do: "request", action });

/** The result of a step refused for an action its caller doesn't hold, with the request of that action as its remedy. */
export const lacksActionRefused = (action: string): TActionResult => actionRefused({ cause: REFUSAL_CAUSE.lacksAction, action }, requestRemedy(action));

/** The remedy that calls the step `method` again. */
export const callAgain = (method: string): TRemedy => ({ do: REMEDY.again, step: method });

/** The remedy of a call that failed without stating one: the record of the step, which holds its proof, or another call of it where none was recorded. */
export const unexplainedRemedy = (method: string, step: string | undefined): TRemedy =>
	step === undefined ? callAgain(method) : individualRemedy({ persistedAs: SEQ_PATH_LABEL, id: step });

/** Returns the refusal of a call that failed. The error names the method, so a page shows which call failed, `step` names the
 *  failed step's record where actuality recorded the step, and `statement` the contract's statement that refused the call. */
export const callFailed = (method: string, failure: string, remedy: TRemedy, step?: string, statement?: TStatementRefusal, verdict: TVerdict = VERDICT.unknown): TRpcRefusal => ({
	error: `${method}: ${failure}`,
	verdict,
	remedy,
	...(step === undefined ? {} : { step }),
	...(statement === undefined ? {} : { statement }),
});

/** The refusal of a call whose response is longer than the host serializes, for the `reason` the serializer stated. The step ran. */
export const responseTooLarge = (method: string, reason: string): TRpcRefusal =>
	callFailed(method, `the response is too large to serialize: ${reason}`, instructed(`call ${method} with arguments that return less`));

/** The refusal of a call to a host that didn't serve it within the call's time, since it was starting: the host said to send it again
 *  after `seconds`. The call didn't run. */
export const hostStarting = (method: string, seconds: number): TRpcRefusal =>
	callFailed(method, `the instance is starting, and it didn't serve the call within the call's time. It said to send the call again after ${seconds} seconds.`, callAgain(method));

/** The refusal of a call whose host restarted after an earlier send of it ended without a response. The step may have run before the
 *  restart, so the call isn't sent to the restarted host, which would run it as a new call. */
export const mayHaveRunRefusal = (method: string): TRpcRefusal =>
	callFailed(
		method,
		"the host restarted after an earlier send of this call ended without a response, so the call may have run before the restart",
		instructed(`read what the host holds, and call ${method} again where the call didn't run`),
	);

/** The remedy of a call that a server in front of actuality served itself. */
const REACH_ACTUALITY = instructed("check that the instance runs, and that the proxy or the server in front of it sends this address to it");

/** Returns the refusal of a call whose response didn't come from actuality. Actuality responds to every call with JSON, so
 *  a response of another media type came from a proxy or server in front of it. The remedy of a 401 or 407 status signs
 *  in at `site` where the caller passes it. */
export function notFromActuality(method: string, status: number, mediaType: string, answered: string, site?: string): TRpcRefusal {
	const error = `${method}: this call didn't reach actuality. A proxy or server in front of actuality responded with ${status} (${mediaType}): ${answered.trim()}.`;
	return { error, verdict: VERDICT.unknown, remedy: site && (status === 401 || status === 407) ? { do: "sign-in", at: site } : REACH_ACTUALITY };
}

/** How a refusal names the media type of a response whose headers don't state one. */
const UNSTATED_MEDIA_TYPE = "a body that doesn't state its media type";

/**
 * Reads a host's response to a call by the media type the response states. A host responds to every call with JSON. The
 * response to a served call holds its result. The response to a call the host didn't serve holds its refusal and an
 * error status. A response of another media type didn't come from the host's RPC. A server responds with text to a path
 * it doesn't serve, for example. Such a response becomes a refusal that holds its status and the start of its body.
 */
export async function readRpcAnswer(method: string, res: Response): Promise<TRpcAnswer> {
	const mediaType = res.headers.get("content-type");
	if (mediaType === null || !mediaType.startsWith(MEDIA_TYPE.json)) {
		const site = URL.canParse(res.url) ? new URL(res.url).origin : undefined;
		const stated = mediaType === null ? UNSTATED_MEDIA_TYPE : mediaType;
		return { kind: "refused", ...notFromActuality(method, res.status, stated, (await res.text()).slice(0, 200), site) };
	}
	const body: unknown = await res.json();
	return res.ok ? { kind: "answered", body } : { kind: "refused", ...RpcRefusalSchema.parse(body) };
}

/** The words that follow a method and the site that returned a value which doesn't parse. */
export const UNFITTING_ANSWER_SAID = "returned a value that doesn't fit the schema its caller expects:";
/** The closing line of a refused value, which names what to correct. */
export const CORRECT_PRODUCTS_SAID = "Correct the step's products, or the schema the caller passes for them.";

/** Returns the value a call returned, parsed with the schema its caller states. Throws where the value doesn't parse, naming the
 *  method, the site that returned it and each field the schema refuses, so a caller fails at the boundary and not where it reads a field. */
export function parsedAnswer<S extends z.ZodType>(method: string, site: string, schema: S, body: unknown): z.output<S> {
	const parsed = schema.safeParse(body);
	if (parsed.success) return parsed.data;
	throw new Error(`${method} at ${site} ${UNFITTING_ANSWER_SAID}\n${z.prettifyError(parsed.error)}\n${CORRECT_PRODUCTS_SAID}`);
}

/** Returns the body of a host's response to a call. Throws a RefusedCall where the response is a refusal. */
export async function answerBody(method: string, res: Response): Promise<unknown> {
	const answer = await readRpcAnswer(method, res);
	if (answer.kind === "refused") throw new RefusedCall(answer);
	return answer.body;
}

/** The method and actualityId a call states. They are parsed before the rest of the call, so a refusal of the actuality
 *  carries its remedy. */
export const StatedSchema = z.object({ method: z.unknown(), actualityId: z.unknown() }).partial().loose();

/** The protocol version a handshake response states. It is parsed before the rest of the response, so a response at another
 *  version is refused for its version. */
export const StatedProtocolSchema = z.object({ protocol: z.unknown() }).partial().loose();

/** The remedy of a request that isn't one the host parses. */
export const CORRECT_REQUEST = instructed("correct the fields of the request that the refusal names, and send it again");

/** Parses an incoming RPC request for a host that holds actuality `actualityId`. Returns the request, or a refusal with
 *  its remedy where one exists. */
export function parseRpcRequest(raw: unknown, actualityId: TActualityId): { success: true; data: TRpcRequest } | { success: false; refusal: TRpcRefusal } {
	const stated = StatedSchema.safeParse(raw).data;
	// The schema is built once per held actuality. The held actuality changes only when the host's records are replaced.
	if (held?.actualityId !== actualityId) held = { actualityId, schema: rpcRequestSchema(heldActuality(actualityId)) };
	const parsed = held.schema.safeParse(raw);
	if (parsed.success) return { success: true, data: parsed.data };
	const notHeld = stated?.method === ACTION_BEGIN ? undefined : actualityRefusal(stated?.actualityId, actualityId);
	if (notHeld) return { success: false, refusal: notHeld };
	if (stated?.method !== ACTION_BEGIN && stated?.actualityId === undefined) return { success: false, refusal: actualityUnstated };
	return { success: false, refusal: { error: z.prettifyError(parsed.error), remedy: CORRECT_REQUEST, verdict: VERDICT.unknown } };
}
let held: { actualityId: TActualityId; schema: TRpcRequestSchema } | undefined;

/** Serializes a JSON-RPC request body in the shape the server parses. JSON.stringify drops undefined fields, so the body holds only the fields the caller stated. */
export function rpcEnvelope(e: TRpcEnvelope): string {
	return JSON.stringify({ jsonrpc: "2.0", ...e });
}

/** The fields of a call's envelope that its caller states, as the schema reads them. `rpcEnvelope` adds `jsonrpc`. */
export type TRpcEnvelope = z.input<TRpcRequestSchema> extends infer R ? (R extends unknown ? Omit<R, "jsonrpc"> : never) : never;

/** The fetch credentials mode under which a browser sends its sign-in for the target site with each call. That sign-in
 *  can be a proxy's basic auth. The call carries its own proof beside it. A page on the same site sends that sign-in
 *  under the default mode. An extension calls from another origin. A browser sends a sign-in to another origin only
 *  under `include`. A process sends the sign-in that `holdSignIn` stores. This mode doesn't change a process's request. */
export const WITH_THE_SITES_SIGN_IN = "include" satisfies RequestCredentials;

/** A call as it is sent: its URL, and the POST that holds its envelope and the headers computed over it. */
export const RpcCallSchema = z.object({
	url: z.url(),
	init: z.object({ method: z.literal("POST"), headers: z.record(z.string(), z.string()), body: z.string(), credentials: z.literal(WITH_THE_SITES_SIGN_IN) }),
});
export type TRpcCall = z.infer<typeof RpcCallSchema>;

/** Returns a request's headers unchanged, for a call that doesn't invoke an action. */
export const provesNothing: TProveRequest = (request) => Promise.resolve(request.headers);

/**
 * Reads an NDJSON body and yields one JSON object per line. A partial line is buffered until the rest of it arrives. The
 * last line is yielded whether or not it ends in a newline.
 *
 * It throws on a malformed line. JSON.stringify writes every line on this wire, so a line that doesn't parse came from
 * another writer. Skipping it would drop part of a response without an error.
 */
/** The refusal of a stream line that doesn't parse as JSON, naming the start of the line. */
export const streamLineNotJsonRefusal = (line: string): string => `stream carried a line that is not JSON: ${line.slice(0, 200)}`;
export async function* readNdjson<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T, void, unknown> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	const parse = (line: string): T => {
		try {
			return JSON.parse(line) as T;
		} catch {
			throw new Error(streamLineNotJsonRefusal(line));
		}
	};
	let buffer = "";
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			let idx = buffer.indexOf("\n");
			while (idx !== -1) {
				const line = buffer.slice(0, idx).trim();
				buffer = buffer.slice(idx + 1);
				if (line.length > 0) yield parse(line);
				idx = buffer.indexOf("\n");
			}
		}
		const tail = buffer.trim();
		if (tail.length > 0) yield parse(tail);
	} finally {
		try {
			await reader.cancel();
		} catch {
			/* already closed */
		}
	}
}

const SERVER_UNREACHABLE = "ServerUnreachable";

/**
 * A failure to reach a haibun host: the request didn't receive a response, so what it requested is unknown. A caller
 * reports it as the deployment's state (the reader is offline, or the host stopped). Every other failure, including an
 * error the host returns, is a fault.
 */
export class ServerUnreachable extends Error {
	constructor(
		readonly url: string,
		cause: unknown,
	) {
		super(`the server did not respond to ${url}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
		this.name = SERVER_UNREACHABLE;
	}
}

/** How deep in a failure's causes `inCauses` reads. */
const CAUSE_DEPTH = 8;

/** Whether a failure, or one of its causes, states `value` at `field`. */
function inCauses(err: unknown, field: "name" | "code", value: string): boolean {
	for (let e: unknown = err, depth = 0; e && depth < CAUSE_DEPTH; e = (e as { cause?: unknown }).cause, depth++) if ((e as Record<string, unknown>)[field] === value) return true;
	return false;
}

/** Whether a failure, or one of its causes, is a failure to reach a host. It reads the failure's name, since each bundle of
 *  a page holds its own copy of the class. */
export const isServerUnreachable = (err: unknown): boolean => inCauses(err, "name", SERVER_UNREACHABLE);

/** The code Node gives a connection that no process accepted. */
const CONNECTION_REFUSED = "ECONNREFUSED";

/** Whether a request failed because no process accepted its connection, so no host took it. A browser doesn't state why a fetch failed,
 *  so there this is false. */
export const isConnectionRefused = (err: unknown): boolean => inCauses(err, "code", CONNECTION_REFUSED);

/** A call to a remote host's step: its result where the host served it, or the reason it failed, which names the step and
 *  the host. */
export type TRemoteCall<T> = { served: true; result: T } | { served: false; reason: string; refusal?: TRpcRefusal };
