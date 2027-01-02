/**
 * `setupShuTest`: the single way every shu test installs its services. One
 * call inside `beforeEach` (or once at suite level) installs a `TConduit` and
 * an event stream, returns handles for the test to drive scripted events
 * and inspect dispatch params, and runs cleanup on teardown.
 *
 * A test that reads the page's own conduit passes a `site` function that returns HTTP responses. Any other test passes a
 * `dispatch` function that returns wire results per
 * `(method, params)`; throwing inside it is the loud-failure signal for an unconfigured
 * fixture, and the throw surfaces verbatim through `conduit()`
 * call sites. Tests `emit` events to drive lifecycle/log subscribers.
 *
 * Every test sets up the same way, without setup by side effect; omitting
 * the call makes the first `conduit()` or `pageEventStream()` throw a precise
 * "the page doesn't hold a conduit" / "the page doesn't hold an event stream" error naming
 * what was missed.
 */

import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import type { TIndexView } from "@haibun/core/lib/domains/index-view.js";
import type { TDeclaredEdges } from "@haibun/core/lib/domains/domain-topology.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_RESULT_EDGE, OUTCOME_OF_VERDICT } from "@haibun/core/lib/domains/earl.js";
import { contentHash } from "@haibun/core/lib/domains/content-address.js";
import { COUNTING_METHOD, LIMITED_TO_METHOD, SHOW_STEP_DEFINITIONS_LINE } from "@haibun/core/lib/step-discovery.js";
import type { TRecordClaim } from "../page/domains/claims.js";
import { vi } from "vitest";
import { MEDIA_TYPE, isAudioFormat } from "@haibun/core/lib/domains/media-types.js";
import { actualityAt } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import type { LitElement } from "lit";
import { HYDRATION_ID, RPC_METHOD, SHU_TAG } from "../domains/elements.js";
import { pageConcern } from "../domains/concern-targets.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { RESPONSE_TIMEOUT_MS, type TDeploymentSettings } from "../domains/hydration.js";
import { RECONNECT_DELAY_MS } from "@haibun/core/lib/domains/pacing.js";
import {
	installAuthority,
	pageAuthorityPort,
	installConduit,
	installHydration,
	installCarriedEventStream,
	installServedConduit,
	pagePreferences,
	installClock,
} from "../page/root.js";
import { readHydration } from "../page/pipelines/hydrate.js";
import type { TConduit, TEvent, TClock } from "../page/ports.js";
import { HYPERMEDIA, VERDICT, type THaibunLogLevel, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { reads, type TLink, type TStreamChunk } from "../page/domains/links.js";
import { parsedAnswer, RPC_ROUTE, WITH_THE_SITES_SIGN_IN, type TRpcCall } from "@haibun/core/lib/rpc-wire.js";

// ─── The conduit a test installs ─────────────────────────────────────────────

/** A test's responses, by `(method, params)`, given the link followed, for a case that checks what a call requests. A throw inside it signals that a fixture for this call doesn't exist: `TestConduit` surfaces the throw so a test fails loudly, naming the method a fixture didn't serve. */
export type TDispatch = (method: string, params: Record<string, unknown>, link: TLink) => unknown | Promise<unknown>;

/** What a stream rejects with once its caller aborts it, as the fetch that carries one rejects. */
export const STREAM_ABORTED = "the stream was aborted";

/** A stream a case drives, one form of a dispatch's response to a streamed call: `run` sends chunks until it resolves, given
 *  the caller's abort signal. */
export class DrivenStream {
	constructor(readonly run: (send: (chunk: TStreamChunk) => void, signal?: AbortSignal) => Promise<void>) {}
}

/** The host a test conduit addresses a call it signs to. */
const TEST_HOST = "http://localhost";
/** The site a test conduit names in a refusal: the dispatch the test supplies. */
const TEST_DISPATCH = "the test's dispatch";

/** Returns the products a test states with the markers that dispatch adds to a step's products, so a reader whose schema refuses them fails here as it fails
 *  at an instance. A list and a value aren't marked, and a marker the test states is kept. */
const markedAsDispatched = (method: string, products: unknown): unknown =>
	typeof products === "object" && products !== null && !Array.isArray(products)
		? { [HYPERMEDIA.TYPE]: method, [HYPERMEDIA.SUMMARY]: method, [HYPERMEDIA.DESCRIPTION]: method, ...products }
		: products;

/** A `TConduit` that responds from a function a test supplies, so the code under test doesn't detect that it isn't calling a server. */
export class TestConduit implements TConduit {
	constructor(private readonly dispatch: TDispatch) {}

	async follow<S extends z.ZodType>(link: TLink, _why: string, schema: S): Promise<z.output<S>> {
		// A count of the step definitions states the version of the same list a test declares.
		const counted = link.method === COUNTING_METHOD && link.params?.statement === SHOW_STEP_DEFINITIONS_LINE;
		const { method, params = {} } = counted ? reads(SHOW_STEP_DEFINITIONS_METHOD) : link;
		return parsedAnswer(method, TEST_DISPATCH, schema, markedAsDispatched(method, await this.dispatch(method, params, link)));
	}

	/** A plain response is the chunk, or the chunks, the stream sends in order; a `DrivenStream` is sent as its case drives it.
	 *  Either starts once the dispatch responds, before a chunk arrives. */
	async followStream(link: TLink, onChunk: (chunk: TStreamChunk) => void, opts: { why: string; signal?: AbortSignal; onStart?: () => void }): Promise<void> {
		const answer = await this.dispatch(link.method, link.params ?? {}, link);
		const stream = answer instanceof DrivenStream ? answer : new DrivenStream(async (send) => ((Array.isArray(answer) ? answer : [answer]) as TStreamChunk[]).forEach(send));
		opts.onStart?.();
		const { signal } = opts;
		// A stream its caller aborted, or that ended, doesn't send a chunk after it.
		let open = true;
		const send = (chunk: TStreamChunk): void => {
			if (!open) return;
			// A chunk carrying an error ends the stream, as it ends one from a service: a caller reads the same failure
			// whichever conduit is installed.
			if (chunk.error) {
				open = false;
				throw new Error(String(chunk.error));
			}
			onChunk(chunk);
		};
		let abort = (): void => undefined;
		const aborted = new Promise<never>((_, reject) => {
			abort = () => {
				open = false;
				reject(new Error(STREAM_ABORTED));
			};
		});
		if (signal?.aborted) abort();
		else signal?.addEventListener("abort", abort, { once: true });
		try {
			const running = stream.run(send, signal);
			// What a stream does after its caller aborted it doesn't reach the caller.
			void Promise.allSettled([running]);
			await Promise.race([running, aborted]);
		} finally {
			open = false;
			signal?.removeEventListener("abort", abort);
		}
	}

	group<T>(_why: string, fn: (g: TConduit) => Promise<T>): Promise<T> {
		return fn(this);
	}

	/** The call unsigned, addressed to the test's host, since the test's dispatch reads no signature. */
	sign(link: TLink): Promise<TRpcCall> {
		const body = JSON.stringify({ method: link.method, params: link.params ?? {} });
		return Promise.resolve({ url: `${TEST_HOST}${RPC_ROUTE}${link.method}`, init: { method: "POST", headers: {}, body, credentials: WITH_THE_SITES_SIGN_IN } });
	}
}

import { CarriedEventStream } from "../page/adapters/carried-event-stream.js";
import { endPage } from "../page/adapters/page-held.js";
import { holdInvocationSigner } from "../page/authority/root.js";
import { httpInvocationSigner } from "../page/authority/adapters/invocation-signer.js";
import { CACHE_SHAPE } from "../page/client-cache/ports.js";
import { installMemoryDeviceStore } from "../page/client-cache/root.js";
import { hydrateFromDom } from "../page/controllers/hydration-controller.js";
import { routeCell } from "../page/controllers/route-controller.js";
import { heldOwnRootActions, onStepsChanged, requiredActionOf, requirementsOfCall } from "../page/controllers/registry-controller.js";
import type { TColumnAction } from "../page/components/shu-element.js";
import type { TStepList } from "../page/machines/registry.js";
import { CLIENT_LOG_METHOD, PAGE_REPORT_ACTIONS } from "../page/domains/page-calls.js";
import { authorityPort, invokesWithOwnRoot, openPageAuthority, pageAuthority, type TPageAuthority } from "../page/authority/controllers/page-authority-controller.js";
import type { TDelegations } from "@haibun/core/lib/domains/authority-types.js";
import {
	SHOW_STEP_DEFINITIONS_METHOD,
	StepDescriptorSchema,
	type TStepDefinition,
	type TStepDefinitions,
	readStepDefinitions,
	stepDefinition,
} from "@haibun/core/lib/step-discovery.js";
import { stepRequirements, type TStepReads } from "@haibun/core/lib/domains/actions.js";
import { steppersOf } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { ARTIFACTS_ROUTE } from "@haibun/core/lib/domains/run-artifact.js";
import { buildConcernCatalog, counted, type TTypeCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, LinkRelations, type TDomainDefinition, type TOfferedCall, type TPropertyDef, annotationListOf } from "@haibun/core/lib/domains/resources.js";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import * as z from "zod";
import { STEPS_CHANGED } from "@haibun/core/lib/domains/protocol.js";
import { storedFieldsKey } from "../page/adapters/stored-preferences.js";
import { answeringTheHandshake } from "@haibun/core/lib/test/rpc-answer.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import type { TStatedContract } from "@haibun/core/lib/contract.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { ContextEvent } from "@lit/context";
import { refusalReason, type TRefusal } from "@haibun/logic/domains/readings.js";
import { GraphScopeContext, type TGraphScope } from "../page/graph/controllers/graph-scope.js";
import { SHU_TARGETS } from "../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { type TPageRefusal } from "../page/domains/refusal.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const GET_INDIVIDUAL_WITH_EDGES = stepMethodName("GraphStepper", "getIndividualWithEdges");

type TShuTestConfig = {
	/** Optional dispatch for in-test RPCs. Default throws on every call, naming the unconfigured method, tests opt in by supplying a function that returns wire results for the methods they exercise. */
	dispatch?: TDispatch;
	/** How the site answers a call over HTTP, for a case that reads the page's own conduit. It takes the place of `dispatch`. */
	site?: TSite;
	/** Which actions the page's authority holds. Default is what the page's own authority states. */
	may?: (action: string) => boolean;
	/** The key that can delegate an action to the page's key. Default is what the page's own delegations state. */
	delegator?: string;
	/** The person that paired the page. Default is what the page's own delegations state. */
	writer?: string | (() => Promise<string>);
	/** What actuality returns for a read of one of its artifacts, given the read as the page sent it: an empty image unless a test specifies otherwise. */
	artifact?: (url: string, init?: RequestInit) => Response;
};

/** Returns the site's HTTP response to a call of `method`. A throw stands for a site the call doesn't reach. */
export type TSite = (method: string, params: Record<string, unknown>) => Response | Promise<Response>;

/** Answer the page's fetches of actuality's artifacts and of the site's calls, and show a read artifact at an object URL a
 *  test page can hold, until the returned function restores both. `site` returns nothing for a page that doesn't call one. */
function servingThePage(artifact: (url: string, init?: RequestInit) => Response, site: () => TSite | undefined): () => void {
	const through = globalThis.fetch;
	const objectUrl = URL.createObjectURL;
	globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
		// A served page fetches an artifact on the address of the site that served it, so the route is that address's path; a
		// fetch that names the route alone is served the same way.
		const sent = String(url);
		const route = typeof location !== "undefined" && sent.startsWith(`${location.origin}/`) ? new URL(sent).pathname : sent;
		if (route.startsWith(`${ARTIFACTS_ROUTE}/`)) return Promise.resolve(artifact(sent, init));
		const answer = site();
		return answer !== undefined && route.startsWith(RPC_ROUTE) ? answeringTheHandshake(callsOf(answer))(route, init) : through(url, init);
	}) as typeof fetch;
	// A page starts a worker from the address of its code, and plays audio from the address of its bytes, so both stay its own.
	URL.createObjectURL = (held) => (held instanceof Blob && (held.type === MEDIA_TYPE.javascript || isAudioFormat(held.type)) ? objectUrl.call(URL, held) : "blob:artifact");
	return () => {
		globalThis.fetch = through;
		URL.createObjectURL = objectUrl;
	};
}

/** The fetch of a page whose calls `site` answers, each by its method and the parameters its body states. */
const callsOf =
	(site: TSite): typeof fetch =>
	async (input, init) =>
		site(String(input).slice(RPC_ROUTE.length), JSON.parse(String(init?.body)).params);

export type TShuTestHandle = {
	/** Drive a scripted event into the installed `TEventStream`. Components subscribed via `pageEventStream()` see it as if it had arrived over SSE. */
	emit: (event: TEvent) => void;
	/** Tear down both services. Call from `afterEach` (or rely on the next `beforeEach`'s `setupShuTest` overwriting them: both are valid). */
	teardown: () => void;
	/** Answers the page's calls through `dispatch` from here. */
	answers: (dispatch: TDispatch) => void;
	/** Answers the page's calls over HTTP through `site` from here, by the conduit a served page installs. */
	siteAnswers: (site: TSite) => void;
	/** The `CarriedEventStream` instance installed under `pageEventStream()`. Exposed for assertions that need its `totalRecorded()` or to inspect identity. */
	eventStream: CarriedEventStream;
};

/** Signal on actuality's stream that its steps changed, as actuality does when a feature declares a step; `n` distinguishes one
 *  signal from another. */
export const stepsChanged = (handle: TShuTestHandle, n: number): void =>
	handle.emit({ id: `${STEPS_CHANGED}-${n}`, timestamp: Date.now(), kind: "control", level: "debug", signal: STEPS_CHANGED });

/** Resolves once the page has read actuality's steps again, and what that read returned has settled. */
export const stepsReadAgain = (): Promise<void> =>
	new Promise((resolve) => {
		const stop = onStepsChanged(() => {
			stop();
			setTimeout(resolve, 0);
		});
	});

/**
 * A persisted type as a stepper defines it: its label, the selector its domain is declared under (the label in lower case
 * unless given), its description, each property beside the id and the time every persisted type records by the rel it
 * maps to, each edge, the schema of each field that isn't a text, and whether a feature declared it at run time. Core's
 * `buildConcernCatalog(mapDefinitionsToDomains([...], resolveOrigin), [])` makes the catalog a run states from it.
 */
export function persistedTypeDefinition(
	label: string,
	{
		selector = label.toLowerCase(),
		description = `the ${label} records`,
		properties = {},
		edges = {},
		fields = {},
		declared = false,
		subClassOf,
		links,
		displayLabel,
		index,
	}: {
		selector?: string;
		description?: string;
		properties?: Record<string, TPropertyDef>;
		edges?: TDeclaredEdges;
		fields?: Record<string, z.ZodType>;
		declared?: boolean;
		subClassOf?: string;
		links?: Record<string, TOfferedCall>;
		displayLabel?: string;
		index?: TIndexView;
	} = {},
): TDomainDefinition {
	const schema = z.object({ id: z.string(), generatedAtTime: z.string(), ...Object.fromEntries(Object.keys(properties).map((field) => [field, z.string()])), ...fields });
	return declareDomain({
		selectors: [selector],
		schema: fromJsonText(schema),
		description,
		topology: {
			persistedAs: label,
			identity: MADE_HERE,
			id: "id",
			accessLevel: Access.confidential,
			properties: { id: LinkRelations.IDENTIFIER.rel, ...properties },
			edges,
			...(subClassOf === undefined ? {} : { subClassOf }),
			...(links === undefined ? {} : { links }),
			...(displayLabel === undefined ? {} : { displayLabel }),
			...(index === undefined ? {} : { index }),
		},
		// A feature's `declare type` declaration marks what it registers this way.
		...(declared ? { ui: { declared: true } } : {}),
	});
}

/** The names a step's definition states: its stepper, its step and the method the two make. */
export const stepNames = (stepperName: string, stepName: string) => ({ stepperName, stepName, method: stepMethodName(stepperName, stepName) });

/** The steps given, the domains given, and the types the catalog given declares, as the show steps step returns them
 *  when they are all a run declares. */
export function stepsShown(
	steps: Array<
		{
			method: string;
			stepperName: string;
			stepName: string;
			pattern: string;
			/** The action phrase its stepper declares, where it declares one. */
			phrase?: string;
			description?: string;
			/** The media type of the step's description, where the step declares one. */
			descriptionMedia?: string;
			fallback?: boolean;
			kaname?: boolean;
			answersTheTurn?: boolean;
			paramDomains?: Record<string, string>;
			contract?: TStatedContract;
			recordData?: Record<string, string>;
			recordIds?: Record<string, string>;
			stepArgs?: Record<string, string>;
			inputSchema?: TStepDefinition["inputSchema"];
		} & TStepReads
	>,
	domains: TStepDefinitions["domains"] = {},
	concerns: TTypeCatalog = buildConcernCatalog({}, []),
): TStepDefinitions {
	// A step that does not state its input schema requires each of its parameters, and one that doesn't state its description is described as a test's.
	const described = steps.map((step) =>
		StepDescriptorSchema.parse({
			kind: ENTRY_KIND.step,
			inputSchema: { type: "object" as const, properties: {}, required: Object.keys(step.paramDomains ?? {}) },
			description: TEST_STEP,
			...step,
			// Each step requires what a step of actuality would: what it declares, a read at its level for a read, and otherwise its name.
			...stepRequirements(step.stepperName, step.stepName, step),
			stepperDescription: `the steps of ${step.stepperName}`,
			paramDomains: step.paramDomains ?? {},
			kaname: step.kaname === true,
			fallback: step.fallback === true,
			answersTheTurn: step.answersTheTurn === true,
		}),
	);
	const declared = { steppers: steppersOf(described), steps: described.map((step) => stepDefinition(step, true)), domains, concerns, predicates: [] };
	return readStepDefinitions({ version: contentHash(JSON.stringify(declared)), ...declared, ...counted(described.length) });
}

/** A dispatch over a run that declares what `shown` returns each time the page reads its steps; any other call throws. */
export const declaringSteps =
	(shown: () => TStepDefinitions): TDispatch =>
	(method) => {
		if (method === SHOW_STEP_DEFINITIONS_METHOD) return shown();
		throw new Error(`unexpected ${method}`);
	};

/** The steps the entity surface reads, as the show steps step describes them. */
const ENTITY_STEPS = [
	{ ...stepNames("GraphStepper", "getIndividualWithEdges"), pattern: "get vertex {label} {id}" },
	{ ...stepNames("ResourcesStepper", "annotations"), pattern: "get annotations for {label} {id}" },
	{ ...stepNames("GraphStepper", "getIncomingEdges"), pattern: "get incoming edges of {label} {id}" },
];
export const ENTITY_STEP_LIST = stepsShown(ENTITY_STEPS);

/** A windowed read of the edges that reach a record, as the page sends it: the read inside a skip inside a limit. */
const WindowedReadSchema = z.object({ statement: z.object({ params: z.object({ statement: z.object({ params: z.record(z.string(), z.unknown()) }) }) }) });

/** The step that reads the derivation actuality recorded for a step, which a site that serves a derivation holds. */
const DERIVATION_STEPS = [
	{ method: RPC_METHOD.RECORDED_DERIVATION, stepperName: "LogicStepper", stepName: "recordedDerivation", pattern: "show derivation of {step}" },
	{ method: RPC_METHOD.REQUIREMENT_DERIVATION, stepperName: "LogicStepper", stepName: "requirementDerivation", pattern: "derivation of requirement {requirement}" },
];
/** The claims an axiom's line evaluates, and the readings it proves a claim under where the claim doesn't hold. */
const CLAIM_STEPS = [
	{ method: RPC_METHOD.NOT_THAT, stepperName: "LogicStepper", stepName: "notThat", pattern: "not that {statements}" },
	{ method: RPC_METHOD.UNKNOWN_WHETHER, stepperName: "LogicStepper", stepName: "unknownWhether", pattern: "unknown whether {statements}" },
	{ method: RPC_METHOD.INDIVIDUAL_IS_A, stepperName: "LogicStepper", stepName: "individualIsA", pattern: "{address} is a {expression}" },
	{ method: RPC_METHOD.EVERY_IS_A, stepperName: "LogicStepper", stepName: "everyIsA", pattern: "every {sub} is a {sup}" },
];

/** A dispatch over the entity surface: the read of the step definitions returns {@link ENTITY_STEP_LIST}, the two entity steps route
 *  to the given responders (annotations defaults to an empty list), and anything else throws: the loud-failure signal. */
export function makeEntityDispatch(over: {
	entity: (params: Record<string, unknown>) => unknown;
	annotations?: () => unknown;
	claims?: (subject: string) => readonly TRecordClaim[];
	/** The derivation the call names: recorded for a step, or of a test requirement's verdict. */
	derivation?: (params: Record<string, unknown>) => unknown;
	/** The verdict of each claim the page evaluates, and the refusal a reading returns where the claim doesn't hold. */
	evaluated?: { verdict: TVerdict; refused: TRefusal };
	concerns?: TTypeCatalog;
	/** The steps of a conversation actuality offers, with their domains and the conversation target type that a turn is sent to. */
	asks?: { steps: ReadonlyArray<Parameters<typeof stepsShown>[0][number]>; domains: TStepDefinitions["domains"]; concerns: TTypeCatalog };
}): TDispatch {
	const claimsOf = (subject: string) => (over.claims === undefined ? [] : over.claims(subject));
	const { asks } = over;
	const steps = [...ENTITY_STEPS, ...(over.derivation === undefined ? [] : DERIVATION_STEPS), ...(over.evaluated === undefined ? [] : CLAIM_STEPS), ...(asks?.steps ?? [])];
	const concerns =
		asks === undefined ? over.concerns : { ...(over.concerns ?? buildConcernCatalog({}, [])), persisted: { ...over.concerns?.persisted, ...asks.concerns.persisted } };
	return (method, params) => {
		if (method === SHOW_STEP_DEFINITIONS_METHOD)
			return steps.length === ENTITY_STEPS.length && concerns === undefined ? ENTITY_STEP_LIST : stepsShown(steps, asks?.domains, concerns);
		if (DERIVATION_STEPS.some((step) => step.method === method) && over.derivation !== undefined) return over.derivation(params);
		if (over.evaluated !== undefined) {
			const { verdict, refused } = over.evaluated;
			// A claim's step holds where it is proved, and each reading holds over a claim whose verdict it states.
			const holdsAt = new Map<string, TVerdict>([
				[RPC_METHOD.INDIVIDUAL_IS_A, VERDICT.proved],
				[RPC_METHOD.EVERY_IS_A, VERDICT.proved],
				[RPC_METHOD.NOT_THAT, VERDICT.refuted],
				[RPC_METHOD.UNKNOWN_WHETHER, VERDICT.unknown],
			]).get(method);
			if (holdsAt !== undefined) {
				if (holdsAt !== verdict) throw new Error(refusalReason(refused));
				return refused;
			}
		}
		// The claims about a record are the EARL assertions whose subject is the record, read as the edges that reach its test subject.
		if (method === LIMITED_TO_METHOD) {
			const { label, id } = z.object({ label: z.string(), id: z.string() }).parse(WindowedReadSchema.parse(params).statement.params.statement.params);
			const asserted = label === EARL_LABEL.testSubject ? claimsOf(id).map((_, at) => ({ type: EARL_ASSERTION_EDGE.subject, direction: "in", target: { id: `${id} ${at}` } })) : [];
			return { edges: asserted, ...counted(asserted.length) };
		}
		if (method === GET_INDIVIDUAL_WITH_EDGES && params.label === EARL_LABEL.assertion) {
			const [subject, at] = String(params.id).split(" ");
			const claim = subject === undefined ? undefined : claimsOf(subject)[Number(at)];
			if (claim === undefined) throw new Error(`the test site doesn't hold the assertion ${String(params.id)}`);
			const { test, verdict, proof, madeBy } = claim;
			// The assertion states its step by reference, as a store returns it, except a step the reader may not read, which a store's read leaves
			// out: such a claim's `madeBy` names the assertion.
			return {
				vertex: { id: params.id, ...(madeBy.label === EARL_LABEL.assertion ? {} : { [EARL_ASSERTION_EDGE.wasStatedBy]: [{ "@id": curieOf(madeBy) }] }) },
				edges: [
					{ type: EARL_ASSERTION_EDGE.test, direction: "out", target: { name: test } },
					{ type: EARL_ASSERTION_EDGE.result, direction: "out", target: { id: `${String(params.id)} result`, outcome: OUTCOME_OF_VERDICT[verdict], info: proof } },
				],
				incomingCount: counted(0),
				stale: { invalidation: null },
				corrected: { correction: null },
				modelDerived: { verdict: VERDICT.refuted },
				taskStates: { tasks: [] },
			};
		}
		if (method === GET_INDIVIDUAL_WITH_EDGES && params.label === EARL_LABEL.testResult) {
			const [subject, at] = String(params.id).split(" ");
			const claim = subject === undefined ? undefined : claimsOf(subject)[Number(at)];
			if (claim === undefined) throw new Error(`the test site doesn't hold the result ${String(params.id)}`);
			return {
				vertex: { id: params.id },
				edges: claim.field === undefined ? [] : [{ type: EARL_RESULT_EDGE.pointer, direction: "out", target: { id: `${String(params.id)} pointer 0`, expression: claim.field } }],
				incomingCount: counted(0),
				stale: { invalidation: null },
				corrected: { correction: null },
				modelDerived: { verdict: VERDICT.refuted },
				taskStates: { tasks: [] },
			};
		}
		if (method === GET_INDIVIDUAL_WITH_EDGES) return over.entity(params);
		if (method === stepMethodName("ResourcesStepper", "annotations")) return over.annotations ? over.annotations() : annotationListOf([]);
		throw new Error(`unexpected ${method}`);
	};
}

/** Puts `view` in the document with the properties `stated` states, and returns it once it has drawn. The document is cleared after each test (`page-setup.ts`). */
export async function mounted<T extends HTMLElement & { readonly updateComplete: Promise<unknown> }>(view: T, stated: Partial<T> = {}): Promise<T> {
	document.body.append(Object.assign(view, stated));
	await view.updateComplete;
	return view;
}

/** The refusals `view` draws, each the object it hands to `<shu-refusal>`. What the element draws of one is stated in `shu-refusal.test.ts`. */
export const refusalsIn = (view: Element): TPageRefusal[] =>
	[...(view.shadowRoot ?? view).querySelectorAll<HTMLElement & { refusal: TPageRefusal }>(SHU_TAG.REFUSAL)].map(({ refusal }) => refusal);

/** The form of a call that `view` shows, or null while none is open. */
export const callFormIn = (view: Element): Element | null => (view.shadowRoot ?? view).querySelector(SHU_TAG.STEP_CALLER);

/** States `value` in the open input of the form `view` shows and sends it, as a reader does, once the form has read the step it calls. Returns the input. */
export async function stateInline(view: Element, value: string): Promise<HTMLInputElement | HTMLTextAreaElement> {
	const field = await vi.waitFor(() => {
		const shown = callFormIn(view)?.shadowRoot?.querySelector<HTMLInputElement | HTMLTextAreaElement>(concernSelector(pageConcern("step-inline-field")));
		if (shown === null || shown === undefined) throw new Error("the view doesn't show the input of a call's form");
		return shown;
	});
	field.value = value;
	field
		.closest("form")
		?.querySelector<HTMLButtonElement>(concernSelector(pageConcern("step-inline-send")))
		?.click();
	return field;
}

/** A report the page sent actuality through the monitor's client-log step. */
export type TReportedToRun = { level: THaibunLogLevel; source: string; message: string; attributes?: Record<string, unknown> };

/** Open the page's authority as a page actuality lets report to it: it holds what reporting requires, beside
 *  `withoutDelegation` and what `read` delegates. A test that opens one needs an IndexedDB for the page's key. */
export const openReportingPage = (read?: () => Promise<TDelegations>, withoutDelegation: string[] = []): Promise<TPageAuthority> =>
	openPageAuthority(read, [...PAGE_REPORT_ACTIONS, ...withoutDelegation]);

/** A dispatch that receives the page's reports to actuality as the monitor's client-log step does, holding each in `reported`;
 *  any other call throws. */
export function reportingTo(reported: TReportedToRun[]): TDispatch {
	return (method, params) => {
		if (method !== CLIENT_LOG_METHOD) throw new Error(`unexpected ${method}`);
		reported.push(params.event as TReportedToRun);
		return {};
	};
}

/** The actuality a test page carries. */
const CARRIED_RUN = { shape: CACHE_SHAPE, actuality: "r1", quads: [] };

/** Give the page the hydration a deployment writes, in place of any it carried. The page reads it at `hydrateFromDom`. */
export function hydrate(payload: unknown): HTMLScriptElement {
	document.getElementById(HYDRATION_ID)?.remove();
	const script = document.createElement("script");
	script.type = MEDIA_TYPE.json;
	script.id = HYDRATION_ID;
	script.textContent = JSON.stringify(payload);
	document.head.appendChild(script);
	return script;
}

/** The settings a deployment writes into a test page it serves. */
export const SERVED_SETTINGS: TDeploymentSettings = {
	responseTimeoutMs: RESPONSE_TIMEOUT_MS,
	streamReconnectAfterMs: RECONNECT_DELAY_MS,
	allowedWithoutDelegation: [],
	sitePrincipal: "did:site:test",
	verifiesDelegations: false,
	sharedCaches: false,
	build: { version: "test", builtAt: "2026-01-01T00:00:00.000Z" },
};

/** Returns the settings of a test page a deployment serves, with `settings` in place of the test kit's. */
export const servedWith = (settings: Partial<TDeploymentSettings>): TDeploymentSettings => ({ ...SERVED_SETTINGS, ...settings });

/** The actuality whose records a test page reads. */
export const PAGE_ACTUALITY = crypto.randomUUID();

/** Make this page a record of a run: it carries one, so it doesn't have a server behind it. */
export function carryAnActuality(): void {
	hydrate({ actualityId: PAGE_ACTUALITY, cache: CARRIED_RUN });
	hydrateFromDom();
}

/** Make it a page the instance at `base` served, with the actualityId of the records that instance holds, and the
 *  reader's authority installed, as the page's start installs it. */
export async function serveThePageFrom(base: string): Promise<void> {
	hydrate({ actualityId: await actualityAt(base), settings: SERVED_SETTINGS });
	hydrateFromDom();
	holdPageAuthority();
}

/** Make it a page a server served, with the hydration the server writes. */
export function serveThePage(): void {
	hydrate({ actualityId: PAGE_ACTUALITY, settings: SERVED_SETTINGS });
	hydrateFromDom();
}

/** Installs the reader's authority as the page's start installs it, with the invocation signer its composition holds. */
function holdPageAuthority(): void {
	holdInvocationSigner(httpInvocationSigner);
	invokesWithOwnRoot(heldOwnRootActions);
	installAuthority(authorityPort());
}

/** What a page that was delegated nothing holds, once it read that. */
const NOTHING_DELEGATED: TPageAuthority = { controller: "did:key:zTestPage", delegations: [], records: undefined, withoutDelegation: [] };

/** Makes the page one that read what it holds and holds the actions `may` states, in a test that starts on such a page or reaches one. */
export const pageHoldsWhere = (may: (action: string) => boolean): void => void installAuthority({ ...pageAuthorityPort(), may, held: () => pageAuthority() ?? NOTHING_DELEGATED });

/** Makes the page one that lacks the action the step `method` names requires, and holds every other. */
export const pageLacksStep = (method: string): void => pageHoldsWhere((action) => action !== requiredActionOf(method));

/** What a read of the step definitions shows, as the list a page holds that may call each step `mayCall` states, which is every step unless a test states otherwise. */
export const listHeld = (shown: Omit<TStepList, "mayCall">, mayCall: TStepList["mayCall"] = () => true): TStepList => ({ ...shown, mayCall });

/** Presses an action a column offers, as its control does. */
export const pressAction = (action: TColumnAction | undefined): void => action?.offered.press(action.act);

/** The message for a method a test's dispatch doesn't configure, which names the method and how to configure it. */
export const unconfiguredDispatchRefusal = (method: string): string =>
	`setupShuTest: a dispatch for "${method}" isn't configured. Pass setupShuTest({ dispatch: (method, params) => ... }) and return a wire result for the methods this test exercises.`;

export function setupShuTest(config: TShuTestConfig = {}): TShuTestHandle {
	clearEveryStoredField();
	const { may, delegator, writer, artifact = () => new Response(new Uint8Array(), { headers: { "content-type": MEDIA_TYPE.png } }) } = config;
	const eventStream = installCarriedEventStream();
	let site: TSite | undefined;
	const stopServing = servingThePage(artifact, () => site);
	const answers = (dispatch: TDispatch): void => void installConduit(new TestConduit(dispatch));
	const siteAnswers = (answer: TSite): void => {
		if (site === undefined) installServedConduit("", requirementsOfCall, heldOwnRootActions);
		site = answer;
	};
	if (config.site !== undefined) siteAnswers(config.site);
	else
		answers(
			config.dispatch ??
				((method) => {
					throw new Error(unconfiguredDispatchRefusal(method));
				}),
		);
	holdPageAuthority();
	installAuthority({
		...authorityPort(),
		...(delegator === undefined ? {} : { delegator: () => delegator }),
		...(writer === undefined ? {} : { writer: typeof writer === "string" ? () => Promise.resolve(writer) : writer }),
	});
	if (may !== undefined) pageHoldsWhere(may);
	installMemoryDeviceStore();
	serveThePage();
	return {
		emit: (event) => eventStream.emit(event),
		// A test stands in for a page: tearing it down ends the page, so what the page held is made afresh by the next.
		teardown: () => {
			// The views leave before the page ends, since a view that is still drawn reads what the page holds.
			document.body.replaceChildren();
			// A page that ends writes the fields it holds, so none is written during the next test.
			pagePreferences().flush();
			stopServing();
			eventStream.close();
			endPage();
		},
		answers,
		siteAnswers,
		eventStream,
	};
}

/** Ends the page and starts the next, with its hydration read and the reader's authority installed, as the page's start
 *  reads and installs them. A test that
 *  builds a page without `setupShuTest` starts each page here. */
export function newPage(): void {
	endPage();
	// A test without a document stands for a page without a hydration element.
	if (typeof document === "undefined") installHydration(readHydration({ take: () => undefined }));
	else hydrateFromDom();
	holdPageAuthority();
}

/** Takes the page to the address whose hash is `hash`, or without a hash for "", as a reader's link, an edited address, Back and Forward do: the browser
 *  changes its address and then reports the arrival. */
export function arriveAt(hash: string): void {
	// A page follows its arrivals from its start.
	routeCell();
	window.history.pushState(null, "", hash === "" ? window.location.pathname : hash);
	window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Removes the stored fields of every tag, so a test starts as a reader's first page does. */
export function clearEveryStoredField(): void {
	for (const key of Object.keys(window.localStorage)) if (key.startsWith(storedFieldsKey(""))) clearStoredFields(key.slice(storedFieldsKey("").length));
}

/** Removes every instance's stored fields of `tag`, and the writes the page holds for them, so a test starts without
 *  them. */
export function clearStoredFields(tag: string): void {
	pagePreferences().flush();
	window.localStorage.removeItem(storedFieldsKey(tag));
}

/** Returns the messages of the errors the page reports while `fn` runs, as an error a listener or an element's connection
 *  throws, which the browser reports to the window rather than to the caller. */
export function reportedErrors(fn: () => void): string[] {
	const reported: string[] = [];
	const onError = (e: ErrorEvent): void => {
		reported.push(e.message);
		e.preventDefault();
	};
	window.addEventListener("error", onError);
	try {
		fn();
	} finally {
		window.removeEventListener("error", onError);
	}
	return reported;
}

/** Stores `fields` for the instance `key` of `tag` at once, as an element that wrote them on an earlier page did. */
export function storeFields(tag: string, key: string, fields: Record<string, unknown>): void {
	pagePreferences().write(tag, key, () => fields);
	pagePreferences().flush();
}

/** Resolves on the next task, once the promises and events under way have settled. */
export const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

export type TManualClock = { clock: TClock; advance(ms: number): void; turn(): Promise<boolean>; idle(): Promise<void> };

/** A clock a test moves, which runs each delay and frame as its instant reaches it, in order. `advance` moves it by `ms`. `turn` moves it to the
 *  instant the first of them is due, once what is under way has settled, and resolves once what that one starts has settled, with whether one was
 *  held. `idle` takes a turn until none is held. */
export function manualClock(start: number): TManualClock {
	let now = start;
	let held = 0;
	const due = new Map<number, { at: number; fn: () => void }>();
	const hold = (at: number, fn: () => void): (() => void) => {
		const id = held++;
		due.set(id, { at, fn });
		return () => due.delete(id);
	};
	const advance = (ms: number): void => {
		const until = now + ms;
		for (let first = earliest(due, until); first !== undefined; first = earliest(due, until)) {
			const [id, { at, fn }] = first;
			due.delete(id);
			now = at;
			fn();
		}
		now = until;
	};
	const turn = async (): Promise<boolean> => {
		await nextTask();
		const first = earliest(due, Number.POSITIVE_INFINITY);
		if (first === undefined) return false;
		advance(first[1].at - now);
		await nextTask();
		return true;
	};
	return {
		clock: { now: () => now, elapsed: () => now, after: (ms, fn) => hold(now + ms, fn), frame: (fn) => hold(now, fn) },
		advance,
		turn,
		idle: async () => {
			while (await turn());
		},
	};
}

/** The refusal of a clock for a page that holds one, whose parts already run by it. */
export const PAGE_CLOCK_HELD =
	"movedPageClock: the page holds a clock already, and what it started runs by that one. Call it at the page's start, before the test sets the page up.";

/** Installs a clock the test moves as the page's, from 0, and returns it. Throws where the page holds a clock already. */
export function movedPageClock(): TManualClock {
	const time = manualClock(0);
	if (installClock(time.clock) !== time.clock) throw new Error(PAGE_CLOCK_HELD);
	return time;
}

/** Returns the held call due earliest at or before `until`, where one is held. */
function earliest(due: Map<number, { at: number; fn: () => void }>, until: number): [number, { at: number; fn: () => void }] | undefined {
	let found: [number, { at: number; fn: () => void }] | undefined;
	for (const entry of due) if (entry[1].at <= until && (found === undefined || entry[1].at < found[1].at)) found = entry;
	return found;
}

/** Waits until `view` has rendered, and the virtual column in it has drawn its rows. */
export async function rowsDrawn(view: LitElement): Promise<void> {
	await view.updateComplete;
	const column = view.localName === SHU_TAG.VIRTUAL_COLUMN ? view : view.renderRoot.querySelector<LitElement>(SHU_TAG.VIRTUAL_COLUMN);
	await column?.updateComplete;
	await column?.renderRoot.querySelector<LitElement>("lit-virtualizer")?.updateComplete;
}

/** Waits until a record column has rendered its body: its markdown renderer loads at the first body it renders, and the
 *  body shows it is reading until then. */
export async function bodyRendered(column: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> {
	await column.updateComplete;
	await vi.waitFor(() => {
		if (column.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["body-reading"]))) throw new Error("the column's body is reading");
	});
	await column.updateComplete;
}

/** Returns the graph scope the provider above `element` states to it, as a graph view under that provider reads it, or undefined
 *  for an element without a provider above it. */
export function providedGraphScope(element: Element): TGraphScope | undefined {
	let provided: TGraphScope | undefined;
	element.dispatchEvent(
		new ContextEvent(GraphScopeContext, element, (scope) => {
			provided = scope;
		}),
	);
	return provided;
}
