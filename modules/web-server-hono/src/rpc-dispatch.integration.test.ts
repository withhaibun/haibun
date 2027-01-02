import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { isDeepStrictEqual } from "node:util";
import { describe, it, expect, vi } from "vitest";
import {
	ACTION_BEGIN,
	ACTUALITY_HEADER,
	HandshakeSchema,
	SSE_ROUTE,
	actualityRefusal,
	CausedRefusal,
	readNdjson,
	streamRefusal,
	REFUSED_CALL_STATUS,
	REFUSED_INVOCATION,
	RELOAD,
	OF_FEATURE_ACTION,
	PROVE_KEY,
	RpcRefusalSchema,
	rpcEnvelope,
	REMEDY,
	StructuredRefusalSchema,
} from "@haibun/core/lib/rpc-wire.js";
import { actualityAt } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { unheldRefusal } from "@haibun/core/lib/domains/references.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { ActionSchema, FOLLOWS_THE_RUN, readAction, READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { STORE_METHOD_PREFIX, STORE_READ } from "@haibun/core/lib/domains/store-protocol.js";
import { GraphQuerySchema, PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import * as z from "zod";
import { aTurn, passWithDefaults, DEF_PROTO_OPTIONS, freePort } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { TEST_DOMAIN, declaresTestDomains, testDomainDefinitions } from "@haibun/core/lib/test/test-domains.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { nextSeqPath } from "@haibun/core/lib/step-dispatch.js";
import { LogEvent, OK, SUBSTEP_LEVEL, TRACE_SEQ_PATH, VERDICT, stepLevel } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, actionOKWithProducts, getFromRuntime, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper, { DOMAIN_FAKE_HOLDER, FAKE_DELEGATOR, FakeInvoker, SIGNING_AS_ITSELF, fakeGrant } from "@haibun/core/lib/test/fake-authority.js";
import WebServerStepper from "./web-server-stepper.js";
import { VISITORS_READ, visitorsCanRead } from "./domains/web-server.js";
import EveryCallerStepper, { everyCallerMay } from "./test/every-caller-stepper.js";
import { notARead, WEBSERVER } from "./domains/web-server.js";
import type { IWebServer } from "./ports.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { SHOW_STEP_DEFINITIONS_METHOD, SHOW_STEPS_ACTION, SHOW_STEPS_METHOD, readStepDefinitions, type TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { streamContext, type TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import { callerAt, inCall, readingAt, runInCall, turnBound } from "@haibun/core/lib/domains/capability-context.js";
import { twoTurnsRefusal } from "@haibun/core/lib/conversation/domains/egress-ceiling.js";
import type { TTurn } from "@haibun/core/lib/domains/turn.js";
import { TURN_HEADER, turnHeader } from "@haibun/core/lib/transport/domains/turn-header.js";
import { HOST_CALL_TIMING, RpcClient } from "@haibun/core/lib/transport/adapters/rpc-client.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import {
	Access,
	LinkRelations,
	NOTE_LABEL,
	PersistedVertexSchema,
	SEQ_PATH_LABEL,
	noteDomainDefinition,
	type AccessLevel,
	AccessQuery,
} from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_EDGE } from "@haibun/core/lib/seq-path.js";
import { bodyDomainDefinition } from "@haibun/core/lib/domains/resource-domains.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { TRANSPORT, type ITransport } from "./domains/transport.js";
import { DOMAIN_LINK, DOMAIN_NUMBER, DOMAIN_STEP_METHOD, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { StepMethodSchema, stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import { listenHttpOn } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { DeclaredQuorumSchema, declareQuorum } from "@haibun/core/lib/domains/quorum.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";

/** A family of protocol methods a test serves, and the action its method declares. */
/** Whether a response states the refusal of a caller that doesn't prove a key: the unproven cause, with proving a key as its remedy. */
const provesKeyLacked = ({ refused, remedy }: { refused?: unknown; remedy?: unknown }): boolean =>
	JSON.stringify({ refused, remedy }) === JSON.stringify({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });

/** The check that an address requires a sign-in, which sends a request to the address its call states. */
const SIGN_IN_CHECK_METHOD = stepMethodName(constructorName(new WebServerStepper()), "asksToSignIn");
const [PROBE_PREFIX, PROBE_NAME, PROBE_ACTION] = ["probe.", "held", "Probe:held"];
const PROBE_METHOD = `${PROBE_PREFIX}${PROBE_NAME}`;
/** A quorum that lists the action of the probe family's method, which then runs only as an invoked change request's call. */
const PROBE_QUORUM = DeclaredQuorumSchema.parse({
	required: 2,
	attesterKinds: [HOLDER_KIND.person],
	agentKeys: [],
	actions: [PROBE_ACTION],
	invokeStep: "Autonomic-invokeGranted",
	proposeStep: "Autonomic-proposeChange",
});

/** The step a reader's call runs as a reply to a question, and the action it requires. */
const REPLIES_METHOD = "PingStepper-repliesTo";
const REPLIES_ACTION = "PingStepper:replies";
/** The step that returns what the turn of its call opened at. */
const OPENED_AT_METHOD = "PingStepper-openedAt";

class PingStepper extends AStepper {
	description = "Steps that respond to a ping, one of them protected and one gated by an admin capability.";
	cycles = declaresTestDomains();
	steps = declareSteps({
		// A step states the level of what it returns, and one that states none returns at confidential. A ping returns nothing that a store holds, so every caller that reads unrestricted records is returned it.
		ping: {
			description: TEST_STEP,
			gwta: "ping",
			readsAt: Access.unrestricted,
			contract: { products: TEST_DOMAIN.pong, actionType: OUTSIDE_ACTION.send },
			action: async () => actionOKWithProducts({ pong: true }),
		},
		protectedPing: {
			description: TEST_STEP,
			gwta: "protected ping",
			capability: "PingStepper:protected",
			readsAt: Access.unrestricted,
			contract: { products: TEST_DOMAIN.pong, actionType: OUTSIDE_ACTION.send },
			action: async () => actionOKWithProducts({ pong: true }),
		},
		adminPing: { description: TEST_STEP, gwta: "admin ping", capability: "PingStepper:admin", action: async () => OK },
		repliesTo: {
			description: TEST_STEP,
			gwta: "replies to a question outside a model's turn",
			capability: REPLIES_ACTION,
			action: () =>
				inCall()?.askedIn !== undefined && inCall()?.ask === undefined ? Promise.resolve(OK) : Promise.resolve(actionNotOK(`the call states ${JSON.stringify(inCall())}`)),
		},
		readsAt: {
			description: TEST_STEP,
			gwta: "level this reads at",
			readsAt: Access.unrestricted,
			contract: { products: TEST_DOMAIN.readAt },
			action: async () => actionOKWithProducts({ at: readingAt() ?? "unbounded" }),
		},
		openedAt: {
			description: TEST_STEP,
			gwta: "level the turn of this opened at",
			readsAt: Access.unrestricted,
			contract: { products: TEST_DOMAIN.readAt },
			action: async () => actionOKWithProducts({ at: turnBound()?.ceiling ?? "unbounded" }),
		},
		serveProbe: {
			description: TEST_STEP,
			gwta: "serve the probe family",
			action: () => {
				const webserver = getFromRuntime<IWebServer>(this.getWorld().runtime, WEBSERVER);
				// A family's method returns what the call holds and the level at which it reads, inside the call.
				webserver.addRpcMethods(
					PROBE_PREFIX,
					{ description: "returns what a call holds" },
					{ [PROBE_NAME]: { action: ActionSchema.parse(PROBE_ACTION), handle: async () => ({ held: inCall()?.capabilityAction, at: readingAt() ?? "unbounded" }) } },
				);
				return OK;
			},
		},
		listProbeInQuorum: {
			description: TEST_STEP,
			gwta: "the quorum lists the probe action",
			action: () => {
				declareQuorum(this.getWorld().runtime, PROBE_QUORUM);
				return OK;
			},
		},
		holdOpen: {
			description: TEST_STEP,
			gwta: "hold open",
			capability: "PingStepper:protected",
			action: async () => {
				const stream = streamContext.getStore();
				if (!stream) return actionNotOK("held open only as a streamed call");
				stream.emit({ status: "held" });
				await new Promise((resolve) => stream.signal.addEventListener("abort", resolve, { once: true }));
				return OK;
			},
		},
	});
}

/** The header that follows the stream of the host at `base` for the actuality its handshake returns. */
const following = async (base: string): Promise<Record<string, string>> => ({ [ACTUALITY_HEADER]: await actualityAt(base) });

/** A call's envelope to `url`, stating the actuality that the handshake of the host at `url` returns. */
async function rpcBody(url: string, fields: { method: string } & Record<string, unknown>): Promise<string> {
	return JSON.stringify({ jsonrpc: "2.0", id: "1", params: {}, ...fields, actualityId: await actualityAt(new URL(url).origin) });
}

/** The steps a read of actuality's declarations at `url` shows as callable to its caller, signed by `holder` where one is named. */
async function shownSteps(url: string, holder?: string): Promise<TStepDefinition[]> {
	const body = await rpcBody(url, { method: SHOW_STEP_DEFINITIONS_METHOD, asks: "read" });
	const headers = { "content-type": "application/json" };
	const res = await fetch(url, {
		method: "POST",
		headers: holder ? await new FakeInvoker(holder).sign({ method: "POST", url, headers, body }, SHOW_STEPS_ACTION, SIGNING_AS_ITSELF) : headers,
		body,
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
	return readStepDefinitions(await res.json()).steps.filter((step) => step.callable);
}

/** A call to `method` at `url`, signed by `holder` for `action` where a holder is named, requesting a read at `readingAt`
 *  where it names one. */
async function postRpc(url: string, method: string, signer?: { holder: string; action: string }, readingAt?: string): Promise<Response> {
	const body = await rpcBody(url, { method, under: [0, 1, 1, 1], ...(readingAt ? { readingAt } : {}) });
	const headers = { "content-type": "application/json" };
	return fetch(url, {
		method: "POST",
		headers: signer ? await new FakeInvoker(signer.holder).sign({ method: "POST", url, headers, body }, signer.action, SIGNING_AS_ITSELF) : headers,
		body,
	});
}

/** The level at which a call of `url` read, where the host served it. */
async function readAtLevel(res: Response): Promise<string> {
	const data = (await res.json()) as { at?: string; error?: string };
	if (!res.ok || data.error) throw new Error(`the read was refused: ${res.status} ${JSON.stringify(data)}`);
	return String(data.at);
}

/** Open actuality's event stream at `url`, signed by `holder` for `action` where a holder is named, and return its status. */
async function openStream(base: string, signer?: { holder: string; action: string }): Promise<number> {
	const url = `${base}${SSE_ROUTE}`;
	const headers = {
		...(await following(base)),
		...(signer ? await new FakeInvoker(signer.holder).sign({ method: "GET", url, headers: {} }, signer.action, SIGNING_AS_ITSELF) : {}),
	};
	const stopped = new AbortController();
	const res = await fetch(url, { headers, signal: stopped.signal });
	stopped.abort();
	return res.status;
}

/** The id of the event that ends a following: sent last and at the least level, so every follower is sent it, after
 *  every event sent before it that it may read. */
const FOLLOWED_TO_HERE = "followed-to-here";
/** An event at each level, the least confidential first. */
const SENT_LEVELS = [Access.unrestricted, Access.disclosed, Access.confidential];
/** The levels of the events a follower that reads unrestricted records is sent: an opened event is read as an unrestricted one is. */
const SENT_TO_EVERYONE = [Access.unrestricted, Access.disclosed];

/**
 * Follow actuality's event stream at `url` as `signer`, send an event at each access level through `transport` and then
 * the end marker, and return the levels of the events the follower was sent. The stream subscribes before it responds,
 * so what is sent after the response arrives reaches it.
 */
async function levelsFollowed(base: string, signer: { holder: string; action: string }, transport: ITransport): Promise<string[]> {
	const url = `${base}${SSE_ROUTE}`;
	const headers = { ...(await following(base)), ...(await new FakeInvoker(signer.holder).sign({ method: "GET", url, headers: {} }, signer.action, SIGNING_AS_ITSELF)) };
	const stopped = new AbortController();
	const res = await fetch(url, { headers, signal: stopped.signal });
	if (res.status !== 200 || !res.body) throw new Error(`the stream responded ${res.status}`);
	const event = (id: string, accessLevel: AccessLevel) => LogEvent.parse({ id, timestamp: Date.now(), kind: "log", level: "info", message: id, accessLevel });
	for (const level of SENT_LEVELS) transport.sendEvent(event(level, level));
	transport.sendEvent(event(FOLLOWED_TO_HERE, Access.unrestricted));
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	const sent: string[] = [];
	let held = "";
	for (;;) {
		const { value, done } = await reader.read();
		if (done) throw new Error("the stream ended before the end of the following");
		held += decoder.decode(value, { stream: true });
		const messages = held.split("\n\n");
		held = messages.pop() ?? "";
		for (const message of messages) {
			const data = message.split("\n").find((line) => line.startsWith("data: "));
			if (!data) continue;
			const id = (JSON.parse(data.slice("data: ".length)) as { event: { id: string } }).event.id;
			if (id === FOLLOWED_TO_HERE) {
				stopped.abort();
				return sent;
			}
			sent.push(id);
		}
	}
}

class RpcVerifyStepper extends AStepper {
	description = "Steps that call a run over RPC and check what it returns.";
	// The questions a reply names are Notes, each with the Body it owns.
	cycles = { getConcerns: () => ({ domains: [...testDomainDefinitions, noteDomainDefinition, bodyDomainDefinition] }) };
	private heldStream?: ReadableStreamDefaultReader<Uint8Array>;
	private heldCall?: AsyncGenerator<TStreamChunk>;
	steps = declareSteps({
		featureCallLevel: {
			description: TEST_STEP,
			gwta: `rpc call at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} records a feature's step at the step level and a page's at trace`,
			action: async ({ url, holder }) => {
				const store = this.getWorld().shared.getStore();
				const levelOf = async (ofFeature: boolean) => {
					const body = await rpcBody(String(url), { method: "PingStepper-ping", under: [0, 1, 1, 1], ...(ofFeature ? { ofFeature: true } : {}) });
					const headers = { "content-type": "application/json" };
					const res = await fetch(String(url), {
						method: "POST",
						headers: await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, "PingStepper:ping", SIGNING_AS_ITSELF),
						body,
					});
					const answered = (await res.json()) as { error?: string; _record?: { id: string } };
					if (answered._record === undefined) throw new Error(`the call didn't run: ${String(answered.error)}`);
					return (await recordOf(store, SEQ_PATH_LABEL, answered._record.id, AccessQuery.all))?.[SEQ_PATH_FIELD.level];
				};
				const [feature, page] = [await levelOf(true), await levelOf(false)];
				return feature === stepLevel(false) && page === SUBSTEP_LEVEL ? OK : actionNotOK(`a feature's step is at ${String(feature)} and a page's at ${String(page)}`);
			},
		},
		pageCallInTurn: {
			description: TEST_STEP,
			gwta: `rpc call at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} runs in the turn its page's header states`,
			action: async ({ url, holder }) => {
				const [reading, publicly]: [TTurn, TTurn] = [aTurn(Access.confidential), aTurn(Access.unrestricted)];
				const [inGroup, inAnother]: [TTurn, TTurn] = [
					{ ...reading, audience: "a group" },
					{ ...reading, audience: "another group" },
				];
				/** The turn a call runs in, by what its header and its envelope state one, or what refuses it. */
				const opened = async (header?: TTurn, turn?: TTurn) => {
					const body = await rpcBody(String(url), { id: JSON.stringify([header, turn]), method: OPENED_AT_METHOD, under: [0, 1, 1, 1], ...(turn === undefined ? {} : { turn }) });
					const headers = { "content-type": "application/json" };
					const signed = await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, readAction(Access.unrestricted), SIGNING_AS_ITSELF);
					const stated: Record<string, string> = header === undefined ? {} : { [TURN_HEADER]: turnHeader(header) };
					const answered = await fetch(String(url), { method: "POST", headers: { ...signed, ...stated }, body });
					return answered.ok ? await readAtLevel(answered) : RpcRefusalSchema.parse(await answered.json()).error;
				};
				expect({
					headerAlone: await opened(reading),
					neither: await opened(),
					headerBroader: await opened(reading, publicly),
					envelopeBroader: await opened(publicly, reading),
					notCompared: await opened(inGroup, inAnother),
				}).toEqual({
					headerAlone: Access.confidential,
					neither: "unbounded",
					headerBroader: Access.confidential,
					envelopeBroader: Access.confidential,
					notCompared: `${OPENED_AT_METHOD}: ${twoTurnsRefusal([inAnother, inGroup])}`,
				});
				return OK;
			},
		},
		featureCallRefused: {
			description: TEST_STEP,
			gwta: `rpc call at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} stating it runs a feature's step is refused`,
			action: async ({ url, holder }) => {
				const body = await rpcBody(String(url), { method: "PingStepper-ping", under: [0, 1, 1, 1], ofFeature: true });
				const headers = { "content-type": "application/json" };
				const res = await fetch(String(url), {
					method: "POST",
					headers: await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, "PingStepper:ping", SIGNING_AS_ITSELF),
					body,
				});
				const answered = (await res.json()) as { error?: string };
				return answered.error?.includes(OF_FEATURE_ACTION) ? OK : actionNotOK(`a call stating ofFeature without ${OF_FEATURE_ACTION} returned ${JSON.stringify(answered)}`);
			},
		},
		remoteTurnNamesNoQuestion: {
			description: TEST_STEP,
			gwta: `rpc call at {url: ${DOMAIN_LINK}} in another instance's turn naming a Note {holder: ${DOMAIN_FAKE_HOLDER}} didn't write isn't recorded as a reply to it`,
			action: async ({ url, holder }) => {
				const store = this.getWorld().shared.getStore();
				const note = await store.merge({
					"@type": NOTE_LABEL,
					author: "another-key",
					body: "another key's question",
					generatedAtTime: recordTime(this.getWorld()),
					accessLevel: Access.unrestricted,
				});
				const body = await rpcBody(String(url), { method: "PingStepper-ping", under: [0, 1, 1, 1], ask: note });
				const headers = { "content-type": "application/json" };
				const res = await fetch(String(url), {
					method: "POST",
					headers: await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, "PingStepper:ping", SIGNING_AS_ITSELF),
					body,
				});
				const answered = (await res.json()) as { error?: string; _record?: { id: string } };
				if (answered._record === undefined) return actionNotOK(`the call didn't run: ${String(answered.error)}`);
				const step = await recordOf(store, SEQ_PATH_LABEL, answered._record.id, AccessQuery.all);
				return step?.[SEQ_PATH_EDGE.askedIn] === undefined ? OK : actionNotOK(`the step's record replies to ${String(step[SEQ_PATH_EDGE.askedIn])}`);
			},
		},
		repliesOnlyToOwnQuestion: {
			description: TEST_STEP,
			gwta: `rpc call at {url: ${DOMAIN_LINK}} replies to a question {holder: ${DOMAIN_FAKE_HOLDER}} wrote, and is refused a reply to another's question and an unsigned reply`,
			action: async ({ url, holder }) => {
				const store = this.getWorld().shared.getStore();
				const question = (author: string) =>
					store.merge({ "@type": NOTE_LABEL, author, body: `written by ${author}`, generatedAtTime: recordTime(this.getWorld()), accessLevel: Access.unrestricted });
				const [own, another] = [await question(String(holder)), await question("another-key")];
				const reply = async (askedIn: string, signed: boolean) => {
					const body = await rpcBody(String(url), { method: REPLIES_METHOD, under: [0, 1, 1, 1], askedIn });
					const headers = { "content-type": "application/json" };
					const res = await fetch(String(url), {
						method: "POST",
						headers: signed ? await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, REPLIES_ACTION, SIGNING_AS_ITSELF) : headers,
						body,
					});
					return StructuredRefusalSchema.partial().parse(await res.json());
				};
				const [toOwn, toAnothers, unsigned] = [await reply(own, true), await reply(another, true), await reply(own, false)];
				if (toOwn.error !== undefined) return actionNotOK(`a reply to the signer's question was refused: ${toOwn.error}`);
				if (toAnothers.refused?.cause !== REFUSAL_CAUSE.unheld) return actionNotOK(`a reply to another's question wasn't refused for it: ${String(toAnothers.error)}`);
				return unsigned.refused?.cause === REFUSAL_CAUSE.unproven ? OK : actionNotOK(`an unsigned reply wasn't refused for its proof: ${String(unsigned.error)}`);
			},
		},
		shownStepsPresentingNothing: {
			description: TEST_STEP,
			gwta: `steps shown at {url: ${DOMAIN_LINK}} presenting nothing include {included: ${DOMAIN_STEP_METHOD}}`,
			action: async ({ url, included }) => {
				const methods = (await shownSteps(String(url))).map((step): string => step.method);
				return methods.includes(String(included)) ? OK : actionNotOK(`"${String(included)}" not in [${methods.join(", ")}]`);
			},
		},
		shownStepsToHolder: {
			description: TEST_STEP,
			gwta: `steps shown at {url: ${DOMAIN_LINK}} to {holder: ${DOMAIN_FAKE_HOLDER}} include {included: ${DOMAIN_STEP_METHOD}} and not {excluded: ${DOMAIN_STEP_METHOD}}`,
			action: async ({ url, holder, included, excluded }) => {
				const shown = await shownSteps(String(url), String(holder));
				const methods = shown.map((step): string => step.method);
				if (!methods.includes(String(included))) return actionNotOK(`"${String(included)}" not in [${methods.join(", ")}]`);
				return methods.includes(String(excluded)) ? actionNotOK(`"${String(excluded)}" is shown to ${String(holder)}, who may not call it`) : OK;
			},
		},
		rpcCallSucceeds: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} with method {method: ${DOMAIN_STEP_METHOD}} succeeds`,
			action: async ({ url, method }) => {
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1] }),
				});
				if (!res.ok) return actionNotOK(`HTTP ${res.status}`);
				const data = await res.json();
				if (data.error) return actionNotOK(data.error);
				return OK;
			},
		},
		otherActualityRefused: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} and its event stream are refused for another actuality, naming the one it holds`,
			action: async ({ url }) => {
				const base = new URL(String(url)).origin;
				const other = crypto.randomUUID();
				const refused = actualityRefusal(other, await actualityAt(base));
				const body = rpcEnvelope({ id: "1", method: "PingStepper-ping", params: {}, actualityId: other });
				const called = RpcRefusalSchema.parse(await (await fetch(String(url), { method: "POST", headers: { "Content-Type": "application/json" }, body })).json());
				const streamed = await fetch(`${base}${SSE_ROUTE}`, { headers: { [ACTUALITY_HEADER]: other } });
				const streamRefusal = RpcRefusalSchema.parse(await streamed.json());
				if (!refused || !called.error.includes(refused.error) || JSON.stringify(called.remedy) !== JSON.stringify(RELOAD.actuality))
					return actionNotOK(`the call wasn't refused naming the actuality held, offering to read it again: ${JSON.stringify(called)}`);
				return streamed.status === 400 && JSON.stringify(streamRefusal) === JSON.stringify(RpcRefusalSchema.parse(refused))
					? OK
					: actionNotOK(`the stream responded ${streamed.status}: ${JSON.stringify(streamRefusal)}`);
			},
		},
		rpcReadOfStepRefused: {
			description: TEST_STEP,
			gwta: `rpc read at {url: ${DOMAIN_LINK}} of {method: ${DOMAIN_STEP_METHOD}} is refused`,
			action: async ({ url, method }) => {
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1], asks: "read" }),
				});
				const data = await res.json();
				if (res.status !== REFUSED_CALL_STATUS) return actionNotOK(`served a read of a step that doesn't declare itself a read: HTTP ${res.status}`);
				return isDeepStrictEqual(data, notARead(String(method))) ? OK : actionNotOK(`refused without stating why: ${JSON.stringify(data)}`);
			},
		},
		rpcReadOfUncallableRefusedAlike: {
			description: TEST_STEP,
			gwta: `rpc read at {url: ${DOMAIN_LINK}} of {method: ${DOMAIN_STEP_METHOD}} without a capability invocation is refused as a call outside its capabilities`,
			action: async ({ url, method }) => {
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1], asks: "read" }),
				});
				const data = (await res.json()) as { refused?: unknown; remedy?: unknown };
				return res.status === REFUSED_CALL_STATUS && provesKeyLacked(data)
					? OK
					: actionNotOK(`Expected the unproven cause and ${PROVE_KEY.do}, got ${res.status} ${JSON.stringify(data)}`);
			},
		},
		rpcReadOfStepAnswered: {
			description: TEST_STEP,
			gwta: `rpc read at {url: ${DOMAIN_LINK}} of {method: ${DOMAIN_STEP_METHOD}} is answered`,
			action: async ({ url, method }) => {
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1], asks: "read" }),
				});
				const data = (await res.json()) as { error?: string };
				if (!res.ok || data.error) return actionNotOK(`refused a read of a step that declares itself one: ${res.status} ${JSON.stringify(data)}`);
				return OK;
			},
		},
		rpcCallRefusedUnauthenticated: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} with method {method: ${DOMAIN_STEP_METHOD}} presenting authority without a registered verifier is refused unauthenticated`,
			action: async ({ url, method }) => {
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json", "capability-invocation": `zcap capability="urn:uuid:x",action="PingStepper:protected"` },
					body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1] }),
				});
				const data = await res.json();
				if (res.status !== REFUSED_INVOCATION) return actionNotOK(`Expected HTTP ${REFUSED_INVOCATION}, got ${res.status}: ${JSON.stringify(data)}`);
				if (data.pong !== undefined) return actionNotOK(`the step ran: ${JSON.stringify(data)}`);
				return String(data.error).includes("no verifier is registered to check it") ? OK : actionNotOK(`Expected the refusal to state why, got ${JSON.stringify(data)}`);
			},
		},
		rpcCallSucceedsSigned: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} with method {method: ${DOMAIN_STEP_METHOD}} succeeds when signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}}`,
			action: async ({ url, method, holder, action }) => {
				const res = await postRpc(String(url), String(method), { holder: String(holder), action: String(action) });
				if (!res.ok) return actionNotOK(`HTTP ${res.status}: ${await res.text()}`);
				const data = await res.json();
				if (data.error) return actionNotOK(data.error);
				return data.pong === true ? OK : actionNotOK(`Expected the protected ping to return pong, got ${JSON.stringify(data)}`);
			},
		},
		rpcCallDeniedForCapability: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} with method {method: ${DOMAIN_STEP_METHOD}} is denied for capability {capability: ${TEST_DOMAIN.action}} when signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}}`,
			action: async ({ url, method, capability, holder, action }) => {
				const res = await postRpc(String(url), String(method), { holder: String(holder), action: String(action) });
				const data = await res.json();
				if (res.status !== REFUSED_CALL_STATUS) return actionNotOK(`Expected HTTP ${REFUSED_CALL_STATUS}, got ${res.status}`);
				if (typeof data.error !== "string" || !data.error.includes(`the caller isn't allowed the action ${String(capability)}`)) {
					return actionNotOK(`Expected capability error, got ${JSON.stringify(data)}`);
				}
				return data.delegator === FAKE_DELEGATOR ? OK : actionNotOK(`Expected the key to request the action from, got ${JSON.stringify(data)}`);
			},
		},
		rpcRefusedPresentingNothing: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} with method {method: ${DOMAIN_STEP_METHOD}} without a capability invocation is refused`,
			action: async ({ url, method }) => {
				const res = await postRpc(String(url), String(method));
				const data = (await res.json()) as { refused?: unknown; remedy?: unknown };
				return res.status === REFUSED_CALL_STATUS && provesKeyLacked(data)
					? OK
					: actionNotOK(`Expected the unproven cause and ${PROVE_KEY.do}, got ${res.status} ${JSON.stringify(data)}`);
			},
		},
		signInCheckRefused: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} checking the sign-in at {address: ${DOMAIN_LINK}} without a capability invocation is refused`,
			action: async ({ url, address }) => {
				const body = await rpcBody(String(url), { method: SIGN_IN_CHECK_METHOD, params: { address: String(address) }, under: [0, 1, 1, 1] });
				const res = await fetch(String(url), { method: "POST", headers: { "content-type": "application/json" }, body });
				const data = (await res.json()) as { refused?: unknown; remedy?: unknown };
				return res.status === REFUSED_CALL_STATUS && provesKeyLacked(data) ? OK : actionNotOK(`the check was served: ${res.status} ${JSON.stringify(data)}`);
			},
		},
		rpcUnknownSigned: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} with method {method: ${DOMAIN_STEP_METHOD}} is unknown when signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}}`,
			action: async ({ url, method, holder, action }) => {
				const res = await postRpc(String(url), String(method), { holder: String(holder), action: String(action) });
				const data = (await res.json()) as { error?: string };
				const expected = refusal(String(method), undefined, { delegate: String(holder) }).error;
				return res.status === REFUSED_CALL_STATUS && data.error === expected ? OK : actionNotOK(`Expected "${expected}", got ${res.status} ${JSON.stringify(data)}`);
			},
		},
		probeHolds: {
			description: TEST_STEP,
			gwta: `probe family at {url: ${DOMAIN_LINK}} presenting nothing holds what is allowed and reads at {level: ${TEST_DOMAIN.accessLevel}}`,
			action: async ({ url, level }) => {
				const answered = (await (await postRpc(String(url), PROBE_METHOD)).json()) as { held?: unknown; at?: string };
				const held = [answered.held].flat();
				return held.includes(PROBE_ACTION) && answered.at === String(level) ? OK : actionNotOK(`held ${JSON.stringify(answered)}`);
			},
		},
		probeUninvoked: {
			description: TEST_STEP,
			gwta: `probe family at {url: ${DOMAIN_LINK}} is refused outside an invoked change request`,
			action: async ({ url }) => {
				// Its own id makes it another call than the one served before the quorum listed the action, whose outcome a repeated send reads.
				const body = await rpcBody(String(url), { id: "uninvoked", method: PROBE_METHOD, under: [0, 1, 1, 1] });
				const answered = (await (await fetch(String(url), { method: "POST", headers: { "content-type": "application/json" }, body })).json()) as {
					refused?: unknown;
					remedy?: unknown;
				};
				const { refused, remedy } = answered;
				const uninvoked = { refused: { cause: REFUSAL_CAUSE.uninvoked, requires: PROBE_QUORUM.invokeStep }, remedy: { do: REMEDY.call, step: PROBE_QUORUM.proposeStep } };
				return isDeepStrictEqual({ refused, remedy }, uninvoked) ? OK : actionNotOK(`the quorum doesn't govern the method: ${JSON.stringify(answered)}`);
			},
		},
		probeNotARead: {
			description: TEST_STEP,
			gwta: `probe family at {url: ${DOMAIN_LINK}} refuses a read`,
			action: async ({ url }) => {
				const body = await rpcBody(String(url), { method: PROBE_METHOD, under: [0, 1, 1, 1], asks: "read" });
				const data = await (await fetch(String(url), { method: "POST", headers: { "Content-Type": "application/json" }, body })).json();
				return isDeepStrictEqual(data, notARead(PROBE_METHOD)) ? OK : actionNotOK(`the refusal isn't whole: ${JSON.stringify(data)}`);
			},
		},
		rpcReadsAtPresentingNothing: {
			description: TEST_STEP,
			gwta: `rpc read at {url: ${DOMAIN_LINK}} presenting nothing reads at {level: ${TEST_DOMAIN.accessLevel}}`,
			action: async ({ url, level }) => {
				const at = await readAtLevel(await postRpc(String(url), "PingStepper-readsAt"));
				return at === String(level) ? OK : actionNotOK(`read at ${at}`);
			},
		},
		rpcReadsAtSigned: {
			description: TEST_STEP,
			gwta: `rpc read at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} reads at {level: ${TEST_DOMAIN.accessLevel}}`,
			action: async ({ url, holder, action, level }) => {
				const at = await readAtLevel(await postRpc(String(url), "PingStepper-readsAt", { holder: String(holder), action: String(action) }));
				return at === String(level) ? OK : actionNotOK(`read at ${at}`);
			},
		},
		rpcReadsAtAsked: {
			description: TEST_STEP,
			gwta: `rpc read asking for {asked: ${TEST_DOMAIN.accessLevel}} at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} reads at {level: ${TEST_DOMAIN.accessLevel}}`,
			action: async ({ url, holder, action, asked, level }) => {
				const at = await readAtLevel(await postRpc(String(url), "PingStepper-readsAt", { holder: String(holder), action: String(action) }, String(asked)));
				return at === String(level) ? OK : actionNotOK(`read at ${at}`);
			},
		},
		streamAnswers: {
			description: TEST_STEP,
			gwta: `event stream at {url: ${DOMAIN_LINK}} presenting nothing answers {status: ${DOMAIN_NUMBER}}`,
			action: async ({ url, status }) => {
				const answered = await openStream(String(url));
				return answered === Number(status) ? OK : actionNotOK(`responded ${answered}`);
			},
		},
		streamAnswersSigned: {
			description: TEST_STEP,
			gwta: `event stream at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} answers {status: ${DOMAIN_NUMBER}}`,
			action: async ({ url, holder, action, status }) => {
				const answered = await openStream(String(url), { holder: String(holder), action: String(action) });
				return answered === Number(status) ? OK : actionNotOK(`responded ${answered}`);
			},
		},
		streamSendsLevels: {
			description: TEST_STEP,
			gwta: `event stream at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} is sent the events at {levels: ${TEST_DOMAIN.accessLevels}}`,
			action: async ({ url, holder, action, levels }) => {
				const transport = this.getWorld().runtime[TRANSPORT] as ITransport;
				const sent = await levelsFollowed(String(url), { holder: String(holder), action: String(action) }, transport);
				return sent.join(",") === String(levels) ? OK : actionNotOK(`the follower was sent the events at levels [${sent.join(",")}]`);
			},
		},
		holdEventStream: {
			description: TEST_STEP,
			gwta: `event stream at {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} is held open`,
			action: async ({ url, holder, action }) => {
				const at = `${String(url)}${SSE_ROUTE}`;
				const headers = {
					...(await following(String(url))),
					...(await new FakeInvoker(String(holder)).sign({ method: "GET", url: at, headers: {} }, String(action), SIGNING_AS_ITSELF)),
				};
				const res = await fetch(at, { headers });
				if (res.status !== 200 || !res.body) return actionNotOK(`the stream responded ${res.status}`);
				this.heldStream = res.body.getReader();
				return OK;
			},
		},
		heldEventStreamEnds: {
			description: TEST_STEP,
			gwta: "held event stream ends",
			action: async () => {
				const reader = this.heldStream;
				if (!reader) return actionNotOK("an event stream isn't held");
				while (!(await reader.read()).done);
				return OK;
			},
		},
		holdStreamedCall: {
			description: TEST_STEP,
			gwta: `streamed call at {url: ${DOMAIN_LINK}} to {method: ${DOMAIN_STEP_METHOD}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} is held open`,
			action: async ({ url, method, holder, action }) => {
				const body = await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1], stream: true });
				const headers = { "content-type": "application/json" };
				const res = await fetch(String(url), {
					method: "POST",
					headers: await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, String(action), SIGNING_AS_ITSELF),
					body,
				});
				if (!res.body) return actionNotOK(`the call responded ${res.status} without a stream`);
				this.heldCall = readNdjson<TStreamChunk>(res.body);
				const first = await this.heldCall.next();
				return first.value?.status === "held" ? OK : actionNotOK(`the call was not held open: ${JSON.stringify(first.value)}`);
			},
		},
		heldCallEnds: {
			description: TEST_STEP,
			gwta: `held streamed call ends with {reason: ${DOMAIN_TEXT}}`,
			action: async ({ reason }) => {
				if (!this.heldCall) return actionNotOK("a streamed call isn't held");
				const rest: TStreamChunk[] = [];
				for await (const chunk of this.heldCall) rest.push(chunk);
				return rest.at(-1)?.error === String(reason) ? OK : actionNotOK(`ended with ${JSON.stringify(rest)}`);
			},
		},
		rpcOldFormatIgnored: {
			description: TEST_STEP,
			gwta: `rpc old format to {url: ${DOMAIN_LINK}} is not dispatched`,
			action: async ({ url }) => {
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ type: "rpc", id: "1", method: SHOW_STEPS_METHOD, params: {} }),
				});
				const data = await res.json();
				// The old format doesn't parse as a JSON-RPC 2.0 request, so it is refused and a handler doesn't process it.
				if ("steps" in data) return actionNotOK("the old format was dispatched");
				return OK;
			},
		},
	});
}

/** What every caller may do in a case where each may ping: the step, and the read of the unrestricted level that the step states of what it returns. */
const PING_ALLOWED = `PingStepper:ping,${readAction(Access.unrestricted)}`;

function makeOptions(port: number) {
	return { ...DEF_PROTO_OPTIONS, moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(WebServerStepper, "RPC")]: "true" } };
}

/** Returns `feature` with every caller allowed `actions` without a proof. */
const allowing = (actions: string, feature: { path: string; content: string }) => ({ ...feature, content: `${everyCallerMay(actions)}\n${feature.content}` });

/** Returns `feature` on a site that lets a visitor read its unrestricted records. */
const visited = (feature: { path: string; content: string }) => ({ ...feature, content: `${visitorsCanRead(VISITORS_READ.unrestricted)}\n${feature.content}` });

/** What actuality narrated about the calls it served, so a case can state which of them it narrates. */
const narrated: string[] = [];

class ReadStepper extends AStepper {
	description = "A step that declares itself a read, and a step that checks which RPC calls actuality narrated.";
	override async setWorld(world: Parameters<AStepper["setWorld"]>[0], steppers: Parameters<AStepper["setWorld"]>[1]) {
		await super.setWorld(world, steppers);
		narrated.length = 0;
		world.eventLogger.subscribe(
			(event) => {
				const said = (event as { message?: unknown }).message;
				if (typeof said === "string" && said.startsWith("RPC: ")) narrated.push(said);
			},
			{ kinds: ["log"] },
		);
	}

	steps = declareSteps({
		asked: { description: TEST_STEP, gwta: "run is asked what it holds", contract: {}, readsAt: Access.unrestricted, action: () => Promise.resolve(OK) },
		viewed: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "run is viewed", contract: { actionType: OUTSIDE_ACTION.view }, action: () => Promise.resolve(OK) },
		unnarrated: {
			description: TEST_STEP,
			gwta: `run didn't narrate {method: ${DOMAIN_STEP_METHOD}}`,
			action: ({ method }) =>
				Promise.resolve(narrated.some((line) => line.includes(String(method))) ? actionNotOK(`serving ${String(method)} was narrated: ${JSON.stringify(narrated)}`) : OK),
		},
		narratedCalls: {
			description: TEST_STEP,
			gwta: "run narrated the calls that acted on it or viewed it and not the call that read it",
			action: () => {
				const named = (method: string) => narrated.filter((line) => line.includes(method)).length;
				if (named("ReadStepper-asked") > 0) return Promise.resolve(actionNotOK(`serving a read was narrated: ${JSON.stringify(narrated)}`));
				const recorded = named("PingStepper-ping") > 0 && named("ReadStepper-viewed") > 0;
				return Promise.resolve(recorded ? OK : actionNotOK(`serving an act or a view was not narrated: ${JSON.stringify(narrated)}`));
			},
		},
	});
}

const NOTICE_LABEL = "TestNotice";
const NOTICE_ID = "notice-1";
const NOTICE_COUNT_ACTION = "NoticeStepper:count";
const NOTICE_COUNT_METHOD = "NoticeStepper-countNotices";
const STORE_READ_METHOD = `${STORE_METHOD_PREFIX}readRecords`;
const READS_PUBLIC = readAction(Access.unrestricted);

/** An unrestricted record, a step that counts its records without declaring itself a read, and the requests that read them. */
class NoticeStepper extends AStepper {
	description = "Holds an unrestricted notice and reads it through a step and through the store's protocol.";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["test-notice"],
					schema: PersistedVertexSchema.extend({ id: z.string() }),
					description: "A notice anyone may read",
					topology: { persistedAs: NOTICE_LABEL, identity: MADE_HERE, id: "id", accessLevel: Access.unrestricted, properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
			],
		}),
	};
	steps = declareSteps({
		holdsNotice: {
			description: TEST_STEP,
			exact: "unrestricted notice is held",
			action: async () => {
				await this.getWorld().shared.getStore().merge({ accessLevel: Access.unrestricted, "@type": NOTICE_LABEL, id: NOTICE_ID });
				return OK;
			},
		},
		countNotices: {
			description: TEST_STEP,
			exact: "count the notices",
			capability: NOTICE_COUNT_ACTION,
			contract: { products: TEST_DOMAIN.count },
			action: async () =>
				actionOKWithProducts({
					count: (
						await this.getWorld()
							.shared.getStore()
							.readRecords(GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: NOTICE_LABEL, bound: pageBound(PAGE_ROWS) }))
					).vertices.length,
				}),
		},
		refusedWithoutRead: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} without a capability invocation is refused with the read action it lacks`,
			action: async ({ url }) => {
				const method = String(url).slice(String(url).lastIndexOf("/") + 1);
				const params = method === STORE_READ_METHOD ? { query: { label: NOTICE_LABEL, accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) } } : {};
				const res = await fetch(String(url), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: await rpcBody(String(url), { method, under: [0, 1, 1, 1], params }),
				});
				const text = await res.text();
				if (text.includes(NOTICE_ID) || text.includes('"count":1')) return actionNotOK(`a caller without a read action read the notice: ${res.status} ${text}`);
				const remedy = RpcRefusalSchema.safeParse(JSON.parse(text)).data?.remedy;
				return remedy?.do === "request" && remedy.action === READS_PUBLIC ? OK : actionNotOK(`the refusal doesn't request ${READS_PUBLIC}: ${res.status} ${text}`);
			},
		},
		refusedAtGate: {
			description: TEST_STEP,
			gwta: `rpc call to {url: ${DOMAIN_LINK}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} is refused at its gate, which records the step it refused for lacking {action: ${DOMAIN_TEXT}}, and an unsigned call is refused without a record`,
			action: async ({ url, holder, action }) => {
				const method = String(url).slice(String(url).lastIndexOf("/") + 1);
				const called = async (signed: boolean) => {
					const body = await rpcBody(String(url), { method, under: [0, 1, 1, 2], params: {} });
					const headers = { "Content-Type": "application/json" };
					const res = await fetch(String(url), {
						method: "POST",
						headers: signed ? await new FakeInvoker(String(holder)).sign({ method: "POST", url: String(url), headers, body }, READS_PUBLIC, SIGNING_AS_ITSELF) : headers,
						body,
					});
					return RpcRefusalSchema.parse(await res.json());
				};
				const refused = await called(true);
				if (refused.step === undefined) return actionNotOK(`the refusal doesn't name the record of the step it refused: ${JSON.stringify(refused)}`);
				const record = await recordOf(this.getWorld().shared.getStore(), SEQ_PATH_LABEL, refused.step, AccessQuery.all);
				const holds = record?.[SEQ_PATH_FIELD.verdict] === VERDICT.unknown && String(record[SEQ_PATH_FIELD.error]).includes(String(action));
				if (!holds) return actionNotOK(`the record of the refused step doesn't state its refusal: ${JSON.stringify(record)}`);
				const named = "delegator" in refused && refused.delegator === FAKE_DELEGATOR && !JSON.stringify(record).includes(FAKE_DELEGATOR);
				if (!named) return actionNotOK(`the response to the caller alone names the key to request the action from: ${JSON.stringify({ refused, record })}`);
				const unsigned = await called(false);
				if ("delegator" in unsigned) return actionNotOK(`an unsigned call's refusal names a key: ${JSON.stringify(unsigned)}`);
				return unsigned.step === undefined ? OK : actionNotOK(`an unsigned call's refusal names a record, which shows the step exists: ${JSON.stringify(unsigned)}`);
			},
		},
	});
}

const [MINUTE_LABEL, BALLOT_LABEL] = ["TestMinute", "TestBallot"];
const KEPT_COUNT_ACTION = "KeptStepper:count";
const KEPT_COUNT_METHOD = "KeptStepper-countKept";
const DOMAIN_KEPT_LABEL = "test-kept-label";
/** A type whose every record is confidential. */
const keptDomain = (label: string) =>
	declareDomain({
		selectors: [label.toLowerCase()],
		schema: PersistedVertexSchema.extend({ id: z.string() }),
		description: "A confidential record this instance holds",
		topology: { persistedAs: label, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
	});

/** Confidential records of two types, a step that counts those of one of them, and a component on another instance that calls it. */
class KeptStepper extends AStepper {
	description = "Holds a confidential minute and a confidential ballot, and calls itself as a component of another instance does.";
	cycles = {
		getConcerns: () => ({
			domains: [
				keptDomain(MINUTE_LABEL),
				keptDomain(BALLOT_LABEL),
				declareDomain({ selectors: [DOMAIN_KEPT_LABEL], schema: z.enum([MINUTE_LABEL, BALLOT_LABEL]), description: "One of the two types" }),
			],
		}),
	};
	steps = declareSteps({
		holdsBoth: {
			description: TEST_STEP,
			exact: "a confidential minute and a confidential ballot are held",
			action: async () => {
				const store = this.getWorld().shared.getStore();
				for (const label of [MINUTE_LABEL, BALLOT_LABEL]) await store.merge({ accessLevel: Access.confidential, "@type": label, id: `${label}-1` });
				return OK;
			},
		},
		countKept: {
			description: TEST_STEP,
			gwta: `count the confidential records of {label: ${DOMAIN_KEPT_LABEL}}`,
			capability: KEPT_COUNT_ACTION,
			readsRecordsAt: Access.confidential,
			contract: { products: TEST_DOMAIN.count },
			action: async ({ label }) => {
				const query = GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: String(label), bound: pageBound(PAGE_ROWS) });
				return actionOKWithProducts({ count: (await this.getWorld().shared.getStore().readRecords(query)).vertices.length });
			},
		},
		componentCounts: {
			description: TEST_STEP,
			gwta: `a component elsewhere that reads {read: ${DOMAIN_KEPT_LABEL}} counts {count: ${DOMAIN_NUMBER}} of {label: ${DOMAIN_KEPT_LABEL}} at {url: ${DOMAIN_LINK}} as {holder: ${DOMAIN_FAKE_HOLDER}}`,
			action: async ({ read, count, label, url, holder }) => {
				const client = new RpcClient({ baseUrl: String(url), sign: new FakeInvoker(String(holder)).signer, timing: HOST_CALL_TIMING, fetchImpl: fetch });
				const component = callerAt({ held: [readAction(Access.confidential)], principal: undefined, reads: [String(read)] });
				const counted = await runInCall(component, () =>
					client.call(KEPT_COUNT_METHOD, { label: String(label) }, z.object({ count: z.number() }), undefined, { action: KEPT_COUNT_ACTION }),
				);
				return counted.count === Number(count) ? OK : actionNotOK(`the component counted ${counted.count}`);
			},
		},
	});
}

const steppers = [WebServerStepper, PingStepper, RpcVerifyStepper, ReadStepper, Haibun, LogicStepper];
/** The steppers with a stand-in authority, for a case whose caller signs what it calls. */
const signedSteppers = [AuthorityStepper, FakeAuthorityStepper, ...steppers];

describe("RPC dispatch via WebServerStepper", () => {
	it("refuses each read of records to a caller that doesn't hold a read action, through a step and through the store's protocol", async () => {
		const port = await freePort();
		const base = `http://localhost:${port}/rpc`;
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-without-read"
unrestricted notice is held
rpc call to "${base}/${NOTICE_COUNT_METHOD}" without a capability invocation is refused with the read action it lacks
rpc call to "${base}/${STORE_READ_METHOD}" without a capability invocation is refused with the read action it lacks
`,
		};
		const result = await passWithDefaults([allowing(`${NOTICE_COUNT_ACTION},${STORE_READ}`, feature)], [...steppers, NoticeStepper, EveryCallerStepper], makeOptions(port));
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("refuses a call and a stream that state another actuality than the one the instance holds", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "other-actuality"
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" and its event stream are refused for another actuality, naming the one it holds
`,
		};
		const result = await passWithDefaults([allowing(`PingStepper:ping,${FOLLOWS_THE_RUN}`, feature)], [...steppers, EveryCallerStepper], makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("does not narrate serving a read, since a page reading actuality would read again for its own reading", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-read-narration"
rpc call to "http://localhost:${port}/rpc/ReadStepper-asked" with method "ReadStepper-asked" succeeds
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" with method "PingStepper-ping" succeeds
rpc call to "http://localhost:${port}/rpc/ReadStepper-viewed" with method "ReadStepper-viewed" succeeds
run narrated the calls that acted on it or viewed it and not the call that read it
`,
		};
		const result = await passWithDefaults([allowing(PING_ALLOWED, feature)], [...steppers, EveryCallerStepper], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("does not narrate a call that requests a read of a view, as a view that follows actuality reads its step again", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-view-read"
rpc read at "http://localhost:${port}/rpc/ReadStepper-viewed" of "ReadStepper-viewed" is answered
run didn't narrate "ReadStepper-viewed"
`,
		};
		const result = await passWithDefaults([visited(feature)], [...steppers], makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("serves a read of a step that declares itself one, and refuses a read of a step that doesn't", async () => {
		// A read is served and doesn't leave a record of the reading, so the step itself declares what may be read that way.
		// Actuality refuses a read of a step that doesn't declare itself a read, rather than serving it and recording the reading
		// as something it did. Such a record would write about being read for as long as a page follows it.
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-asks-read"
rpc read at "http://localhost:${port}/rpc/ReadStepper-asked" of "ReadStepper-asked" is answered
rpc read at "http://localhost:${port}/rpc/PingStepper-ping" of "PingStepper-ping" is refused
rpc read at "http://localhost:${port}/rpc/PingStepper-protectedRpcPing" of "PingStepper-protectedRpcPing" without a capability invocation is refused as a call outside its capabilities
rpc read at "http://localhost:${port}/rpc/Nowhere-nothing" of "Nowhere-nothing" without a capability invocation is refused as a call outside its capabilities
`,
		};
		const result = await passWithDefaults([allowing(PING_ALLOWED, feature)], [...steppers, EveryCallerStepper], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("refuses a sign-in check to a caller that may only read, since the check sends a request to the address its call states", async () => {
		const port = await freePort();
		let requests = 0;
		const site = await listenHttpOn("a site a sign-in check states", 0, LOOPBACK_INTERFACE, (_request, response) => {
			requests += 1;
			response.writeHead(401).end();
		});
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-sign-in-check"
rpc call to "http://localhost:${port}/rpc/${SIGN_IN_CHECK_METHOD}" checking the sign-in at "http://${LOOPBACK_INTERFACE}:${site.port}/" without a capability invocation is refused
`,
		};
		try {
			const result = await passWithDefaults([visited(feature)], [...steppers], makeOptions(port));
			expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
			expect(requests, "the requests the stated address received").toBe(0);
		} finally {
			await site.close();
		}
	});

	it("refuses a call presenting authority that actuality can't verify, as unauthenticated, and doesn't run a step", async () => {
		// A proof that isn't checked doesn't grant an action, and a request running with an empty grant would still run every
		// step that doesn't require a capability, so a request presenting one is refused whole.
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-unverified-proof"
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" with method "PingStepper-ping" presenting authority without a registered verifier is refused unauthenticated
`,
		};
		const result = await passWithDefaults([feature], steppers, makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("refuses to end the instance for a caller that doesn't present authority, since ending it takes WebServer:stop", async () => {
		const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
		try {
			const port = await freePort();
			const feature = {
				path: "/features/test.feature",
				content: `
webserver is listening for "rpc-stop-refused"
rpc call to "http://localhost:${port}/rpc/WebServerStepper-stopInstance" with method "WebServerStepper-stopInstance" without a capability invocation is refused
`,
			};
			const result = await passWithDefaults([feature], steppers, makeOptions(port));
			expect(result.ok).toBe(true);
			// Waits a fixed span after the refusal. A wait for a state can't show that a stop doesn't follow.
			await new Promise((r) => setTimeout(r, 150));
			expect(kill, "the process is never signalled").not.toHaveBeenCalled();
		} finally {
			kill.mockRestore();
		}
	});

	it("executes a step via RPC", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-step-exec"
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" with method "PingStepper-ping" succeeds
`,
		};
		const result = await passWithDefaults([allowing(PING_ALLOWED, feature)], [...steppers, EveryCallerStepper], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("refuses a caller that doesn't present authority every step, alike whether the step exists, so a refusal doesn't map actuality", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-deny-by-default"
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" with method "PingStepper-ping" without a capability invocation is refused
rpc call to "http://localhost:${port}/rpc/PingStepper-readsAt" with method "PingStepper-readsAt" without a capability invocation is refused
rpc call to "http://localhost:${port}/rpc/Nowhere-nothing" with method "Nowhere-nothing" without a capability invocation is refused
rpc call to "http://localhost:${port}/rpc/${SHOW_STEPS_METHOD}" with method "${SHOW_STEPS_METHOD}" without a capability invocation is refused
`,
		};
		const result = await passWithDefaults([feature], steppers, makeOptions(port));
		expect(result.ok, "and a caller that doesn't hold an action can't call a step, even the list of steps").toBe(true);
	});

	it("grants every caller what the deployment allows without a delegation, beside what it proves", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-allowed-without-delegation"
accept authority from "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" with method "PingStepper-ping" succeeds
rpc call to "http://localhost:${port}/rpc/PingStepper-protectedPing" with method "PingStepper-protectedPing" succeeds when signed by "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-adminPing" with method "PingStepper-adminPing" without a capability invocation is refused
`,
		};
		const result = await passWithDefaults([allowing(PING_ALLOWED, feature)], [...signedSteppers, EveryCallerStepper], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("runs a protocol method under what the call presented and at the level it reads, as a dispatched step runs, and refuses a read of it", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-family-authority"
serve the probe family
probe family at "http://localhost:${port}/rpc/${PROBE_METHOD}" presenting nothing holds what is allowed and reads at "unrestricted"
probe family at "http://localhost:${port}/rpc/${PROBE_METHOD}" refuses a read
the quorum lists the probe action
probe family at "http://localhost:${port}/rpc/${PROBE_METHOD}" is refused outside an invoked change request
`,
		};
		const result = await passWithDefaults([allowing(`${PROBE_ACTION},Read:${Access.unrestricted}`, feature)], [...signedSteppers, EveryCallerStepper], makeOptions(port));
		expect(result.ok, JSON.stringify(result.failure ?? "")).toBe(true);
	});

	it("bounds what a caller reads by the broadest read it holds, and by the level it requests, which can only be narrower", async () => {
		const port = await freePort();
		const url = `http://localhost:${port}/rpc/PingStepper-readsAt`;
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-read-ceiling"
accept authority from "owner" for "Read:${Access.confidential}"
rpc read at "${url}" presenting nothing reads at "unrestricted"
rpc read at "${url}" signed by "owner" for "Read:${Access.confidential}" reads at "confidential"
rpc read asking for "unrestricted" at "${url}" signed by "owner" for "Read:${Access.confidential}" reads at "unrestricted"
`,
		};
		const result = await passWithDefaults([visited(feature)], [...signedSteppers], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("reads for a component's call from another instance the confidential records of the types its delegation names, and of no other type", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/component-reads.feature",
			content: `
webserver is listening for "rpc-component-reads"
accept authority from "peer" for "${KEPT_COUNT_ACTION},Read:${Access.confidential}"
a confidential minute and a confidential ballot are held
a component elsewhere that reads "${MINUTE_LABEL}" counts 1 of "${MINUTE_LABEL}" at "http://localhost:${port}" as "peer"
a component elsewhere that reads "${MINUTE_LABEL}" counts 0 of "${BALLOT_LABEL}" at "http://localhost:${port}" as "peer"
`,
		};
		const result = await passWithDefaults([feature], [...signedSteppers, KeptStepper], makeOptions(port));
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("opens actuality's event stream to a caller holding a read, and sends each follower the events it may read at their level", async () => {
		const port = await freePort();
		const url = `http://localhost:${port}`;
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "sse-gated"
accept authority from "owner" for "Read:${Access.confidential}"
accept authority from "reader" for "Read:${Access.unrestricted}"
accept authority from "agent" for "PingStepper:protected"
accept authority from "keeper" for "Read:${Access.unrestricted}, Read:${Access.confidential}"
event stream at "${url}" presenting nothing answers 403
event stream at "${url}" signed by "agent" for "PingStepper:protected" answers 403
event stream at "${url}" signed by "reader" for "Read:${Access.unrestricted}" is sent the events at "${SENT_TO_EVERYONE.join()}"
event stream at "${url}" signed by "owner" for "Read:${Access.confidential}" is sent the events at "${SENT_LEVELS.join()}"
event stream at "${url}" signed by "keeper" for "Read:${Access.unrestricted}" is sent the events at "${SENT_LEVELS.join()}"
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("ends a follower's event stream and a streamed call once the authority each was opened under is withdrawn, stating why", async () => {
		const port = await freePort();
		const base = `http://localhost:${port}`;
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "lapsing"
accept authority from "owner" for "Read:${Access.confidential}"
accept authority from "agent" for "PingStepper:protected"
event stream at "${base}" signed by "owner" for "Read:${Access.confidential}" is held open
streamed call at "${base}/rpc/PingStepper-holdOpen" to "PingStepper-holdOpen" signed by "agent" for "PingStepper:protected" is held open
withdraw authority from "owner"
held event stream ends
event stream at "${base}" signed by "owner" for "Read:${Access.confidential}" answers ${REFUSED_INVOCATION}
withdraw authority from "agent"
held streamed call ends with "${fakeGrant("agent")} was revoked"
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("rejects old-format RPC envelope", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
webserver is listening for "rpc-old-format"
rpc old format to "http://localhost:${port}/rpc/${SHOW_STEPS_METHOD}" is not dispatched
`,
		};
		const result = await passWithDefaults([feature], steppers, makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("shows a caller the steps it holds what they require for, and not the steps it may not call", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/shown-steps.feature",
			content: `
webserver is listening for "rpc-shown-steps"
accept authority from "agent" for "PingStepper:protected,Read:${Access.unrestricted}"
steps shown at "http://localhost:${port}/rpc/${SHOW_STEP_DEFINITIONS_METHOD}" to "agent" include "PingStepper-protectedPing" and not "PingStepper-adminPing"
rpc call to "http://localhost:${port}/rpc/PingStepper-adminPing" with method "PingStepper-adminPing" is denied for capability "PingStepper:admin" when signed by "agent" for "PingStepper:protected"
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("shows and dispatches a step injected into actuality's registry after rpc is enabled, as every other caller of actuality does", async () => {
		const port = await freePort();
		class Injects extends AStepper {
			description = "A step that copies a step into actuality's registry under another name, as a transport injects one.";
			steps = declareSteps({
				injectAStep: {
					description: TEST_STEP,
					gwta: "inject a step into actuality's registry",
					action: () => {
						const registry = this.getWorld().runtime.stepRegistry;
						const ping = registry?.get("PingStepper-ping");
						if (!registry || !ping) return Promise.resolve(actionNotOK("actuality doesn't hold a ping to copy"));
						registry.inject([{ ...ping, descriptor: { ...ping.descriptor, method: StepMethodSchema.parse("Injected-ping"), stepperName: "Injected", stepName: "ping" } }]);
						return Promise.resolve(OK);
					},
				},
			});
		}
		const feature = {
			path: "/features/injected.feature",
			content: `
webserver is listening for "rpc-injected"
inject a step into actuality's registry
steps shown at "http://localhost:${port}/rpc/${SHOW_STEP_DEFINITIONS_METHOD}" presenting nothing include "Injected-ping"
rpc call to "http://localhost:${port}/rpc/Injected-ping" with method "Injected-ping" succeeds
`,
		};
		const result = await passWithDefaults([allowing(PING_ALLOWED, feature)], [...steppers, Injects, EveryCallerStepper], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("dispatches each call under the step it acts under at a path of its own, so calls under one place run at once, and releases the counts under each", async () => {
		const port = await freePort();
		const PAGE_PLACE = [0, -1, 7];
		const [NESTS, WAITS] = ["CallPathsStepper-nestsSteps", "CallPathsStepper-waitsForRelease"];
		const observed: { paths: number[][]; whileWaiting?: unknown; afterWaiting?: string[] } = { paths: [] };
		let started: (() => void) | undefined;
		let release: (() => void) | undefined;

		class CallPathsStepper extends AStepper {
			description = "Calls under a page's place over RPC: a step that allocates paths under its own, and a step that runs until it is released.";
			steps = declareSteps({
				nestsSteps: {
					description: TEST_STEP,
					exact: "nests two steps",
					action: (_, featureStep) => {
						observed.paths.push(featureStep.seqPath);
						nextSeqPath(this.getWorld(), nextSeqPath(this.getWorld(), featureStep.seqPath));
						return OK;
					},
				},
				waitsForRelease: {
					description: TEST_STEP,
					exact: "waits for release",
					action: async (_, featureStep) => {
						observed.paths.push(featureStep.seqPath);
						await new Promise<void>((resolve) => {
							release = resolve;
							started?.();
						});
						return OK;
					},
				},
				callsUnderPagePlace: {
					description: TEST_STEP,
					gwta: `calls under a page's place at {base: ${DOMAIN_LINK}}`,
					action: async ({ base }) => {
						const call = async (method: string): Promise<Record<string, unknown>> => {
							const url = `${String(base)}/rpc/${method}`;
							const body = await rpcBody(url, { method, under: PAGE_PLACE });
							return (await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body })).json()) as Record<string, unknown>;
						};
						const running = new Promise<void>((resolve) => {
							started = resolve;
						});
						const waited = call(WAITS);
						await running;
						observed.whileWaiting = (await call(NESTS)).error;
						release?.();
						await waited;
						observed.afterWaiting = [...this.getWorld().runtime.seqPaths.keys()].filter((key) => key.startsWith(PAGE_PLACE.join(".")));
						return OK;
					},
				},
			});
		}

		const feature = { path: "/features/call-paths.feature", content: `webserver is listening for "rpc-call-paths"\ncalls under a page's place at "http://localhost:${port}"\n` };
		const result = await passWithDefaults([allowing("CallPathsStepper:*", feature)], [WebServerStepper, CallPathsStepper, LogicStepper, EveryCallerStepper], makeOptions(port));
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(observed.whileWaiting, "a call under a place where another call runs runs at a path of its own").toBeUndefined();
		const [waiting, nesting] = observed.paths;
		expect(waiting?.slice(0, -1)).toEqual(PAGE_PLACE);
		expect(nesting?.slice(0, -1)).toEqual(PAGE_PLACE);
		expect(waiting, "two calls under one place don't share a path").not.toEqual(nesting);
		expect(observed.afterWaiting, "the counts of the steps each call nested go when it ends").toEqual([]);
	});

	it("allocates a path only for a call its gate admits: the handshake and a refused call allocate none, and a call that begins an action allocates its place", async () => {
		const port = await freePort();
		const observed: { handshake?: Record<string, unknown>; allocatedBy: Record<string, number>; began?: unknown; later?: unknown } = { allocatedBy: {} };

		class BeginActionStepper extends AStepper {
			description = "Sends the handshake, a refused call and the calls of an action, keeping what each allocates.";
			steps = declareSteps({
				beginAction: {
					description: TEST_STEP,
					gwta: `begin an action at {url: ${DOMAIN_LINK}}`,
					action: async ({ url }) => {
						const runtime = this.getWorld().runtime;
						const sent = async (named: string, method: string, body: string) => {
							const was = runtime.adHocSeq ?? 0;
							const res = await fetch(`${String(url)}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
							const answer = (await res.json()) as Record<string, unknown>;
							observed.allocatedBy[named] = (runtime.adHocSeq ?? 0) - was;
							return answer;
						};
						observed.handshake = await sent("handshake", ACTION_BEGIN, rpcEnvelope({ id: "1", method: ACTION_BEGIN, params: {} }));
						await sent("refused", "PingStepper-protectedPing", await rpcBody(String(url), { method: "PingStepper-protectedPing", under: ACTION_BEGIN }));
						observed.began = (await sent("began", "PingStepper-ping", await rpcBody(String(url), { method: "PingStepper-ping", under: ACTION_BEGIN })))[TRACE_SEQ_PATH];
						const place = Array.isArray(observed.began) ? observed.began.slice(0, -1) : [];
						observed.later = (await sent("later", "PingStepper-ping", await rpcBody(String(url), { method: "PingStepper-ping", under: place })))[TRACE_SEQ_PATH];
						return OK;
					},
				},
			});
		}

		const feature = { path: "/features/begin-action.feature", content: `webserver is listening for "rpc-begin-action"\nbegin an action at "http://localhost:${port}/rpc"\n` };
		const r = await passWithDefaults([allowing(PING_ALLOWED, feature)], [WebServerStepper, PingStepper, BeginActionStepper, LogicStepper, EveryCallerStepper], makeOptions(port));
		expect(r.ok, JSON.stringify(r.failure)).toBe(true);
		expect(Object.keys(observed.handshake ?? {}).sort(), "the handshake states discovery alone").toEqual(Object.keys(HandshakeSchema.shape).sort());
		expect(observed.allocatedBy, "the action's place and its first call's path, then the later call's path").toEqual({ handshake: 0, refused: 0, began: 2, later: 1 });
		expect(observed.began).toEqual([0, -1, expect.any(Number), expect.any(Number)]);
		expect(Array.isArray(observed.later) && observed.later.slice(0, -1)).toEqual(Array.isArray(observed.began) && observed.began.slice(0, -1));
	});

	it("synthesises a seqPath when the caller omits one", async () => {
		const port = await freePort();
		let rpcResponse: Record<string, unknown> | undefined;

		class MissingSeqPathStepper extends AStepper {
			description = "Makes an RPC call that doesn't state a seqPath.";
			steps = declareSteps({
				callWithoutSeqPath: {
					description: TEST_STEP,
					gwta: `rpc call to {url: ${DOMAIN_LINK}} without seqPath succeeds`,
					action: async ({ url }) => {
						const res = await fetch(String(url), {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: await rpcBody(String(url), { method: "PingStepper-ping" }),
						});
						rpcResponse = (await res.json()) as Record<string, unknown>;
						return OK;
					},
				},
			});
		}

		const feature = {
			path: "/features/missing-seqpath.feature",
			content: `
webserver is listening for "rpc-missing-seqpath"
rpc call to "http://localhost:${port}/rpc/PingStepper-ping" without seqPath succeeds
`,
		};
		const r = await passWithDefaults(
			[allowing(PING_ALLOWED, feature)],
			[WebServerStepper, PingStepper, MissingSeqPathStepper, LogicStepper, EveryCallerStepper],
			makeOptions(port),
		);
		expect(r.ok).toBe(true);
		// External callers without a feature-step context get a server-synthesised seqPath; the call succeeds.
		expect(rpcResponse?.error).toBeUndefined();
		expect(rpcResponse?.pong).toBe(true);
	});

	it("dispatches a waypoint call stated by its outcome and values, which validates to its stated statement, one stated as its line, and refuses one that states no waypoint", async () => {
		const port = await freePort();
		const outcome = "Greeted {who}";
		const answers: Record<string, unknown>[] = [];
		let greeted: unknown[] = [];

		class WaypointCallStepper extends AStepper {
			description = "Calls a waypoint over RPC as a page does, by its outcome and values, and by its line.";
			steps = declareSteps({
				callWaypoint: {
					description: TEST_STEP,
					gwta: `rpc calls of the waypoint at {url: ${DOMAIN_LINK}} prove it`,
					action: async ({ url }) => {
						for (const stated of [{ waypoint: outcome, params: { who: "Ada" } }, 'Greeted "Grace"', 'Waved to "Grace"']) {
							const body = await rpcBody(String(url), { method: WAYPOINT_ENSURE_METHOD, params: { [WAYPOINT_OUTCOME_PARAM]: stated } });
							const res = await fetch(String(url), { method: "POST", headers: { "Content-Type": "application/json" }, body });
							answers.push(z.record(z.string(), z.unknown()).parse(await res.json()));
							greeted = [...greeted, await this.getWorld().shared.get("greeted")];
						}
						return OK;
					},
				},
			});
		}

		const feature = {
			path: "/features/waypoint-call.feature",
			content: [
				'webserver is listening for "rpc-waypoint-call"',
				`rpc calls of the waypoint at "http://localhost:${port}/rpc/${WAYPOINT_ENSURE_METHOD}" prove it`,
				wayfareHeading("Greet someone"),
				"given greeted as {who}",
				`waypoint ${outcome} with variable greeted is {who}`,
			].join("\n"),
		};
		const r = await passWithDefaults(
			[allowing("*", feature)],
			[WebServerStepper, WaypointCallStepper, WayfareStepper, VariablesStepper, Haibun, LogicStepper, EveryCallerStepper],
			makeOptions(port),
		);
		expect(r.ok, JSON.stringify(r.failure)).toBe(true);
		const [byValues, byLine, unresolved] = answers;
		expect([byValues?.error, byLine?.error]).toEqual([undefined, undefined]);
		expect(unresolved, "a line that is no waypoint's, refused at its parameter").toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: WAYPOINT_OUTCOME_PARAM },
			remedy: { do: REMEDY.edit, field: WAYPOINT_OUTCOME_PARAM },
		});
		expect(greeted, "each call that resolved ran the waypoint's wayfare with its value").toEqual(["Ada", "Grace", "Grace"]);
	});

	it("registers the standing query of a waypoint whose outcome a page's call of ensure states as its line", async () => {
		const port = await freePort();
		const outcome = "The greeting is set";
		const queries: string[] = [];

		class WaypointQueryStepper extends AStepper {
			description = "Calls ensure over RPC as a page does, by the waypoint's line, and reads the standing queries the store holds.";
			steps = declareSteps({
				callWaypoint: {
					description: TEST_STEP,
					gwta: `rpc call of the waypoint at {url: ${DOMAIN_LINK}} registers its standing query`,
					action: async ({ url }) => {
						const body = await rpcBody(String(url), { method: WAYPOINT_ENSURE_METHOD, params: { [WAYPOINT_OUTCOME_PARAM]: outcome } });
						await fetch(String(url), { method: "POST", headers: { "Content-Type": "application/json" }, body });
						const held = await readUpTo(this.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: STANDING_QUERY_LABEL }, MAX_PAGE_ROWS);
						queries.push(...held.map(({ name }) => String(name)));
						return OK;
					},
				},
			});
		}

		const feature = {
			path: "/features/waypoint-query.feature",
			content: [
				'webserver is listening for "rpc-waypoint-query"',
				`rpc call of the waypoint at "http://localhost:${port}/rpc/${WAYPOINT_ENSURE_METHOD}" registers its standing query`,
				wayfareHeading("Greet someone"),
				'given greeted as "Ada"',
				`waypoint ${outcome} with variable greeted is "Ada"`,
			].join("\n"),
		};
		const r = await passWithDefaults(
			[allowing("*", feature)],
			[WebServerStepper, WaypointQueryStepper, WayfareStepper, VariablesStepper, Haibun, LogicStepper, EveryCallerStepper],
			makeOptions(port),
		);
		expect(r.ok, JSON.stringify(r.failure)).toBe(true);
		expect(queries).toEqual([outcome]);
	});

	it("records a signed call its gate refuses, with the refusal and the action it lacked, and names that record in the refusal, and an unsigned one alone isn't recorded", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/gate-recorded.feature",
			content: `
webserver is listening for "rpc-gate-recorded"
accept authority from "agent" for "${READS_PUBLIC}"
rpc call to "http://localhost:${port}/rpc/PingStepper-protectedPing" signed by "agent" is refused at its gate, which records the step it refused for lacking "PingStepper:protected", and an unsigned call is refused without a record
`,
		};
		const result = await passWithDefaults([feature], [...signedSteppers, NoticeStepper], makeOptions(port));
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("records a call that replies to a question its signer wrote, outside the model's turn, and refuses a reply to another's question and an unsigned one", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/replies.feature",
			content: `
webserver is listening for "rpc-replies"
accept authority from "agent" for "${REPLIES_ACTION},Read:${Access.unrestricted}"
rpc call at "http://localhost:${port}/rpc/${REPLIES_METHOD}" replies to a question "agent" wrote, and is refused a reply to another's question and an unsigned reply
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("runs a call of a page a model's turn acted on in that turn, which the page's signed envelope doesn't state", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/page-call-in-turn.feature",
			content: `
webserver is listening for "rpc-page-call-in-turn"
accept authority from "page" for "${readAction(Access.unrestricted)}"
rpc call at "http://localhost:${port}/rpc/${OPENED_AT_METHOD}" signed by "page" runs in the turn its page's header states
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("records a call that runs a feature's step, as on host does, at the step level, and a page's call at trace, and refuses that statement to a caller without its action", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/feature-call-level.feature",
			content: `
webserver is listening for "rpc-feature-call-level"
accept authority from "agent" for "PingStepper:ping,Read:${Access.confidential},${OF_FEATURE_ACTION}"
accept authority from "page" for "PingStepper:ping,Read:${Access.confidential}"
rpc call at "http://localhost:${port}/rpc/PingStepper-ping" signed by "agent" records a feature's step at the step level and a page's at trace
rpc call at "http://localhost:${port}/rpc/PingStepper-ping" signed by "page" stating it runs a feature's step is refused
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("doesn't record a call in another instance's turn as a reply to a Note that turn names, which this instance holds", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/remote-turn.feature",
			content: `
webserver is listening for "rpc-remote-turn"
accept authority from "agent" for "PingStepper:ping,Read:${Access.confidential}"
rpc call at "http://localhost:${port}/rpc/PingStepper-ping" in another instance's turn naming a Note "agent" didn't write isn't recorded as a reply to it
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, makeOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("denies protected RPC steps without capability and allows them with capability", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/protected-rpc.feature",
			content: `
webserver is listening for "rpc-protected-step"
accept authority from "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-protectedPing" with method "PingStepper-protectedPing" without a capability invocation is refused
rpc call to "http://localhost:${port}/rpc/Nowhere-nothing" with method "Nowhere-nothing" is unknown when signed by "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-protectedPing" with method "PingStepper-protectedPing" succeeds when signed by "agent" for "PingStepper:protected"
`,
		};
		const result = await passWithDefaults([visited(feature)], [...signedSteppers], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("keeps what a signed caller may do least-privilege: a verified action opens only the steps that take it", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/rpc-least-privilege.feature",
			content: `
webserver is listening for "rpc-least-privilege"
accept authority from "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-protectedPing" with method "PingStepper-protectedPing" succeeds when signed by "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-adminPing" with method "PingStepper-adminPing" is denied for capability "PingStepper:admin" when signed by "agent" for "PingStepper:protected"
`,
		};
		const result = await passWithDefaults([visited(feature)], [...signedSteppers], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("authorizes a signed call for the action it invokes, and not for another its holder holds", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/rpc-invoked-action.feature",
			content: `
webserver is listening for "rpc-invoked-action"
accept authority from "agent" for "PingStepper:protected, PingStepper:admin"
rpc call to "http://localhost:${port}/rpc/PingStepper-protectedPing" with method "PingStepper-protectedPing" succeeds when signed by "agent" for "PingStepper:protected"
rpc call to "http://localhost:${port}/rpc/PingStepper-adminPing" with method "PingStepper-adminPing" is denied for capability "PingStepper:admin" when signed by "agent" for "PingStepper:protected"
`,
		};
		const result = await passWithDefaults([visited(feature)], [...signedSteppers], makeOptions(port));
		expect(result.ok).toBe(true);
	});

	it("stream:true routes through dispatchStep, chunks flow via streamContext, errors land on seqPath", async () => {
		const port = await freePort();
		const collectedChunks: TStreamChunk[] = [];

		class StreamingStepper extends AStepper {
			description = "Emits three streaming chunks, or refuses the stream.";
			steps = declareSteps({
				stream3: {
					description: TEST_STEP,
					gwta: "emit three streaming chunks",
					action: () => {
						const sctx = streamContext.getStore();
						sctx?.emit({ status: "starting" });
						sctx?.emit({ text: "alpha" });
						sctx?.emit({ text: "beta" });
						return OK;
					},
				},
				failStream: { description: TEST_STEP, gwta: "stream that refuses", action: () => actionNotOK("stream refused") },
			});
		}

		class StreamingRpcVerifyStepper extends AStepper {
			description = "Makes a streaming RPC call and checks its chunks arrive.";
			steps = declareSteps({
				streamChunksArrive: {
					description: TEST_STEP,
					gwta: `stream rpc call to {url: ${DOMAIN_LINK}} method {method: ${DOMAIN_STEP_METHOD}} emits chunks`,
					action: async ({ url, method }) => {
						const res = await fetch(String(url), {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1], stream: true }),
						});
						if (!res.ok) return actionNotOK(`HTTP ${res.status}`);
						if (!res.body) return actionNotOK("the response doesn't have a body");
						const reader = res.body.getReader();
						const decoder = new TextDecoder();
						let buf = "";
						while (true) {
							const { done, value } = await reader.read();
							if (done) break;
							buf += decoder.decode(value, { stream: true });
							const lines = buf.split("\n");
							buf = lines.pop() ?? "";
							for (const line of lines) {
								if (!line.trim()) continue;
								collectedChunks.push(JSON.parse(line) as TStreamChunk);
							}
						}
						return OK;
					},
				},
			});
		}

		const feature = {
			path: "/features/stream-rpc.feature",
			content: `
webserver is listening for "stream-rpc"
stream rpc call to "http://localhost:${port}/rpc/StreamingStepper-stream3" method "StreamingStepper-stream3" emits chunks
`,
		};
		const result = await passWithDefaults(
			[allowing("StreamingStepper:stream3", feature)],
			[WebServerStepper, StreamingStepper, StreamingRpcVerifyStepper, LogicStepper, EveryCallerStepper],
			makeOptions(port),
		);
		expect(result.ok).toBe(true);
		// All three streamed chunks arrived via streamContext.emit; the stream doesn't hold a terminal "products" record because dispatch was OK.
		expect(collectedChunks).toEqual([{ status: "starting" }, { text: "alpha" }, { text: "beta" }]);
	});

	it("stream:true refusal emits a single terminating record naming the step once, whether the step refused or threw, which is the refusal whole", async () => {
		const port = await freePort();
		const collectedChunks: Record<string, unknown>[] = [];
		const UNHELD = unheldRefusal({ label: NOTE_LABEL, id: "removed" });

		class StreamingStepper extends AStepper {
			description = "Refuses a stream, or fails it with an error.";
			steps = declareSteps({
				refuse: { description: TEST_STEP, gwta: "refuse the stream", action: () => actionNotOK("nope") },
				fail: {
					description: TEST_STEP,
					gwta: "fail the stream",
					action: () => {
						throw new Error("broke");
					},
				},
				lack: {
					description: TEST_STEP,
					gwta: "lack a record",
					action: () => {
						throw new CausedRefusal(UNHELD.refused, UNHELD.remedy);
					},
				},
			});
		}

		class StreamingErrorVerifyStepper extends AStepper {
			description = "Makes a streaming RPC call and checks it ends with an error.";
			steps = declareSteps({
				streamErrorArrives: {
					description: TEST_STEP,
					gwta: `stream rpc call to {url: ${DOMAIN_LINK}} method {method: ${DOMAIN_STEP_METHOD}} emits an error`,
					action: async ({ url, method }) => {
						const res = await fetch(String(url), {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: await rpcBody(String(url), { method: String(method), under: [0, 1, 1, 1], stream: true }),
						});
						if (!res.body) return actionNotOK("the response doesn't have a body");
						const reader = res.body.getReader();
						const decoder = new TextDecoder();
						let buf = "";
						while (true) {
							const { done, value } = await reader.read();
							if (done) break;
							buf += decoder.decode(value, { stream: true });
							const lines = buf.split("\n");
							buf = lines.pop() ?? "";
							for (const line of lines) {
								if (!line.trim()) continue;
								collectedChunks.push(JSON.parse(line) as Record<string, unknown>);
							}
						}
						return OK;
					},
				},
			});
		}

		const feature = {
			path: "/features/stream-rpc-error.feature",
			content: `
webserver is listening for "stream-rpc-error"
stream rpc call to "http://localhost:${port}/rpc/StreamingStepper-refuse" method "StreamingStepper-refuse" emits an error
stream rpc call to "http://localhost:${port}/rpc/StreamingStepper-fail" method "StreamingStepper-fail" emits an error
stream rpc call to "http://localhost:${port}/rpc/StreamingStepper-lack" method "StreamingStepper-lack" emits an error
`,
		};
		const result = await passWithDefaults(
			[allowing("StreamingStepper:refuse,StreamingStepper:fail,StreamingStepper:lack", feature)],
			[WebServerStepper, StreamingStepper, StreamingErrorVerifyStepper, LogicStepper, EveryCallerStepper],
			makeOptions(port),
		);
		expect(result.ok).toBe(true);
		expect(collectedChunks.slice(0, 2).map((chunk) => chunk.error)).toEqual(["StreamingStepper-refuse: nope", "StreamingStepper-fail: the step threw: broke"]);
		expect(streamRefusal(collectedChunks[2] ?? {}), "a refusal with a cause ends its stream with the cause and the remedy").toMatchObject(UNHELD);
	});
});
