// @vitest-environment jsdom
/**
 * The shu app and external clustered viewers ship as separate IIFE
 * bundles. Each carries its own copy of this module's *bindings*, but the
 * live store of snapshots is hoisted to a `globalThis` singleton. That means one
 * HTTP fetch populates one in-memory snapshot regardless of how many bundles
 * are importing the module.
 *
 * These tests pin that contract by simulating the cross-bundle case: a fresh
 * import of the module in a new module-graph context (achieved here by
 * deleting the cached module) sees the same singleton store.
 */
import { mergedAt } from "@haibun/core/lib/test/lib.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { PageWindowSchema, type TPageWindow } from "../../domains/page-window.js";
import { visitsHeldBy, VISIT, WINDOW_DOMAINS } from "@haibun/core/lib/test/time-window-conformance.js";
import { newStoreChain, QuadStore } from "@haibun/core/lib/steps/pipelines/quad-store.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { hasValue, manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { catalogOf, declareCatalog, declareRegistry, declareSpec, declareGraphSpec, GRAPH_READ_STEPS } from "../../../test/catalog-fixture.js";
import { setupShuTest, stepsShown, type TDispatch, stepNames, type TShuTestHandle } from "../../../test/setup.js";
import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { GraphDataController, currentSnapshot, mergeIntoSnapshots, pinSubjects } from "./graph-data-controller.js";
import { DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { SNAPSHOTS_KEY } from "../root.js";
import { GRAPH_SLOT_KEY } from "../../client-cache/root.js";
import { cachedGraph, installGraph } from "../../client-cache/controllers/device-controller.js";
import { PAGE_ROWS, subjectKey, type TQuad, pageBound } from "@haibun/core/lib/quad-types.js";
import { ACCESS_BROADEST_FIRST, Access, BODY_LABEL, AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { DeviceGraph } from "../../client-cache/pipelines/device-graph.js";
import { MemoryQuads } from "../../client-cache/pipelines/memory-quads.js";
import { cachedGraphOver } from "../../client-cache/actuality-store.test-fake.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { buildConcernCatalog, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { pagePinned } from "../../adapters/page-held.js";
import { OPEN_TEST_LEVELS, servedTypes, storeDeclaring } from "@haibun/core/lib/test/declared-types.js";
import { selectAccessLevel } from "../../controllers/view-query-controller.js";
import { selectValuesFor, queryGraph, readIndividual } from "../../controllers/read-controller.js";
import { SUB_SEARCH_BOUND } from "../../derivations/catalog.js";
import { STALE_FIELD, STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { measureResponse, statedAgainst } from "@haibun/core/lib/test/response-size.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { edgeDeclarationsOf } from "@haibun/core/lib/records/derivations/edge-declarations.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const PINNED = stepMethodName("P", "pinned");

/** Stream one subject's quads as a single batch, mirroring how SSE delivers an upsert. */
function feedSubject(type: string, subject: string, props: number): void {
	const batch: TQuad[] = [];
	for (let p = 0; p < props; p++) batch.push({ accessLevel: Access.confidential, subject, predicate: `p${p}`, object: `v${p}`, namedGraph: type, timestamp: 1 });
	mergeIntoSnapshots(batch);
}

/** What the page caches, held in memory: the one place that holds quads a site wrote as they were written. */
const pageCache = (): DeviceGraph => new DeviceGraph(new MemoryQuads("graph-data-test", 1000), () => servedTypes({ Email: { filters: ["folder"] }, Note: {} }));

let page: TShuTestHandle;
beforeEach(() => {
	page = setupShuTest({
		site: () => {
			throw new TypeError("this page lacks a server");
		},
	});
});
afterEach(() => page.teardown());

/** A read of the graph that no query and no window of time narrows. */
const UNNARROWED = { queries: {}, pageWindow: undefined };
/** How each read of these tests is drawn and ended: it draws no part, and runs to its end. */
const READING = { drawn: () => Promise.resolve(), signal: new AbortController().signal };

describe("the page's one store of graph snapshots", () => {
	it("holds the store on the page, where another bundle's copy of this module finds it", () => {
		declareSpec({ types: [] });
		feedSubject("Email", "e-1", 2);
		const held = pagePinned(SNAPSHOTS_KEY, () => {
			throw new Error("the page doesn't hold the graph's snapshots");
		});
		expect(held.current("").quads.length).toBe(2);
	});
});

describe("a merge into the snapshots is bounded by the limit (the OOM fix)", () => {
	afterEach(() => selectAccessLevel(AccessQuery.all));
	beforeEach(() => {
		declareSpec({ types: ["Note", BODY_LABEL], edgeRanges: { Note: { hasBody: [BODY_LABEL] } }, owned: { Note: ["hasBody"] } });
	});

	it("caps retained quads at the per-type limit regardless of how many subjects stream in", () => {
		const TYPES = 5;
		const SUBJECTS_PER_TYPE = 2_000; // far over the limit
		const PROPS = 3;
		for (let t = 0; t < TYPES; t++) for (let s = 0; s < SUBJECTS_PER_TYPE; s++) feedSubject(`T${t}`, `T${t}-${s}`, PROPS);

		const snap = currentSnapshot("");
		for (const c of snap.clusters) {
			expect(c.sampledCount).toBe(DEFAULT_PER_TYPE_LIMIT); // sample capped at the limit
			expect(c.omittedCount).toBe(SUBJECTS_PER_TYPE - DEFAULT_PER_TYPE_LIMIT); // the rest counted, not retained
			expect(Object.keys(c.displayLabels).length).toBe(DEFAULT_PER_TYPE_LIMIT); // every retained subject is labelled
		}
		// ~30k subjects streamed; retained quads are bounded by limit × types × props, not total.
		expect(snap.quads.length).toBeLessThanOrEqual(DEFAULT_PER_TYPE_LIMIT * TYPES * PROPS);
	});

	it("pinned (expanded) subjects are retained even past the limit", () => {
		pinSubjects([subjectKey({ namedGraph: "P", subject: PINNED })], "");
		for (let s = 0; s < 500; s++) feedSubject("P", `P-${s}`, 2); // fill far past the limit
		feedSubject("P", PINNED, 2); // arrives after the limit is full

		const snap = currentSnapshot("");
		const labels = snap.clusters.find((c) => c.type === "P")?.displayLabels ?? {};
		expect(labels[PINNED]).toBeDefined(); // pinned subject kept despite the limit being full
	});

	it("titles a body-backed subject by its linked body when both arrive in one merge (create-time)", () => {
		mergeIntoSnapshots([
			{ accessLevel: Access.confidential, subject: "cmt-1", predicate: "id", object: "cmt-1", namedGraph: "Note", timestamp: 1 },
			{ accessLevel: Access.confidential, subject: "cmt-1", predicate: "seqPath", object: "0.-1.26", namedGraph: "Note", timestamp: 1 },
			{ accessLevel: Access.confidential, subject: "cmt-1", predicate: "hasBody", object: "body-cmt-1", namedGraph: "Note", objectType: BODY_LABEL, timestamp: 1 },
			{ accessLevel: Access.confidential, subject: "body-cmt-1", predicate: "content", object: "Lawrence vouches for this neighbour", namedGraph: BODY_LABEL, timestamp: 1 },
		]);
		const label = currentSnapshot("").clusters.find((c) => c.type === "Note")?.displayLabels["cmt-1"];
		expect(label).toContain("Lawrence vouches");
		expect(label).not.toContain("seqPath");
	});

	it("draws a streamed record where the page's level selects it, and every record at all", () => {
		const streamed = (accessLevel: AccessLevel): TQuad => ({
			accessLevel,
			subject: `note-${accessLevel}`,
			predicate: "name",
			object: accessLevel,
			namedGraph: "Note",
			timestamp: 1,
		});
		const drawn = () => currentSnapshot("").quads.map(({ subject }) => subject);
		selectAccessLevel(Access.confidential);
		mergeIntoSnapshots(ACCESS_BROADEST_FIRST.map(streamed));
		expect(drawn()).toEqual([`note-${Access.confidential}`]);
		selectAccessLevel(AccessQuery.all);
		mergeIntoSnapshots(ACCESS_BROADEST_FIRST.map(streamed));
		expect(drawn().sort()).toEqual(ACCESS_BROADEST_FIRST.map((level) => `note-${level}`).sort());
	});

	it("names the scope whose record moved to a level its read doesn't return, and none where another record is at that level", () => {
		const named = (subject: string, accessLevel: AccessLevel): TQuad => ({ accessLevel, subject, predicate: "name", object: subject, namedGraph: "Note", timestamp: 1 });
		selectAccessLevel(Access.unrestricted);
		mergeIntoSnapshots([named("shown", Access.unrestricted)]);
		expect([...mergeIntoSnapshots([named("shown", Access.unrestricted), named("another", Access.confidential)])]).toEqual([]);
		expect([...mergeIntoSnapshots([{ ...named("shown", Access.confidential), predicate: "seeAlso", objectType: "Note" }])], "an edge to a confidential record").toEqual([]);
		expect([...mergeIntoSnapshots([named("shown", Access.confidential)])]).toEqual([""]);
	});

	describe("a record a reader reveals", () => {
		/** Reveals the Note n1, stored at `stored`, with `move` between the reads' start and their end, and returns what the graph draws. */
		const revealed = async (stored: AccessLevel, move: () => void = () => undefined): Promise<Set<string>> => {
			const reads: Array<() => void> = [];
			const read = {
				vertex: { "@id": recordIri("Note", "n1"), id: "n1", name: "words", accessLevel: stored },
				edges: [],
				incomingCount: counted(0),
				stale: { invalidation: null },
				corrected: { correction: null },
				modelDerived: { verdict: VERDICT.refuted },
				taskStates: { tasks: [] },
			};
			page.teardown();
			page = setupShuTest({ dispatch: (method) => new Promise((resolve) => reads.push(() => resolve(method.endsWith(RECORD_READ) ? read : { edges: [], ...counted(0) }))) });
			const steps = [...GRAPH_READ_STEPS, { ...stepNames("GraphStepper", "getIncomingEdges"), pattern: "get incoming edges" }];
			declareRegistry({ steps: stepsShown(steps).steps, domains: {}, concerns: catalogOf({ types: ["Note"], rels: { Note: { name: "name" } } }), predicates: [] });
			const expanded = new GraphDataController(() => "").expand("Note", "n1");
			await vi.waitFor(() => expect(reads).toHaveLength(2));
			move();
			for (const end of reads) end();
			await expanded;
			return new Set(currentSnapshot("").quads.map(({ subject }) => subject));
		};

		it("is left out where the reader chose another level as it was read", async () => {
			expect(await revealed(Access.confidential, () => selectAccessLevel(Access.unrestricted))).toEqual(new Set());
		});

		it("is drawn at the level that holds it, within the level the reader chose, as a read of a named record returns it", async () => {
			selectAccessLevel(Access.confidential);
			expect(await revealed(Access.unrestricted)).toEqual(new Set(["n1"]));
		});

		it("isn't drawn from a write that moved it past the level the reader chose, which leaves its graph to read again", async () => {
			selectAccessLevel(Access.unrestricted);
			expect(await revealed(Access.unrestricted)).toEqual(new Set(["n1"]));
			const moved = { accessLevel: Access.confidential, subject: "n1", predicate: "name", object: "confidential words", namedGraph: "Note", timestamp: 2 };
			expect([...mergeIntoSnapshots([moved])]).toEqual([""]);
			expect(currentSnapshot("").quads.map(({ object }) => object)).not.toContain(moved.object);
		});
	});

	it("relabels the parent when its linked body arrives in a later merge (the body is emitted before the hasBody edge)", () => {
		mergeIntoSnapshots([
			{ accessLevel: Access.confidential, subject: "cmt-2", predicate: "id", object: "cmt-2", namedGraph: "Note", timestamp: 1 },
			{ accessLevel: Access.confidential, subject: "body-cmt-2", predicate: "content", object: "a later body", namedGraph: BODY_LABEL, timestamp: 1 },
		]);
		// The hasBody edge (emitted after the body) touches the note, so it is relabelled with the body now present.
		mergeIntoSnapshots([
			{ accessLevel: Access.confidential, subject: "cmt-2", predicate: "hasBody", object: "body-cmt-2", namedGraph: "Note", objectType: BODY_LABEL, timestamp: 2 },
		]);
		const label = currentSnapshot("").clusters.find((c) => c.type === "Note")?.displayLabels["cmt-2"];
		expect(label).toBe("a later body");
	});

	it("merges 100k streamed quads in near-linear time (without an O(n²) index rebuild)", () => {
		const N = 100_000;
		const PROPS = 5;
		const start = performance.now();
		for (let s = 0; s * PROPS < N; s++) feedSubject("X", `X-${s}`, PROPS);
		const ms = performance.now() - start;

		expect(currentSnapshot("").clusters[0]?.sampledCount).toBe(DEFAULT_PER_TYPE_LIMIT); // bounded regardless of N
		expect(ms).toBeLessThan(5_000); // O(n²) over ~20k batches would take minutes; linear is well under this
	});
});

describe("per-scope snapshots, independent data sources over one store", () => {
	beforeEach(() => {
		declareSpec({ types: [] });
	});

	it("a merge extends the snapshot of every scope that holds one", () => {
		pinSubjects([], "class-browser");
		feedSubject("Email", "e-1", 2);
		expect(["", "class-browser", "not read"].map((scope) => currentSnapshot(scope).quads.length)).toEqual([2, 2, 0]);
	});

	it("pinning and reading are scoped: subjects pinned in one scope never appear in another's snapshot", () => {
		feedSubject("Email", "e-1", 1);
		pinSubjects([subjectKey({ namedGraph: "Email", subject: "e-1" })], ""); // default scope
		expect(currentSnapshot("").quads.length).toBe(1);
		expect(currentSnapshot("class-browser").quads.length).toBe(0); // the scoped source is untouched
	});
});

describe("the graph a page caches, without a server to query", () => {
	// A page that carries its graph clusters it for itself: the sample, its totals and its `+N more` nodes are what the
	// site's own response would have held, rather than a captured copy of that response carried in the page.
	it("holds the store on the page, so a view in another bundle reads the graph the app installed", () => {
		const store = pageCache();
		installGraph(store);
		// A second bundle has its own copy of this module's bindings and reaches the store through the page, as here.
		expect(pagePinned(GRAPH_SLOT_KEY, () => ({})).installed).toBe(store);
		expect(cachedGraph()).toBe(store);
	});

	// The snapshot is what the graph view draws: the sample's quads, each type's counts and its `+N more` cluster. The bound is
	// the measurement of 2026-12-11 with 10% headroom: the snapshot of three messages and two notes, 26 quads, is 4,176 bytes at
	// this sample's limit. It states no shared document, since a quad names its field's term and the page reads the `@context` at
	// its own address; a copy of a vocabulary beside each record, as a dereferenced record carries today, would fail it.
	const SNAPSHOT_BOUND = { bytes: 4_600, repeats: 0 };

	it("states its bytes and the shared documents it repeats, within the bound of the graph it draws", async () => {
		const records: Array<{ namedGraph: string; id: string; fields: string[] }> = [
			...["m-1", "m-2", "m-3"].map((id) => ({ namedGraph: "Email", id, fields: ["subject", "folder", "receivedAt", "summary"] })),
			...["c-1", "c-2"].map((id) => ({ namedGraph: "Note", id, fields: ["content", "author"] })),
		];
		const store = pageCache();
		await store.setMany(
			records.flatMap(({ namedGraph, id, fields }) => [
				{ accessLevel: Access.confidential, subject: id, predicate: "id", object: id, namedGraph, timestamp: 1 },
				{ accessLevel: Access.confidential, subject: id, predicate: "accessLevel", object: Access.confidential, namedGraph, timestamp: 1 },
				...fields.map((predicate, at) => ({
					accessLevel: Access.confidential,
					subject: id,
					predicate,
					object: `the ${predicate} of the ${namedGraph} ${id}, which the graph's node shows`,
					namedGraph,
					timestamp: 1 + at,
				})),
			]),
		);
		installGraph(store);
		const snapshot = await new GraphDataController(() => "carried").readSnapshot(10, undefined, UNNARROWED, READING);
		const stated = statedAgainst("the page's graph snapshot", measureResponse(snapshot), SNAPSHOT_BOUND);
		expect(stated.bytes, stated.message).toBeLessThanOrEqual(SNAPSHOT_BOUND.bytes);
		expect(stated.repeats, stated.message).toBeLessThanOrEqual(SNAPSHOT_BOUND.repeats);
	});

	it("groups what it caches by type, as the site would have", async () => {
		const store = pageCache();
		await store.setMany([
			{ accessLevel: Access.confidential, subject: "c1", predicate: "content", object: "one", namedGraph: "Note", timestamp: 1 },
			{ accessLevel: Access.confidential, subject: "c2", predicate: "content", object: "two", namedGraph: "Note", timestamp: 2 },
		]);
		installGraph(store);
		const snapshot = await new GraphDataController(() => "carried").readSnapshot(10, undefined, UNNARROWED, READING);
		expect(snapshot.quads.length, "the graph it caches").toBe(2);
		expect(Array.isArray(snapshot.clusters), "clustered by the store, not by a captured response").toBe(true);
	});

	it("reports that the graph is not available when it doesn't cache one and a server doesn't respond", async () => {
		installGraph(pageCache());
		await expect(new GraphDataController(() => "empty").readSnapshot(10, undefined, UNNARROWED, READING)).rejects.toThrow();
	});

	it("reports the site's failure, and doesn't read the graph it caches, where the site responds with an error", async () => {
		const store = pageCache();
		await store.setMany([{ accessLevel: Access.confidential, subject: "c1", predicate: "content", object: "one", namedGraph: "Note", timestamp: 1 }]);
		installGraph(store);
		page.siteAnswers(() => new Response("the site failed", { status: 500 }));
		await expect(new GraphDataController(() => "faulted").readSnapshot(10, undefined, UNNARROWED, READING)).rejects.toThrow();
	});
});

describe("the records a filter's query narrows the graph to, without a server to query", () => {
	// A page that holds its graph, as a report does, narrows a type to the records its query selects there, as the site narrows its store.
	beforeEach(() => {
		declareGraphSpec({ types: ["Email"], rels: { Email: { folder: LinkRelations.CONTEXT.rel } } });
	});
	const held = async (): Promise<void> => {
		const store = storeDeclaring({ Email: { filters: ["folder"] } });
		await store.merge({ "@type": "Email", id: "a", messageId: "a", folder: "INBOX", accessLevel: Access.confidential });
		await store.merge({ "@type": "Email", id: "b", messageId: "b", folder: "Sent", accessLevel: Access.confidential });
		installGraph(cachedGraphOver(store));
	};

	it("draws the records the query selects, and counts the rest the type holds", async () => {
		await held();
		const snapshot = await new GraphDataController(() => "queried").readSnapshot(10, undefined, { queries: { Email: 'folder value "Sent"' }, pageWindow: undefined }, READING);
		expect(new Set(snapshot.quads.filter((q) => q.namedGraph === "Email").map((q) => q.subject)), "the record the query selects").toEqual(new Set(["b"]));
		expect(snapshot.clusters.find((c) => c.type === "Email")?.omittedCount, "the record it leaves out").toBe(1);
	});

	it("draws no streamed record of the type before the store is read again, since the page doesn't run its query on it, and names the scope to read", async () => {
		await held();
		const scope = "streamed";
		await new GraphDataController(() => scope).readSnapshot(10, undefined, { queries: { Email: 'folder value "Sent"' }, pageWindow: undefined }, READING);
		const folders = () => currentSnapshot(scope).quads.flatMap(({ subject, predicate, object }) => (predicate === "folder" ? [[subject, object]] : []));
		const streamed = (subject: string, folder: string, namedGraph = "Email"): TQuad => ({
			accessLevel: Access.confidential,
			subject,
			predicate: "folder",
			object: folder,
			namedGraph,
			timestamp: 2,
		});
		const behind = [...mergeIntoSnapshots([streamed("c", "INBOX")])];
		expect(folders(), "a record the query leaves out").toEqual([["b", "Sent"]]);
		expect(behind).toEqual([scope]);
		expect([...mergeIntoSnapshots([streamed("b", "Archive")])], "a record that leaves the query").toEqual([scope]);
		expect(folders()).toEqual([["b", "Sent"]]);
		expect([...mergeIntoSnapshots([streamed("n", "INBOX", "Note")])], "a type no query narrows").toEqual([]);
		pinSubjects([subjectKey({ namedGraph: "Email", subject: "c" })], scope);
		expect([...mergeIntoSnapshots([streamed("c", "Archive")])], "a record a reader revealed").toEqual([]);
		expect(folders()).toEqual([
			["b", "Sent"],
			["n", "INBOX"],
			["c", "Archive"],
		]);
	});

	it("samples the setting's count of a query that selects more records than it, and counts what the sample leaves out", async () => {
		// The page holds what the site would have sampled: a selection wider than the reader's setting isn't refused, since
		// refusing it left the reader no way to reach the rest of the class but to widen the setting past the class.
		const store = storeDeclaring({ Email: { filters: ["folder"] } });
		for (const id of ["a", "b", "c"]) await store.merge({ "@type": "Email", id, messageId: id, folder: "Sent", accessLevel: Access.confidential });
		installGraph(cachedGraphOver(store));
		const snapshot = await new GraphDataController(() => "sampled").readSnapshot(2, undefined, { queries: { Email: 'folder value "Sent"' }, pageWindow: undefined }, READING);
		expect(new Set(snapshot.quads.filter((q) => q.namedGraph === "Email").map((q) => q.subject)).size, "the page draws two of the three records the query selects").toBe(2);
		expect(snapshot.clusters.find((c) => c.type === "Email")?.omittedCount, "the record the sample leaves out is stated beside it").toBe(1);
	});

	it("draws the records of the window it is read in, narrowed by a query or not, and none where the window holds none", async () => {
		declareCatalog(buildConcernCatalog(WINDOW_DOMAINS, []));
		installGraph(cachedGraphOver(await visitsHeldBy(new QuadStore(newStoreChain(), undefined, () => readDeclarationsOf(WINDOW_DOMAINS)))));
		const pageWindow = PageWindowSchema.parse({ at: "2026-02-20T00:00:00.000Z", span: "60d" });
		const drawnIn = async (stated: Partial<TPageWindow>, queries: Record<string, string> = {}) => {
			const { quads } = await new GraphDataController(() => "windowed").readSnapshot(10, undefined, { queries, pageWindow: { ...pageWindow, ...stated } }, READING);
			return [...new Set(quads.filter((q) => q.namedGraph === VISIT).map((q) => q.subject))].sort();
		};
		expect(await drawnIn({})).toEqual(["spring", "winter"]);
		expect(await drawnIn({ span: "15d" }, { [VISIT]: 'status value "met"' })).toEqual(["winter"]);
		expect(await drawnIn({ span: "1d" })).toEqual([]);
	});

	it("refuses a query the graph it holds doesn't read, naming the query's field", async () => {
		await held();
		const read = new GraphDataController(() => "refused").readSnapshot(10, undefined, { queries: { Email: "Note" }, pageWindow: undefined }, READING);
		await expect(read).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "queries.Email" } });
	});
});

describe("the dropdown values a reader is offered, without a server to query", () => {
	// The site derives them from the fields a type declares as context; a page without a server derives them the same way
	// over the graph it caches, so the reader is offered the same fields narrowed to the values there.
	beforeEach(() => {
		declareGraphSpec({ types: ["Email"], rels: { Email: { folder: LinkRelations.CONTEXT.rel, subject: "name" } } });
	});

	it("offers the distinct values its context fields hold, and doesn't offer a field the type does not declare as one", async () => {
		const store = pageCache();
		await store.setMany([
			{ accessLevel: Access.confidential, subject: "a", predicate: "folder", object: "INBOX", namedGraph: "Email", timestamp: 1 },
			{ accessLevel: Access.confidential, subject: "b", predicate: "folder", object: "Sent", namedGraph: "Email", timestamp: 2 },
			{ accessLevel: Access.confidential, subject: "b", predicate: "subject", object: "two", namedGraph: "Email", timestamp: 3 },
		]);
		installGraph(store);
		expect(await selectValuesFor("Email")).toEqual({
			folder: [
				{ value: "INBOX", label: "INBOX" },
				{ value: "Sent", label: "Sent" },
			],
		});
	});

	it("doesn't offer a dropdown for a declared type that doesn't have a context field, and reports the failure for a type the site never declared", async () => {
		declareCatalog(catalogOf({ types: ["Email", "Note"], rels: { Email: { folder: LinkRelations.CONTEXT.rel }, Note: { body: "hasBody" } } }));
		installGraph(pageCache());
		expect(await selectValuesFor("Note")).toEqual({});
		await expect(selectValuesFor("NeverDeclared")).rejects.toThrow();
	});
});

describe("the records an edge reaches, offered as a sub-search without a server to query", () => {
	// A type's sub-searches aren't only its own fields: an edge to one record type offers the records it reaches, each valued by
	// its address (which the restriction names the record by) and labelled by the name the reached type declares. The bound is
	// the same rule for every field: an edge that reaches more than the bound offers nothing to choose from.
	const agents = async (count: number): Promise<void> => {
		const store = storeDeclaring({ Action: {}, Agent: {} });
		for (let n = 0; n < count; n++) await store.merge({ "@type": "Agent", id: `did:key:worker${n}`, name: `local/${n}`, accessLevel: Access.confidential });
		installGraph(cachedGraphOver(store));
	};
	beforeEach(() => {
		declareGraphSpec({
			types: ["Action", "Agent"],
			rels: { Action: { name: LinkRelations.NAME.rel }, Agent: { name: LinkRelations.NAME.rel } },
			edgeRanges: { Action: { agent: ["Agent"], isPartOf: ["Action"] } },
		});
	});

	const agentOptions = async (): Promise<string[]> => ((await selectValuesFor("Action")).agent ?? []).map((option) => `${option.label}=${option.value}`).sort();

	it("offers the Agents its rows are assigned to, each labelled by its name", async () => {
		await agents(2);
		expect(await agentOptions()).toEqual(["local/0=Agent:did:key:worker0", "local/1=Agent:did:key:worker1"]);
	});

	it("offers the records of every level the page holds, and opens an unrestricted one at a confidential limit, which reaches it as it does at the site", async () => {
		const store = storeDeclaring({ Action: { edges: edgeDeclarationsOf({ agent: { range: "Agent", reference: true } }) }, Agent: {} }, OPEN_TEST_LEVELS);
		for (const level of ACCESS_BROADEST_FIRST) await mergedAt(store, { "@type": "Agent", id: `did:key:${level}`, name: level }, level);
		await store.merge({ "@type": "Action", id: "task", name: "task", accessLevel: Access.unrestricted, agent: referenceTo("Agent", "did:key:public") });
		installGraph(cachedGraphOver(store));
		expect(await agentOptions()).toEqual([...ACCESS_BROADEST_FIRST].sort().map((level) => `${level}=Agent:did:key:${level}`));
		const { vertex, edges } = await readIndividual("Action", "task", Access.confidential);
		expect({ name: vertex.name, reached: edges.filter(({ type }) => type === "agent").map(({ target }) => target.id) }).toEqual({ name: "task", reached: ["did:key:public"] });
	});

	it("offers no sub-search for an edge whose records are more than the bound, and keeps the fields under it", async () => {
		await agents(SUB_SEARCH_BOUND + 1);
		expect(await selectValuesFor("Action"), "a hundred records aren't a choice a reader weighs").toEqual({});
		await agents(SUB_SEARCH_BOUND);
		expect(((await selectValuesFor("Action")).agent ?? []).length, "the bound itself is offered").toBe(SUB_SEARCH_BOUND);
	});
});

describe("the rows a graph query names, without a server to query", () => {
	// The page responds with the same function the site's own inherent query uses, over the graph it caches.
	beforeEach(() => {
		declareGraphSpec({ types: ["Email"], rels: { Email: { folder: LinkRelations.CONTEXT.rel } } });
	});

	it("lists what it caches of the type, narrowed by an expression the page built or a reader typed", async () => {
		const store = storeDeclaring({ Email: { filters: ["folder"] } });
		await store.merge({ "@type": "Email", id: "a", messageId: "a", folder: "INBOX", accessLevel: Access.confidential });
		await store.merge({ "@type": "Email", id: "b", messageId: "b", folder: "Sent", accessLevel: Access.confidential });
		installGraph(cachedGraphOver(store));
		expect((await queryGraph({ label: "Email", accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) })).total).toBe(2);
		// The row carries its @id, its type and the type's own id field. A reader opens the record from the list by that id. The held copy
		// doesn't read staleness, so the row states that its read didn't.
		const sent = {
			"@id": recordIri("Email", "b"),
			"@type": "Email",
			id: "b",
			accessLevel: Access.confidential,
			messageId: "b",
			folder: "Sent",
			[STALE_FIELD]: { unread: STALENESS_UNREAD.heldCopy },
		};
		const inSent = hasValue("folder", "Sent");
		for (const expression of [inSent, manchesterOf(inSent)])
			expect((await queryGraph({ label: "Email", accessLevel: AccessQuery.all, expression, bound: pageBound(PAGE_ROWS) })).vertices).toEqual([sent]);
	});

	it("lists the records that a part the index doesn't compare selects among the facts it holds, as the site's reasoner does", async () => {
		declareGraphSpec({
			types: ["Action", "Agent"],
			rels: { Agent: { name: LinkRelations.NAME.rel } },
			edgeRanges: { Action: { agent: ["Agent"] } },
			queryable: { Action: ["actionStatus"] },
		});
		const store = storeDeclaring({ Action: { filters: ["actionStatus"], edges: edgeDeclarationsOf({ agent: { range: "Agent", reference: true } }) }, Agent: {} });
		for (const name of ["Rye", "Wheat"]) {
			await store.merge({ "@type": "Agent", id: name, name, accessLevel: Access.confidential });
			for (const actionStatus of ["open", "done"])
				await store.merge({ "@type": "Action", id: `${name} ${actionStatus}`, actionStatus, agent: referenceTo("Agent", name), accessLevel: Access.confidential });
		}
		installGraph(cachedGraphOver(store));
		const listed = async (label: string, expression: string) => {
			const { vertices, total, ran } = await queryGraph({ label, accessLevel: AccessQuery.all, expression, bound: pageBound(PAGE_ROWS) });
			return { ids: vertices.map(({ id }) => id).sort(), total, ran };
		};
		const byRye = 'agent some (name value "Rye")';
		expect(await listed("Agent", 'name value "Rye"'), "a field the type's filters don't compare").toEqual({ ids: ["Rye"], total: 1, ran: {} });
		expect(await listed("Action", byRye), "a link to a record").toEqual({ ids: ["Rye done", "Rye open"], total: 2, ran: {} });
		const isDone = 'actionStatus value "done"';
		expect(await listed("Action", `${isDone} and ${byRye}`), "beside a part the index compares").toEqual({ ids: ["Rye done"], total: 1, ran: { index: isDone } });
		expect(await listed("Agent", 'name value "Spelt"'), "no record is a member").toEqual({ ids: [], total: 0, ran: {} });
	});

	it("reports the failure for a type the site never declared, rather than an empty list", async () => {
		installGraph(pageCache());
		await expect(queryGraph({ label: "NeverDeclared", accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) })).rejects.toThrow();
	});
});

describe("an individual the page holds a copy of", () => {
	const READ = {
		...stepNames("GraphSourceStepper", "getIndividualWithEdges"),
		pattern: "getIndividualWithEdges",
		contract: { read: true as const },
		readsRecordsAt: Access.unrestricted,
	};
	const NOT_HELD = "Email a isn't held here";
	const pageHolding = async (answer: TDispatch, read: Parameters<typeof stepsShown>[0][number] = READ) => {
		page.answers(answer);
		const store = storeDeclaring({ Email: { filters: ["folder"] } });
		await store.merge({ "@type": "Email", id: "a", folder: "INBOX", accessLevel: Access.confidential });
		installGraph(cachedGraphOver(store));
		declareRegistry(stepsShown([read], {}, catalogOf({ types: ["Email"], rels: { Email: { folder: LinkRelations.CONTEXT.rel } } })));
	};
	it("reads a record by the step's own arguments, and states a level narrower than every level its reader reads on the call", async () => {
		const params = { label: "Email", id: "a" };
		const vertex = { "@id": recordIri("Email", "a"), "@type": "Email", folder: "Sent" };
		const calls: Array<{ method: string; stated: unknown; readingAt: unknown }> = [];
		await pageHolding((method, stated, link) => {
			calls.push({ method, stated, readingAt: link.readingAt });
			return {
				vertex,
				edges: [],
				incomingCount: { total: 0, saturated: false },
				stale: { invalidation: null },
				corrected: { correction: null },
				modelDerived: { verdict: VERDICT.refuted },
				taskStates: { tasks: [] },
			};
		});
		expect((await readIndividual("Email", "a", AccessQuery.all)).vertex).toEqual(vertex);
		expect((await readIndividual("Email", "a", Access.unrestricted)).vertex).toEqual(vertex);
		expect(calls).toEqual([
			{ method: READ.method, stated: params, readingAt: undefined },
			{ method: READ.method, stated: params, readingAt: Access.unrestricted },
		]);
	});

	it("is the site's response where the site responds, a record it doesn't hold among them, since the copy may be of records it no longer holds", async () => {
		await pageHolding(() => {
			throw new Error(NOT_HELD);
		});
		await expect(readIndividual("Email", "a", Access.confidential)).rejects.toThrow(NOT_HELD);
	});

	it("is the page's copy where the site doesn't respond, which states that its read didn't read the record's staleness", async () => {
		await pageHolding(() => {
			throw new ServerUnreachable(READ.method, new TypeError("the site doesn't respond"));
		});
		const held = await readIndividual("Email", "a", Access.confidential);
		expect(held.vertex).toMatchObject({ folder: "INBOX" });
		expect(held.stale).toEqual({ unread: STALENESS_UNREAD.heldCopy });
	});
});
