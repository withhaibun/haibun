/**
 * The page's calls of actuality's steps (`page/pipelines/call-step.ts`) and its reads of actuality's records
 * (`page/pipelines/read-records.ts`), as a view and a read take them: a read calls the site, and reads the graph the page
 * holds where the site doesn't respond.
 */
import * as z from "zod";
import { type TDensityResult, type TGraphQueryResult, type TIncomingEdges, pageBound, type TReachingWindow } from "@haibun/core/lib/quad-types.js";
import { variablesSetBy } from "../derivations/step-variables.js";
import { ShownHoldingsSchema, type THoldings } from "@haibun/core/lib/domains/holdings.js";
import { ShownUnificationSchema, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { RelatedRecordsSchema } from "../domains/related-records.js";
import type { TEvidence, TRecordClaim } from "../domains/claims.js";
import { BodyDigestSchema } from "@haibun/core/lib/domains/body-digest.js";
import { BODY_DIGEST, EVIDENCE_EDGE, LinkRelations, QuoteAnchorSchema, SOURCE_DIGEST, SpecificResourceSchema } from "@haibun/core/lib/domains/resources.js";
import { anchorStateOf } from "@haibun/core/lib/domains/quote-anchor.js";
import { catalog } from "./catalog-controller.js";
import { idOf } from "./record-controller.js";
import { persistedTypeOf } from "@haibun/core/lib/records/derivations/concern-type.js";
import {
	EARL_ASSERTION_EDGE,
	EARL_LABEL,
	EARL_OUTCOME,
	EARL_RESULT_EDGE,
	PointerSchema,
	TestCaseSchema,
	TestResultSchema,
	VERDICT_OF_OUTCOME,
} from "@haibun/core/lib/domains/earl.js";
import { curieOf, referencedNames, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { loadedOnFirstUse, pageConduit, pageHydration, pageRegistry, registryScope } from "../root.js";
import { readSteps } from "../pipelines/read-steps.js";
import { heldCatalog } from "../pipelines/held-catalog.js";
import { catalogVocabulary } from "../derivations/link-vocabulary.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { searchedLinkTargets, type TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import type { TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import * as Reads from "../pipelines/read-records.js";
import * as CallStep from "../pipelines/call-step.js";
import type { TLink } from "../domains/links.js";
import { noteFailedRead, PAGE_AGAIN } from "../domains/refusal.js";
import type { TConduit } from "../ports.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TApproveCall } from "@haibun/core/lib/rpc-wire.js";
import { RPC_METHOD } from "../../domains/elements.js";
import { cachedGraph, pageReadDeclarations, readsHeldGraph } from "../client-cache/controllers/device-controller.js";
import { pageSelection, type TPageSelection } from "./page-window-controller.js";
import { appAccessLevel } from "./view-query-controller.js";
import { readWindowedSource, unmarked, type WindowedSource } from "../derivations/windowed-source.js";
import type { TAccessQueryLevel } from "../domains/view-query.js";
import type { TActualityGraph } from "../client-cache/ports.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";

/** What a read reads. A page that carries a record of actuality, or reads another actuality's records, reads what it holds. */
const compiler = loadedOnFirstUse(() => import("@haibun/core/lib/records/derivations/compiled-expression.js"));
/** A view of the page's conduit that marks each call it fails with the call it made, so the refusal of a read that didn't reach the site
 *  names that call as its read-again link. The page's installed conduit itself stays the instance a test installs. */
function namingFailedReads(conduit: TConduit): TConduit {
	const marked = <T>(link: TLink, call: () => Promise<T>): Promise<T> =>
		call().catch((err: unknown) => {
			if (err instanceof Error) noteFailedRead(err, { method: link.method, params: link.params });
			throw err;
		});
	return {
		follow: (link, why, schema, signal) => marked(link, () => conduit.follow(link, why, schema, signal)),
		followStream: (link, onChunk, opts) => marked(link, () => conduit.followStream(link, onChunk, opts)),
		group: (why, fn) => conduit.group(why, (g) => fn(namingFailedReads(g))),
		sign: (link) => conduit.sign(link),
	};
}
const readConduit = (): TConduit => namingFailedReads(pageConduit());

const scope = (): Reads.TReadScope => ({
	readsSite: pageHydration().carried() === undefined && !readsHeldGraph(),
	steps: () => readSteps(registryScope()),
	conduit: readConduit,
	catalog: () => heldCatalog(pageRegistry(), "the catalog a read of the records reads"),
	held: cachedGraph,
	declarations: pageReadDeclarations,
	compiler,
});

/** What a call reads: actuality's steps, the conduit, and what a carried record of actuality's step produced. */
const callScope = (): CallStep.TCallScope => ({ steps: () => readSteps(registryScope()), conduit: readConduit, carried: (method) => pageHydration().carriedProducts(method) });

/** Calls the step `step` names with `params`, and returns what the step returned, parsed by `schema`, or the refusal. `signal`
 *  stops the call. */
export const callStep = <S extends z.ZodType>(
	step: string,
	params: Record<string, unknown>,
	why: string,
	schema: S,
	signal?: AbortSignal,
): Promise<CallStep.TCallOutcome<z.output<S>>> => CallStep.callStep(callScope(), step, params, why, schema, signal);

/** Returns the outcome of a view's read that throws its failure: what it returned, or its failure as the page's refusal. */
export const readOutcome = <T>(read: () => Promise<T>): Promise<CallStep.TCallOutcome<T>> => CallStep.outcomeOf(read);

/** Follows a call a record links, and returns what the call returned, parsed by `schema`. Throws the call's failure. */
export const followCall = <S extends z.ZodType>(link: TCallLink, why: string, schema: S, signal?: AbortSignal): Promise<z.output<S>> =>
	CallStep.followCall(callScope(), link, why, schema, signal);

/** Signs the call `link` names without sending it, holds it under the challenge an approve remedy's step issues, and returns the address
 *  of the approval page on it. */
export const heldForApproval = (link: TCallLink, remedy: TApproveCall): Promise<string> => CallStep.heldForApproval(callScope(), link, remedy);

/** Follows `link` through the conduit, and returns what the step returned, parsed by `schema`, or the refusal. `signal` stops
 *  the call. */
export const followLink = <S extends z.ZodType>(link: TLink, why: string, schema: S, signal?: AbortSignal): Promise<CallStep.TCallOutcome<z.output<S>>> =>
	CallStep.outcomeOf(() => readConduit().follow(link, why, schema, signal));

/** Returns the unification, as a read: at the moment `asOf` names, or now, over the facts of `window` where it is stated. `signal` stops the read. */
export const unificationRead = (asOf: string | undefined, window: TTimeWindow | undefined, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TUnification>> =>
	asOf === undefined
		? CallStep.readStep(callScope(), RPC_METHOD.SHOW_UNIFICATION, window === undefined ? {} : { window }, "the unification", ShownUnificationSchema, signal)
		: callStep(RPC_METHOD.AS_OF, { asOf, statement: { method: RPC_METHOD.SHOW_UNIFICATION, params: {} } }, `the unification as of ${asOf}`, ShownUnificationSchema, signal);

/** Returns what the page's key holds of the records `selection` selects, by category, and what steps reach from there. `signal` stops the read. */
export const holdingsRead = (selection: TPageSelection, signal?: AbortSignal): Promise<CallStep.TCallOutcome<THoldings>> =>
	CallStep.readStep(callScope(), RPC_METHOD.SHOW_HOLDINGS, { selection }, "what this page holds", ShownHoldingsSchema, signal);

/** Returns the records related to a record, `depth` edges away, and the root record of their thread. `signal` stops the read. */
export const relatedRecords = (label: string, id: string, depth: number, signal?: AbortSignal): Promise<CallStep.TCallOutcome<z.output<typeof RelatedRecordsSchema>>> =>
	callStep(RELATED_STEP, { label, id, depth }, `the records related to ${label}:${id}`, RelatedRecordsSchema, signal);

/** Returns the ids of the records each type's query selects in the graph the page holds, at most `perTypeLimit` of each. */
export const heldSelectedRecords = (ask: Parameters<typeof Reads.heldSelectedRecords>[1]): ReturnType<typeof Reads.heldSelectedRecords> => Reads.heldSelectedRecords(scope(), ask);

/** Returns the first `limit` variables the step `id` set, by the edge each variable's record holds to the steps that set it, and how many
 *  there are, or the refusal. */
export const variablesSetByRead = (persistedAs: string, id: string, limit: number, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TGraphQueryResult>> =>
	queryRead({ ...variablesSetBy({ label: persistedAs, id }), accessLevel: appAccessLevel(), bound: pageBound(limit), offset: 0 }, signal);

/** The step that reads the records related to a record. */
const RELATED_STEP = "getRelated";

/** How many records a list of a type's records holds. */
const LIST_LIMIT = 100;

/** Returns the rows a graph query names. */
export const queryGraph = (query: Reads.TPageQuery, signal?: AbortSignal): Promise<TGraphQueryResult> => Reads.queryGraph(scope(), query, signal);

/** Returns the records `query` names of those the site holds, each as `record` reads it. The page's own copy isn't read. */
export const rowsOnSite = <T>(query: Omit<Reads.TPageQuery, "expression">, record: z.ZodType<T>, signal?: AbortSignal): Promise<T[]> =>
	Reads.rowsOnSite(scope(), query, record, signal);

/** Returns a record with its edges as the site holds it. The page's own copy isn't read. */
export const recordOnSite = (name: TRecordName): Promise<TIndividualWithEdges> => Reads.recordOnSite(scope(), name);

/** Returns every record of the type `label` the site holds, each as `record` reads it. The page's own copy isn't read. */
export const recordsOnSite = <T>(label: string, record: z.ZodType<T>, signal?: AbortSignal): Promise<T[]> => Reads.recordsOnSite(scope(), label, record, signal);

/** The link grammar's vocabulary as the page's catalog states it. */
export const linkVocabulary = (): TLinkVocabulary => catalogVocabulary(scope().catalog());

/** Searches the site's store at the page's access level for the records a typed link's draft can name, signed by the page's key.
 *  Where the search is refused or the site doesn't respond, it reads nothing and states why. */
export const searchLinkTargets: TSearchLinkTargets = async (draft) => {
	try {
		return await searchedLinkTargets(draft, linkVocabulary(), appAccessLevel(), queryGraph);
	} catch (err) {
		return { unread: `link completion reads no store: ${errorDetail(err)}` };
	}
};

/** A record a read of one or more types returned, with its type. */
export type TTypedRecord = { readonly type: string; readonly row: Record<string, unknown> };

/** Records of one or more types, in the order a list offers them, and how many records the read matched, which may be more. `words` is what a
 *  reader typed to find them, and is empty for the first window of the types' records. */
export type TTypeRecords = { readonly records: readonly TTypedRecord[]; readonly matched: number; readonly words: string };

/** Returns the records of `types` a reader is offered at the page's access level, or the refusal: without `words` the first window of each type, and with words what the
 *  store finds for them, by link completion's search limited to the types. `why` states the read. */
export async function typeRecords(types: readonly string[], words: string, why: string, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TTypeRecords>> {
	if (words === "") {
		const listed = await Promise.all(types.map(async (type) => ({ type, read: await listRecords(type, why, signal) })));
		const records: TTypedRecord[] = [];
		let matched = 0;
		for (const { type, read } of listed) {
			if (!read.ok) return read;
			records.push(...read.value.vertices.map((row) => ({ type, row })));
			matched += read.value.total;
		}
		return { ok: true, value: { records, matched, words } };
	}
	const rows: Record<string, unknown>[] = [];
	const vocab = linkVocabulary();
	const searched = await CallStep.outcomeOf(() =>
		searchedLinkTargets({ from: 0, words, rel: LinkRelations.MENTIONS.rel, types }, vocab, appAccessLevel(), async (query) => {
			const page = await queryGraph(query, signal);
			rows.push(...page.vertices);
			return page;
		}),
	);
	if (!searched.ok) return { ok: false, refusal: { ...searched.refusal, error: `${why}: ${searched.refusal.error}` } };
	const found = searched.value;
	if ("unread" in found) return { ok: false, refusal: { error: `${why}: ${found.unread}`, remedy: PAGE_AGAIN } };
	const records = found.hits.map(({ persistedAs, id }) => {
		const idField = vocab.typeOf(persistedAs)?.id;
		const row = rows.find((read) => read["@type"] === persistedAs && idField !== undefined && String(read[idField]) === id);
		if (row === undefined) throw new Error(`the search for "${words}" offers ${persistedAs}:${id}, which none of its reads returned`);
		return { type: persistedAs, row };
	});
	return { ok: true, value: { records, matched: Math.max(found.matched, records.length + (found.more ? 1 : 0)), words } };
}

/** Returns a record with its edges, at `accessLevel`. */
export const readIndividual = (label: string, id: string, accessLevel: TAccessQueryLevel, signal?: AbortSignal): Promise<TIndividualWithEdges> =>
	Reads.readIndividual(scope(), label, id, accessLevel, signal);

/** Returns a record with its edges, at `accessLevel`, or the refusal. */
export const recordReadAt = (label: string, id: string, accessLevel: TAccessQueryLevel, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TIndividualWithEdges>> =>
	CallStep.outcomeOf(() => readIndividual(label, id, accessLevel, signal));

/** Returns a record with its edges, at the page's access level, or the refusal. */
export const recordRead = (label: string, id: string, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TIndividualWithEdges>> =>
	recordReadAt(label, id, appAccessLevel(), signal);

/** Returns the rows a graph query names, or the refusal. */
export const queryRead = (query: Reads.TPageQuery, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TGraphQueryResult>> => CallStep.outcomeOf(() => queryGraph(query, signal));

/** Returns the rows `query` names from its offset, of the records the page selects (`pageSelection`), as a source that reads each later window of rows of the
 *  same records as a table reaches it, or the refusal. */
export async function queryWindowRead(query: Reads.TWindowQuery, signal?: AbortSignal): Promise<CallStep.TCallOutcome<WindowedSource<Record<string, unknown>>>> {
	const selecting = { ...query, ...pageSelection() };
	const first = await queryRead(selecting, signal);
	if (!first.ok) return first;
	return { ok: true, value: querySource(selecting, first.value, query.bound.limit) };
}

/** Returns the rows `query` names as a source that holds `held`, the rows from the query's offset, and reads each later window of `size` rows, and where a
 *  record is now. */
// C-DECISION: a term ranks its records by their scores, which a read doesn't state a position in, so a list of them stays at its row as others arrive before it.
export function querySource(query: Reads.TPageQuery & { offset: number }, held: TGraphQueryResult, size: number): WindowedSource<Record<string, unknown>> {
	const { present: _cards, corrections: _corrections, ...placed } = query;
	const indexOf = async (row: Record<string, unknown>) => (await queryGraph({ ...placed, bound: pageBound(1), offset: 0, skipCount: true, placing: idOf(row) })).placed;
	return readWindowedSource<Record<string, unknown>>({
		size,
		read: (start, end) => queryGraph({ ...query, bound: pageBound(end - start), offset: start }),
		indexOf: query.textQuery === undefined ? indexOf : undefined,
		held,
		from: query.offset,
		markers: unmarked,
	});
}

/** Returns the edges that reach a record, in `window`, at the page's access level, or the refusal. */
export const incomingRead = (label: string, id: string, window: TReachingWindow, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TIncomingEdges>> =>
	CallStep.outcomeOf(() => incomingEdges(label, id, window, signal));

/** Whether the page can read the edges that reach a record. */
export const readsIncoming = (): Promise<boolean> => Reads.readsIncoming(scope());

/** Returns the edges that reach a record, in `window`, at the page's access level. */
export const incomingEdges = (label: string, id: string, window: TReachingWindow, signal?: AbortSignal): Promise<TIncomingEdges> =>
	Reads.incomingEdges(scope(), label, id, appAccessLevel(), window, signal);

/** The records an EARL assertion's edges reach that the page reads of a claim: its test case's sentence, and its result. */
const ClaimTestSchema = TestCaseSchema.pick({ name: true });
/** The record an edge of `edge`'s type points at from a read record's edges, where the record holds one. */
const outgoingTarget = <T>(edges: readonly { type: string; direction?: string; target: T }[], edge: string): T | undefined =>
	edges.find(({ type, direction }) => type === edge && direction === OUTGOING)?.target;
/** The direction of an edge a read record holds to another record. */
const OUTGOING = "out";

const ClaimResultSchema = TestResultSchema.pick({ id: true, outcome: true, info: true });
const ClaimPointerSchema = PointerSchema.pick({ expression: true });
const AssertedSchema = z.looseObject({ id: z.string() });

/** The step `vertex` names through `rel`, or undefined where the reader may not read that step, since a read leaves its reference out. */
const stepBy = (vertex: Record<string, unknown>, rel: string): TRecordName | undefined => referencedNames(vertex[rel])[0];

/** Returns the claims the reasoner made about the record `label` `id`: each EARL assertion whose subject is the record's typed
 *  CURIE, with the sentence of its test case, the field its result applies at, the verdict its outcome states, its proof, and the
 *  step whose outcome it states, or the assertion itself where the read leaves out a step the reader may not read. */
export async function recordClaims(label: string, id: string): Promise<TRecordClaim[]> {
	const { edges } = await incomingEdges(EARL_LABEL.testSubject, curieOf({ label, id }), { bound: pageBound(MAX_PAGE_ROWS), offset: 0 });
	const asserted = edges.filter(({ type, direction }) => type === EARL_ASSERTION_EDGE.subject && direction === "in").map(({ target }) => AssertedSchema.parse(target).id);
	return Promise.all(
		asserted.map(async (assertion): Promise<TRecordClaim> => {
			const { vertex, edges: parts } = await readIndividual(EARL_LABEL.assertion, assertion, appAccessLevel());
			const reached = (edge: string) => outgoingTarget(parts, edge);
			const { name } = ClaimTestSchema.parse(reached(EARL_ASSERTION_EDGE.test));
			const { id: resultId, outcome, info } = ClaimResultSchema.parse(reached(EARL_ASSERTION_EDGE.result));
			if (outcome !== EARL_OUTCOME.passed && outcome !== EARL_OUTCOME.failed && outcome !== EARL_OUTCOME.cantTell)
				throw new Error(`the assertion ${assertion} states the outcome ${outcome}, which a claim's verdict doesn't state`);
			if (info === undefined) throw new Error(`the assertion ${assertion} doesn't state the proof of its claim`);
			const { edges: resultParts } = await readIndividual(EARL_LABEL.testResult, resultId, appAccessLevel());
			const pointerTarget = outgoingTarget(resultParts, EARL_RESULT_EDGE.pointer);
			const field = pointerTarget === undefined ? undefined : ClaimPointerSchema.parse(pointerTarget).expression;
			const madeBy = stepBy(vertex, LinkRelations.WAS_STATED_BY.rel) ?? { label: EARL_LABEL.assertion, id: assertion };
			return { test: name, ...(field === undefined ? {} : { field }), verdict: VERDICT_OF_OUTCOME[outcome], proof: info, madeBy };
		}),
	);
}

/** What an evidence read reads of a passage and of its Body: the digest of the Body as the passage quoted it, and the Body's digest. */
const PassageDigestSchema = SpecificResourceSchema.pick({ [SOURCE_DIGEST]: true });

/** Returns the passages a `label` record cites as evidence of its values, from its `edges`: each passage's quote by its selector,
 *  the Body its source is, whether the Body reads as the passage quoted it (`anchorStateOf`), and the step that generated it. A type whose catalog entry doesn't state the evidence edge reads as citing an empty list. */
export function recordEvidence(label: string, edges: readonly { type: string; direction?: string; target: Record<string, unknown> }[]): Promise<TEvidence[]> {
	const passageType = catalog().type(label)?.reachedBy(EVIDENCE_EDGE.rel);
	if (passageType === undefined) return Promise.resolve([]);
	const cited = edges.filter(({ type, direction }) => type === EVIDENCE_EDGE.rel && direction !== "in").map(({ target }) => idOf(target));
	// A record's passages mostly quote one Body, which is read once for its digest.
	const digests = new Map<string, Promise<string>>();
	const heldDigest = (label: string, id: string): Promise<string> => {
		const held = digests.get(id);
		const reading = held === undefined ? readIndividual(label, id, appAccessLevel()).then(({ vertex }) => BodyDigestSchema.parse(vertex)[BODY_DIGEST]) : held;
		digests.set(id, reading);
		return reading;
	};
	return Promise.all(
		cited.map(async (passage): Promise<TEvidence> => {
			const { vertex, edges: parts } = await readIndividual(passageType, passage, appAccessLevel());
			const reached = (edge: string) => outgoingTarget(parts, edge);
			const source = reached(LinkRelations.HAS_SOURCE.rel);
			const label = source === undefined ? undefined : persistedTypeOf(source);
			if (source === undefined || label === undefined) throw new Error(`the passage ${passage} doesn't name the typed record its source is`);
			const step = stepBy(vertex, LinkRelations.WAS_GENERATED_BY.rel);
			const { [SOURCE_DIGEST]: stated } = PassageDigestSchema.parse(vertex);
			const held = await heldDigest(label, idOf(source));
			return {
				quote: QuoteAnchorSchema.parse(reached(LinkRelations.HAS_SELECTOR.rel)),
				source: { label, id: idOf(source) },
				state: anchorStateOf(stated, held),
				...(step === undefined ? {} : { extractedBy: step.id }),
			};
		}),
	);
}

/** Returns the passages a record cites as evidence of its values, or the refusal. */
export const recordEvidenceRead = (label: string, edges: Parameters<typeof recordEvidence>[1]): Promise<CallStep.TCallOutcome<TEvidence[]>> =>
	CallStep.outcomeOf(() => recordEvidence(label, edges));

/** Returns the claims the reasoner made about the record `label` `id`, or the refusal. */
export const recordClaimsRead = (label: string, id: string): Promise<CallStep.TCallOutcome<TRecordClaim[]>> => CallStep.outcomeOf(() => recordClaims(label, id));

/** Returns the options a type's sub-search fields offer, by field. */
export const selectValuesFor = (label: string) => Reads.selectValuesFor(scope(), label);

/** Returns how many records fall in each division of a span, by how each turned out. */
export const densityOf = (query: Reads.TPageDensity): Promise<TDensityResult> => Reads.densityOf(scope(), query);

/** Returns a bounded list of a type's records at the page's access level, or the refusal. `why` states the read. */
async function listRecords(label: string, why: string, signal?: AbortSignal): Promise<CallStep.TCallOutcome<TGraphQueryResult>> {
	const listed = await CallStep.outcomeOf(() => queryGraph({ label, accessLevel: appAccessLevel(), bound: pageBound(LIST_LIMIT) }, signal));
	return listed.ok ? listed : { ok: false, refusal: { ...listed.refusal, error: `${why}: ${listed.refusal.error}` } };
}

/** Returns actuality as the page reads it: what the site returns, and what the page holds where the site doesn't respond. A view
 *  reads actuality through it where the view is made. */
export const pageActualityGraph = (): TActualityGraph => ({
	query: queryGraph,
	density: densityOf,
	declares: (label) => heldCatalog(pageRegistry(), `whether the catalog declares ${label}`).type(label) !== undefined,
});
