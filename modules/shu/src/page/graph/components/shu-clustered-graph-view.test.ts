// @vitest-environment jsdom
/** A graph view's own scene and filter: the ones its light DOM renders, never those of a graph view nested in it. A graph view's reads of its
 *  snapshot and of the store's recent activity, each refusal of which the view draws while it shows what an earlier read returned. */
import type { TemplateResult } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ACCESS_SCOPE } from "@haibun/core/lib/records/domains/access-ring.js";
import { clusteredGraphInitialState, clusteredGraphStateShape, graphHostOf, ShuClusteredGraphView } from "./shu-clustered-graph-view.js";
import { SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { SHU_CONCERNS, SHU_TARGETS, type TShuConcern } from "../../../domains/concern-targets.js";
import { mounted, setupShuTest, stepsShown, storeFields, type TShuTestHandle, refusalsIn } from "../../../test/setup.js";
import { catalogOf, declareRegistry } from "../../../test/catalog-fixture.js";
import { READ_EARLIER } from "../../components/load-renders.js";
import type { GraphSceneModel } from "../domains/scene-model.js";
import { storedFields } from "../../controllers/setting-controller.js";
import { CLUSTERED_READ, DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { RECENCY_ALL } from "../derivations/graph-filter.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { INCOMING_READ } from "../../pipelines/read-records.js";
import { INCOMING_UNSERVED_SAID } from "./shu-clustered-graph-view.js";
import "./shu-polymorphic-graph-view.js";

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
	override summarizeForContext(): null {
		return null;
	}
	override render(): TemplateResult {
		return this.readRefusalsTpl();
	}
}
customElements.define("reads-view", ReadsView);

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
	const stepOf = (stepName: string) => ({ method: `GraphStepper-${stepName}`, stepperName: "GraphStepper", stepName, pattern: stepName, contract: { read: true as const } });
	const email = (id: string) => ({ subject: id, predicate: "folder", object: "INBOX", namedGraph: "Email", timestamp: 1, accessLevel: Access.private });
	const cluster = { type: "Email", totalCount: 2, sampledCount: 2, omittedCount: 0, sampledSubjects: ["a", "b"], displayLabels: {} };
	/** The whole read of the Email a, which no edge reaches. */
	const REVEALED = {
		vertex: { "@id": recordIri("Email", "a"), id: "a", folder: "INBOX", accessLevel: Access.private },
		edges: [],
		incomingCount: counted(0),
		stale: { invalidation: null },
		corrected: { correction: null },
		taskStates: { tasks: [] },
	};
	/** Declares a site that offers the steps `names` names. */
	const declares = (...names: string[]): void => declareRegistry(stepsShown(names.map(stepOf), {}, catalogOf({ types: ["Email"], rels: { Email: { folder: "isPartOf" } } })));
	let handle: TShuTestHandle;
	let refused: string | undefined;
	let asked: Array<{ method: string; types: unknown; perTypeLimit: unknown }>;
	let view: ReadsView;

	beforeEach(async () => {
		refused = undefined;
		asked = [];
		handle = setupShuTest({
			dispatch: (method, params) => {
				asked.push({ method, types: params.types, perTypeLimit: params.perTypeLimit });
				if (method === stepOf(RECORD_READ).method) return REVEALED;
				if (method === LIMITED_TO_METHOD) return { edges: [], ...counted(0) };
				if (refused === method) throw new Error(`${method} is refused`);
				return { quads: [email("a"), email("b")], clusters: [cluster], taskStates: { tasks: [] } };
			},
		});
		declares(CLUSTERED_READ, QUERY, RECORD_READ);
		view = document.body.appendChild(document.createElement("reads-view") as ReadsView);
		await vi.waitFor(() => expect(view.subjects).toEqual(["a", "b"]));
	});
	afterEach(() => {
		handle.teardown();
	});

	/** Reports a filter whose recency is `preset`, as the graph's filter does. */
	const filterBy = (preset: string): boolean =>
		view.dispatchEvent(
			new CustomEvent(SHU_EVENT.GRAPH_FILTER_CHANGE, {
				detail: { overrides: {}, hiddenPredicates: [], perTypeLimit: 50, queries: {}, recency: { preset, scope: ACCESS_SCOPE.both } },
			}),
		);

	it("reads the graph where the filter's stored fields don't match its schema, and removes them", async () => {
		storeFields(SHU_TAG.GRAPH_FILTER, "", { perTypeLimit: 7, recencyScope: "neither" });
		const opened = await mounted(document.createElement("reads-view") as ReadsView);
		await vi.waitFor(() => expect(opened.subjects).toEqual(["a", "b"]));
		expect(asked.at(-1)?.perTypeLimit).toBe(DEFAULT_PER_TYPE_LIMIT);
		expect(storedFields(SHU_TAG.GRAPH_FILTER, "")).toBeUndefined();
	});

	it("names no type as the view opens, and the types it shows after that", async () => {
		filterBy(RECENCY_ALL);
		await vi.waitFor(() => expect(asked.map(({ types }) => types)).toEqual([undefined, ["Email"]]));
	});

	it("draws a refused read of the snapshot above the one it holds, and draws the next that returns", async () => {
		refused = stepOf(CLUSTERED_READ).method;
		filterBy(RECENCY_ALL);
		await vi.waitFor(() => expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(`${refused} is refused`) }]));
		expect(view.textContent).toContain(READ_EARLIER);
		expect(view.subjects).toEqual(["a", "b"]);
		refused = undefined;
		filterBy(RECENCY_ALL);
		await vi.waitFor(() => expect(refusalsIn(view)).toEqual([]));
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

	it("draws a refused read of the store's recent activity, and nothing of it once the filter narrows by none", async () => {
		refused = stepOf(QUERY).method;
		filterBy("last:5");
		await vi.waitFor(() => expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(`${refused} is refused`) }]));
		expect(view.subjects, "a filter that wasn't read narrows nothing").toEqual(["a", "b"]);
		filterBy(RECENCY_ALL);
		await vi.waitFor(() => expect(refusalsIn(view)).toEqual([]));
	});
});
