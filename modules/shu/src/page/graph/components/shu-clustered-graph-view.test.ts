// @vitest-environment jsdom
/** A graph view's own scene and filter: the ones its light DOM renders, never those of a graph view nested in it. A graph view's reads of its
 *  snapshot, a refusal of which the view draws while it shows what an earlier read returned, and the page's window of time each read selects by. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { html, type TemplateResult } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { clusteredGraphInitialState, clusteredGraphStateShape, graphHostOf, ShuClusteredGraphView } from "./shu-clustered-graph-view.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { SHU_CONCERNS, SHU_TARGETS, type TShuConcern } from "../../../domains/concern-targets.js";
import { arriveAt, mounted, setupShuTest, stepsShown, storeFields, type TShuTestHandle, refusalsIn } from "../../../test/setup.js";
import { catalogOf, declareRegistry } from "../../../test/catalog-fixture.js";
import { READ_EARLIER } from "../../components/load-renders.js";
import { DEFAULT_MODEL, type GraphSceneModel } from "../domains/scene-model.js";
import type { ShuGraphScene } from "./scene.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { storedFields } from "../../controllers/setting-controller.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { selectWindow } from "../../controllers/page-window-controller.js";
import { timeCursor } from "../../root.js";
import { CLUSTERED_READ, DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { INCOMING_READ } from "../../pipelines/read-records.js";
import { INCOMING_UNSERVED_SAID } from "./shu-clustered-graph-view.js";
import "./shu-polymorphic-graph-view.js";

/** The end of the window a test states. */
const WINDOW_END = "2026-12-15T14:00:00.000Z";
const ReadsStateSchema = z.object(clusteredGraphStateShape);
/** A graph view that draws its reads' refusals alone, without a scene. */
class ReadsView extends ShuClusteredGraphView<typeof ReadsStateSchema> {
	constructor() {
		super(ReadsStateSchema, clusteredGraphInitialState);
	}
	protected override get rootConcern(): TShuConcern {
		return SHU_CONCERNS["class-browser-root"];
	}
	protected override buildSceneModel(): GraphSceneModel {
		throw new Error("this view has no scene, so it builds no model of one");
	}
	get subjects(): string[] {
		return this.visibleQuads.map(({ subject }) => subject);
	}
	reveal(id: string): Promise<void> {
		return this.fetchIfMissing(id, "Email");
	}
	/** The record a case has the view mark, as an address that states one does. */
	markedId: string | null = null;
	protected override get marked(): { label: string; id: string } | null {
		return this.markedId === null ? null : { label: "Email", id: this.markedId };
	}
	marks(id: string): void {
		this.markedId = id;
		this.showMarked();
	}
	override summarizeForContext(): null {
		return null;
	}
	override render(): TemplateResult {
		return html`${this.waitTpl()}${this.readStatesTpl()}`;
	}
}
customElements.define("reads-view", ReadsView);
/** A graph view whose scene keeps how it was given each model. */
class DrawnView extends ReadsView {
	readonly given: Array<"arrange" | "hold" | "unshown" | null> = [];
	readonly #scene = {
		setModel: (_: GraphSceneModel, change: "hold" | "unshown" | null) => void this.given.push(change),
		readUnderWay: () => undefined,
		arrangeModel: () => void this.given.push("arrange"),
		setSelectedSubject: () => undefined,
	};
	protected override get scene(): ShuGraphScene {
		return this.#scene as unknown as ShuGraphScene;
	}
	protected override buildSceneModel(): GraphSceneModel {
		return DEFAULT_MODEL;
	}
}
customElements.define("drawn-view", DrawnView);

describe("graphHostOf", () => {
	it("names the graph view nearest above an element, so a host doesn't take the scene of a presenter nested in it", () => {
		const outer = document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		const own = outer.appendChild(document.createElement("div")).appendChild(document.createElement(SHU_TAG.GRAPH_SCENE));
		const nested = outer.appendChild(document.createElement("div")).appendChild(document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW));
		const nestedScene = nested.appendChild(document.createElement(SHU_TAG.GRAPH_SCENE));
		expect([graphHostOf(own), graphHostOf(nestedScene), graphHostOf(outer)]).toEqual([outer, nested, null]);
	});
});

describe("a graph view's reads", () => {
	const QUERY = "graphQuery";
	const stepOf = (stepName: string) => ({
		method: `GraphStepper-${stepName}`,
		stepperName: "GraphStepper",
		stepName,
		pattern: stepName,
		contract: { read: true as const },
		readsRecordsAt: Access.unrestricted,
	});
	const email = (id: string) => ({ subject: id, predicate: "folder", object: "INBOX", namedGraph: "Email", timestamp: 1, accessLevel: Access.confidential });
	const cluster = { type: "Email", totalCount: 2, sampledCount: 2, omittedCount: 0, sampledSubjects: ["a", "b"], displayLabels: {} };
	/** The whole read of the Email a, which no edge reaches. */
	const REVEALED = {
		vertex: { "@id": recordIri("Email", "a"), id: "a", folder: "INBOX", accessLevel: Access.confidential },
		edges: [],
		incomingCount: counted(0),
		stale: { invalidation: null },
		corrected: { correction: null },
		modelDerived: { verdict: VERDICT.refuted },
		taskStates: { tasks: [] },
	};
	/** What the site states of a record it doesn't return to its reader, whether it holds the record or not. */
	const UNHELD = "the store holds no Email of that id";
	/** Declares a site that offers the steps `names` names. */
	const declares = (...names: string[]): void => declareRegistry(stepsShown(names.map(stepOf), {}, catalogOf({ types: ["Email"], rels: { Email: { folder: "isPartOf" } } })));
	let handle: TShuTestHandle;
	let refused: string | undefined;
	let asked: Array<{ method: string; types: unknown; perTypeLimit: unknown; window: unknown }>;
	let view: ReadsView;
	/** What the site waits for before it returns a sample, where a case holds it. */
	let sampled: Promise<void> | undefined;

	beforeEach(async () => {
		arriveAt("");
		timeCursor.set(null);
		refused = undefined;
		sampled = undefined;
		asked = [];
		handle = setupShuTest({
			dispatch: (method, params) => {
				asked.push({ method, types: params.types, perTypeLimit: params.perTypeLimit, window: (params.selection as { window?: unknown } | undefined)?.window });
				if (method === stepOf(RECORD_READ).method && params.id !== "a") throw new Error(UNHELD);
				if (method === stepOf(RECORD_READ).method) return REVEALED;
				if (method === LIMITED_TO_METHOD) return { edges: [], ...counted(0) };
				if (refused === method) throw new Error(`${method} is refused`);
				const sample = { quads: [email("a"), email("b")], clusters: [cluster], taskStates: { tasks: [] } };
				return sampled === undefined ? sample : sampled.then(() => sample);
			},
		});
		declares(CLUSTERED_READ, QUERY, RECORD_READ);
		view = document.body.appendChild(document.createElement("reads-view") as ReadsView);
		await vi.waitFor(() => expect(view.subjects).toEqual(["a", "b"]));
	});
	afterEach(() => {
		handle.teardown();
	});

	/** Reports a filter that narrows nothing, as the graph's filter does when it is reset. */
	const filterChanges = (): boolean =>
		view.dispatchEvent(new CustomEvent(SHU_EVENT.GRAPH_FILTER_CHANGE, { detail: { overrides: {}, hiddenPredicates: [], perTypeLimit: 50, queries: {} } }));

	it("reads the graph where the filter's stored fields don't match its schema, and removes them", async () => {
		storeFields(SHU_TAG.GRAPH_FILTER, "", { perTypeLimit: 7, queries: "neither" });
		const opened = await mounted(document.createElement("reads-view") as ReadsView);
		await vi.waitFor(() => expect(opened.subjects).toEqual(["a", "b"]));
		expect(asked.at(-1)?.perTypeLimit).toBe(DEFAULT_PER_TYPE_LIMIT);
		expect(storedFields(SHU_TAG.GRAPH_FILTER, "")).toBeUndefined();
	});

	it("gives its scene a live batch as unshown where the view hides each of its types, and leaves what the filter reported to the read it asked for", async () => {
		const drawn = await mounted(document.createElement("drawn-view") as DrawnView);
		await vi.waitFor(() => expect(drawn.subjects).toEqual(["a", "b"]));
		const held = Promise.withResolvers<void>();
		sampled = held.promise;
		drawn.dispatchEvent(
			new CustomEvent(SHU_EVENT.GRAPH_FILTER_CHANGE, { detail: { overrides: { Memo: false, Spam: false }, hiddenPredicates: [], perTypeLimit: 50, queries: {} } }),
		);
		const givenAfter = async (...types: string[]) => {
			const before = drawn.given.length;
			const quads = types.map((namedGraph) => ({ ...email(`late-${namedGraph}`), namedGraph }));
			handle.emit(quadObservation(`q-${types.join("-")}`, 1, quads));
			await vi.waitFor(() => expect(drawn.given.length).toBeGreaterThan(before));
			return drawn.given.slice(before);
		};
		expect(await givenAfter("Memo")).toEqual(["unshown"]);
		expect(await givenAfter("Memo", "Email")).toEqual([null]);
		held.resolve();
		await vi.waitFor(() => expect(drawn.given.at(-1)).toBe("arrange"));
	});

	it("states that it reads its records from when it opens until its first read returns", async () => {
		const held = Promise.withResolvers<void>();
		sampled = held.promise;
		const opened = await mounted(document.createElement("reads-view") as ReadsView);
		expect(opened.hasAttribute(SHU_ATTR.LOADING)).toBe(true);
		held.resolve();
		await vi.waitFor(() => expect(opened.hasAttribute(SHU_ATTR.LOADING)).toBe(false));
	});

	it("names no type as the view opens, and the types it shows after that", async () => {
		filterChanges();
		await vi.waitFor(() => expect(asked.map(({ types }) => types)).toEqual([undefined, ["Email"]]));
	});

	it("draws a refused read of the snapshot above the one it holds, and draws the next that returns", async () => {
		refused = stepOf(CLUSTERED_READ).method;
		filterChanges();
		await vi.waitFor(() => expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(`${refused} is refused`) }]));
		expect(view.textContent).toContain(READ_EARLIER);
		expect(view.subjects).toEqual(["a", "b"]);
		refused = undefined;
		filterChanges();
		await vi.waitFor(() => expect(refusalsIn(view)).toEqual([]));
	});

	it("states the site's refusal of the record it marks, in the same words for a record its reader doesn't read and for one the site doesn't hold, and draws neither", async () => {
		const unread = () => view.querySelector(targetSelector(SHU_TARGETS["graph-marked-unread"]));
		const stated: unknown[] = [];
		for (const id of ["a confidential record", "an absent record"]) {
			view.marks(id);
			// The view puts the refusal of the record it marked before away as it marks another.
			await view.updateComplete;
			await vi.waitFor(() => expect(unread()).not.toBeNull());
			expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(UNHELD) }]);
			stated.push(refusalsIn(view));
			expect(view.subjects).toEqual(["a", "b"]);
			expect(view.textContent).not.toContain(id);
		}
		expect(stated[0]).toEqual(stated[1]);
		view.marks("a");
		await vi.waitFor(() => expect(unread()).toBeNull());
	});

	it("states no refusal of a marked record that a record it draws refers to, since the graph draws that reference with its statement", async () => {
		view.marks("INBOX");
		await vi.waitFor(() => expect(asked.filter(({ method }) => method === stepOf(RECORD_READ).method)).toHaveLength(1));
		await view.updateComplete;
		expect(view.querySelector(targetSelector(SHU_TARGETS["graph-marked-unread"]))).toBeNull();
	});

	it("calls no step the site doesn't offer to read the edges that reach a record it reveals, and states that it doesn't draw them", async () => {
		const unserved = () => view.querySelector(targetSelector(SHU_TARGETS["graph-unserved"]));
		await view.reveal("a");
		await view.updateComplete;
		expect(unserved()?.textContent).toBe(INCOMING_UNSERVED_SAID);
		const called = asked.map(({ method }) => method);
		expect([called.includes(stepOf(RECORD_READ).method), called.includes(LIMITED_TO_METHOD)]).toEqual([true, false]);
	});

	it("states nothing it can't draw where the site offers the step that reads the edges that reach a record", async () => {
		declares(CLUSTERED_READ, QUERY, RECORD_READ, INCOMING_READ);
		await view.reveal("a");
		await view.updateComplete;
		expect(asked.map(({ method }) => method)).toContain(LIMITED_TO_METHOD);
		expect(view.querySelector(targetSelector(SHU_TARGETS["graph-unserved"]))).toBeNull();
	});

	it("reads the page's window of time again as the route states another, naming no type, and draws the sample whole wherever the time cursor stands", async () => {
		filterChanges();
		await vi.waitFor(() => expect(asked.at(-1)?.types).toEqual(["Email"]));
		selectWindow({ at: WINDOW_END, span: "4h" });
		await vi.waitFor(() =>
			expect(asked.at(-1)).toMatchObject({ types: undefined, window: { by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: "2026-12-15T10:00:00.000Z", to: WINDOW_END } }),
		);
		timeCursor.set(0);
		expect(view.subjects, "the read selected the records of the window, so the cursor leaves none of them out").toEqual(["a", "b"]);
	});

	it("takes no window where the view is opened at a moment of actuality", async () => {
		selectWindow({ span: "1h" });
		const pinned = document.createElement("reads-view") as ReadsView;
		pinned.setAttribute(SHU_ATTR.SNAPSHOT_TIME, String(Date.now()));
		await vi.waitFor(() => expect(asked.at(-1)?.window).toBeDefined());
		view.remove();
		const before = asked.length;
		await mounted(pinned);
		await vi.waitFor(() => expect(asked.slice(before).map(({ window }) => window)).toEqual([undefined]));
	});
});
