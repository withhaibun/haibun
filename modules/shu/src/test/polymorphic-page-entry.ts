/**
 * The entry of the page a polymorphic integration test serves (CA3D11). It starts the page as the app's entry does, with a
 * hydration, the reader's authority, an event stream and a conduit whose read of actuality's steps returns a fixed step
 * list, reads those steps, and then loads the view's bundle, so the view draws on a page that holds actuality's catalog.
 * Each call the page makes of its site is kept, in order, for a test that reads which calls the page made.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { Access, annotationListOf, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { declaringSteps, setupShuTest, stepNames, stepsShown } from "./setup.js";
import { namedStepAction } from "@haibun/core/lib/domains/actions.js";
import { PAGE_REPORT_ACTIONS } from "../page/domains/page-calls.js";
import { RECORD_REL } from "@haibun/core/lib/domains/call-links.js";
import { GRAPH_READ_STEPS, catalogOf, domainsOf, type TCatalogSpec } from "./catalog-fixture.js";
import { RPC_METHOD } from "../domains/elements.js";
import { getAvailableSteps } from "../page/controllers/registry-controller.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { DISPATCHED_KEY, EMBEDDED_SCOPE, LOCKED_TASK, POLYMORPHIC_ROUTE, SERVED_FILE } from "./polymorphic-routes.js";
import { persistingUnder, provideGraphScope } from "../page/graph/controllers/graph-scope.js";
import { mountColumnHost } from "./polymorphic-column-host.js";
import { setPageBundleUrl } from "../page/domains/view-script.js";
import { installShuTokens } from "../page/components/styles.js";

installShuTokens();
setPageBundleUrl(import.meta.url);

/** The step that writes a record of `LOCKED_TASK`, which the page may not call. */
const EDITS_TASK = { ...stepNames("ErrandStepper", "editErrand"), pattern: "edit errand {id}" };
/** The step that returns the bytes of a File, which a scene reads for a record's picture and its audio. */
const FILE_STEP = {
	...stepNames("FileStepper", "contentOf"),
	pattern: "the bytes of {file}",
	contract: { read: true as const },
	readsRecordsAt: Access.unrestricted,
	paramDomains: { file: "record-id" },
};
const SOUND_RATE = 24000;
/** The bytes of each File the site returns, as a data: URL. */
const FILE_DATA: Record<string, string> = {
	[SERVED_FILE.picture]: document.createElement("canvas").toDataURL(MEDIA_TYPE.png),
	[SERVED_FILE.sound]: `data:${MEDIA_TYPE.pcm};rate=${SOUND_RATE};channels=1;base64,${btoa("\0".repeat((SOUND_RATE / 5) * 2))}`,
};
/** Animation frames over which the graph's reading isn't busy, after which nothing but the arrival of a File draws the graph again. */
const RESTED_FRAMES = 30;
/** Resolves once the graph has rested, so a File's bytes arrive after the graph is drawn, as they do from an instance across a network. */
const graphRested = () =>
	new Promise<void>((done) => {
		let left = RESTED_FRAMES;
		const wait = (): void => {
			left = document.querySelector("#polymorphic-a11y")?.getAttribute("aria-busy") === "false" ? left - 1 : RESTED_FRAMES;
			if (left > 0) requestAnimationFrame(wait);
			else done();
		};
		wait();
	});
/** The types the test's quads name (`quadsNamed`, `LOCATION_QUADS`), each titled by its name, and a type whose records offer their edit. */
const SPEC: TCatalogSpec = {
	types: ["Email", LOCKED_TASK, "Place", "GeoArea", "Venue", "File"],
	rels: {
		Email: { name: "name" },
		Place: {
			name: LinkRelations.NAME.rel,
			latitude: LinkRelations.LATITUDE.rel,
			longitude: LinkRelations.LONGITUDE.rel,
			image: LinkRelations.IMAGE.rel,
			audio: LinkRelations.AUDIO.rel,
		},
		GeoArea: { name: LinkRelations.NAME.rel, wkt: LinkRelations.AS_WKT.rel },
		Venue: { name: LinkRelations.NAME.rel, containedInPlace: LinkRelations.CONTAINED_IN_PLACE.rel },
	},
	edgeRanges: { Venue: { containedInPlace: ["Place"] }, Place: { image: ["File"], audio: ["File"] } },
	links: {
		[LOCKED_TASK]: { [RECORD_REL.edit]: { method: EDITS_TASK.method, param: "id", summary: "Edit the errand" } },
		File: { [LinkRelations.CONTENT.rel]: { method: FILE_STEP.method, param: "file", summary: "Open the file" } },
	},
};
/** A page whose markup holds a column host shows a record's column beside its graph, so a test reads the steps the record's
 *  column offers; the calls that column makes of the site are served below, and its steps are declared with the graph's. */
const columnHost = document.getElementById("column");
/** A read of any record, which its column's actions drawer offers as a step of the record the graph opens. */
const ANNOTATIONS_STEP = {
	method: "ResourcesStepper-annotations",
	stepperName: "ResourcesStepper",
	stepName: "annotations",
	pattern: "get annotations for {label} {id}",
	paramDomains: { label: "persisted-type", id: "record-id" },
	contract: { read: true as const },
	readsRecordsAt: Access.confidential,
};
/** What the page returns for each call a record's column makes, by method: the record the graph opens, by its type and id. */
const COLUMN_ANSWERS: Record<string, (params: Record<string, unknown>) => unknown> = {
	"GraphSourceStepper-getIndividualWithEdges": ({ label, id }) => ({
		vertex: { "@id": recordIri(String(label), String(id)), "@type": label, id, name: id },
		edges: [],
		incomingCount: counted(0),
		stale: { invalidation: null },
		corrected: { correction: null },
		modelDerived: { verdict: VERDICT.refuted },
		taskStates: { tasks: [] },
	}),
	[LIMITED_TO_METHOD]: () => ({ edges: [], ...counted(0) }),
	"ResourcesStepper-annotations": () => annotationListOf([]),
};
const heldSteps = [...GRAPH_READ_STEPS, EDITS_TASK, FILE_STEP, ...(columnHost === null ? [] : [ANNOTATIONS_STEP])];
const shown = stepsShown(heldSteps, domainsOf(SPEC), catalogOf(SPEC));
const declared = declaringSteps(() => shown);
const dispatched: string[] = [];
Object.assign(globalThis, { [DISPATCHED_KEY]: dispatched });
const WITHHELD: ReadonlySet<string> = new Set([namedStepAction(EDITS_TASK.stepperName, EDITS_TASK.stepName), ...PAGE_REPORT_ACTIONS]);
const box = document.getElementById("box") as HTMLElement;
/** The sample of the records the page's site holds, read over HTTP as an instance serves one, where the test gives the site records. */
const sampled = async (params: Record<string, unknown>): Promise<unknown> => (await fetch(`${POLYMORPHIC_ROUTE.sample}?${encodeURIComponent(JSON.stringify(params))}`)).json();
setupShuTest({
	// The page holds every action but the edit's, and those of a report to actuality, which this page's conduit doesn't serve.
	may: (action) => !WITHHELD.has(action),
	dispatch: (method, params, link) => {
		dispatched.push(method);
		if (method === RPC_METHOD.CLUSTERED_QUADS && box.hasAttribute("data-holds")) return sampled(params);
		if (method === FILE_STEP.method) return graphRested().then(() => ({ name: params.file, file: FILE_DATA[String(params.file)] }));
		const answer = COLUMN_ANSWERS[method];
		return answer === undefined ? declared(method, params, link) : answer(params);
	},
});
await getAvailableSteps();
const bundle = document.createElement("script");
bundle.type = "module";
bundle.src = POLYMORPHIC_ROUTE.bundle;
const loaded = new Promise<void>((resolve, reject) => {
	bundle.addEventListener("load", () => resolve());
	bundle.addEventListener("error", () => reject(new Error("the view's bundle didn't load")));
});
document.head.append(bundle);
await loaded;
// The view attaches after the bundle has run, as the app attaches a view it has loaded, so the element is upgraded
// as it is attached.
const view = document.createElement("shu-polymorphic-graph-view");
if (box.hasAttribute("data-external")) {
	view.setAttribute("data-external", "");
	provideGraphScope(box, persistingUnder(EMBEDDED_SCOPE));
}
view.style.cssText = "display:block;width:100%;height:100%";
box.append(view);

// The record's column a graph test reads stands beside the graph, opened by each pane the graph requests.
if (columnHost !== null) mountColumnHost(columnHost);
