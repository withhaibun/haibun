/**
 * The monitor's report: the addresses its page and its report open at, in the form every hash of the page takes, and the
 * standalone report of actuality.
 */
import type { AStepper } from "@haibun/core/lib/astepper.js";
import type { TTaskStatesPorts } from "@haibun/core/lib/records/pipelines/task-states.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { contextDocumentAddress, HAIBUN_NS, LinkRelations, SCENE_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { getJsonLdContext, type TJsonLdContextDocument } from "@haibun/core/lib/domains/hypermedia.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { SEQ_PATH_FIELD, actualityFeatureOf } from "@haibun/core/lib/seq-path.js";
import { stepDefinitions } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { runRegistry } from "@haibun/core/lib/step-registry.js";
import { stepperContext } from "@haibun/core/lib/step-dispatch.js";
import { callStepByName, NO_INPUT } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { viewShown } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { runUnrecorded, shownTo } from "@haibun/core/lib/domains/capability-context.js";
import { SHU_TAG } from "../domains/elements.js";
import type { THydration } from "../domains/hydration.js";
import { COLUMN_PARAM, hashOf, hashParams, hashWithColumns, SCENE_PARAM, splitPaneEntry } from "../page/derivations/address.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { carriedActuality } from "../page/client-cache/pipelines/carried-actuality.js";
import { buildReportHtml } from "../derivations/page-html.js";
import { graphSource, sampleTaskStates } from "./graph-source.js";
import { CLUSTERED_READ, type TCarriedSnapshot } from "../page/graph/domains/snapshot.js";
import { carriedLabelFont } from "../derivations/carried-label-font.js";
import { MATH_CODE_POINTS } from "../derivations/label-font-fallback.js";
import { BUNDLE_NAMES, bundleFileName } from "../domains/bundle-files.js";
import { POLYMORPHIC_VIEW_JS } from "../domains/serving.js";
import type { TBundleFile, TGzipText } from "../ports.js";

/** The hash parameter that names the type a graph query reads. */
const LABEL_PARAM = "label";

/** What the monitor's page shows a reader who arrives without an address: the monitor, beside the actuality features this device
 *  holds, where the reader opens an earlier feature. */
export const MONITOR_OPENS_AT = hashWithColumns([SHU_TAG.MONITOR_COLUMN, SHU_TAG.CLIENT_CACHE_COLUMN]);

/** Returns the hash the report opens at: the query of the type a graph query read and the newest saved scene, or
 *  undefined where actuality states neither. */
const reportOpensAt = (queriedLabel: string | undefined, sceneId: string | undefined): string | undefined => {
	const params = new URLSearchParams();
	if (queriedLabel !== undefined) params.set(LABEL_PARAM, queriedLabel);
	if (sceneId !== undefined) params.set(SCENE_PARAM, sceneId);
	return params.size === 0 ? undefined : hashOf(params);
};

/** Returns the address a navigation step opened, with the newest saved Scene in place of the scene it named, where one was saved. */
function openedAt(address: string | undefined, savedScene: string | undefined): string | undefined {
	if (address === undefined || savedScene === undefined) return address;
	const params = hashParams(address);
	params.set(SCENE_PARAM, savedScene);
	return hashOf(params);
}

/** The refusal of a saved Scene that doesn't state when it was saved, which names the Scene by its id. */
export const sceneWithoutTimeRefusal = (id: string): string => `the ${SCENE_LABEL} ${id} doesn't state its ${LinkRelations.GENERATED_AT_TIME.rel}`;

/** Returns the id of the newest saved Scene record in `quads`, or undefined where none is present. Throws where a Scene doesn't state
 *  when it was saved, since its place among the Scenes would otherwise be a guess. */
export function latestSceneId(quads: readonly TQuad[]): string | undefined {
	const bySubject = new Map<string, { at: string | undefined; timestamp: number }>();
	for (const quad of quads) {
		if (quad.namedGraph !== SCENE_LABEL) continue;
		const held = bySubject.get(quad.subject);
		const timestamp = held === undefined || quad.timestamp > held.timestamp ? quad.timestamp : held.timestamp;
		const at = quad.predicate === LinkRelations.GENERATED_AT_TIME.rel && typeof quad.object === "string" ? quad.object : held?.at;
		bySubject.set(quad.subject, { at, timestamp });
	}
	let chosen: { id: string; at: string; timestamp: number } | undefined;
	for (const [id, { at, timestamp }] of bySubject) {
		if (at === undefined) throw new Error(sceneWithoutTimeRefusal(id));
		if (chosen === undefined || at > chosen.at || (at === chosen.at && (timestamp > chosen.timestamp || (timestamp === chosen.timestamp && id > chosen.id))))
			chosen = { id, at, timestamp };
	}
	return chosen?.id;
}

/**
 * The page address a navigation step opened, as a hash, read off a URL argument that names a column or a scene: its hash
 * (`#?col=...&scene=...`), or its query's scene (`?scene=...`).
 */
export function openedAddressOf(event: THaibunEvent): string | undefined {
	const values = (event as { stepValuesMap?: Record<string, { term?: unknown; value?: unknown }> }).stepValuesMap;
	if (values === undefined) return undefined;
	for (const held of Object.values(values)) {
		const raw = held.value ?? held.term;
		if (typeof raw !== "string" || !URL.canParse(raw)) continue;
		const url = new URL(raw);
		const params = hashParams(url.hash);
		if (params.has(COLUMN_PARAM) || params.has(SCENE_PARAM)) return hashOf(params);
		const scene = url.searchParams.get(SCENE_PARAM);
		if (scene) return hashOf(new URLSearchParams({ [SCENE_PARAM]: scene }));
	}
	return undefined;
}

/** A step's action as the report runs it: without arguments, returning the products it read. */
type TReadStep = () => Promise<unknown> | unknown;

/** What a report is built from: actuality's world, the monitor's view steps by name, the type a graph query read last,
 *  the page address a navigation step opened last, the hash the actuality's page held last, the built bundles (report bundle and label font), and whether the payload is compressed. */
type TReportScope = {
	world: TWorld;
	viewSteps: [string, TReadStep][];
	queriedLabel: string | undefined;
	/** The page address a navigation step opened last, as a hash. */
	openedAddress?: string;
	/** The hash the actuality's page held last, where a page reported one. */
	pageHash?: string;
	/** The task-state reads through which the report carries the states of its graph's tasks. */
	taskStates: TTaskStatesPorts;
	bundles: TBundleFile;
	gzip: TGzipText;
	compressed: boolean;
};

/** The steps whose products the report reads at its end, under the name through which the Unification view reads them. */
const REFRESHED_AT_THE_END = ["showUnification"];

/** Runs `read` and returns its products, or undefined where it fails or doesn't return products. A failure is a warning:
 *  the report carries what the other views showed. */
async function productsIn(world: TWorld, name: string, read: TReadStep): Promise<Record<string, unknown> | undefined> {
	try {
		const result = (await read()) as { products?: Record<string, unknown> } | undefined;
		return result?.products;
	} catch (err) {
		world.eventLogger.warn(`[shu report] ${name} failed: ${errorDetail(err)}`);
		return undefined;
	}
}

/**
 * What the views showed that actuality doesn't record: the view each of the monitor's toggles opened, and the unification
 * as it stands at the end. An earlier read cached the unification of an empty graph, and the offline panel reads this one.
 */
async function viewProductsOf(scope: TReportScope): Promise<Record<string, unknown>> {
	const { world } = scope;
	const viewProducts: Record<string, unknown> = {};
	const toggles = await Promise.all(scope.viewSteps.map(async ([name, read]) => [name, await productsIn(world, name, read)] as const));
	for (const [name, products] of toggles) if (viewShown(products) !== undefined) viewProducts[`MonitorStepper-${name}`] = products;
	// Each read is called by name, as every caller's read is, in a call that leaves no record, so a view the report reads isn't a
	// view actuality showed.
	const steppers = world.runtime.steppers as AStepper[];
	const ctx = stepperContext(world, steppers);
	for (const stepper of steppers) {
		for (const name of REFRESHED_AT_THE_END.filter((one) => stepper.steps[one] !== undefined)) {
			const key = stepMethodName(stepper, name);
			const products = await productsIn(world, key, async () => (await runUnrecorded(() => callStepByName(ctx, key, NO_INPUT))).result);
			if (products !== undefined) viewProducts[key] = products;
		}
	}
	return viewProducts;
}

/** The component of the view a domain names, or the name itself where the domain doesn't declare a component. */
function componentOfView(domains: TWorld["domains"], view: string): string {
	const component = (domains[view]?.ui as { component?: string } | undefined)?.component;
	return component === undefined ? view : component;
}

/** The file of the bundle that a report showing `components` inlines: the page's, with the graph's views where it shows one of them. */
const reportBundleFile = (domains: TWorld["domains"], components: ReadonlySet<string>): string => {
	const showsGraph = Object.values(domains).some(({ ui }) => ui?.component !== undefined && ui.js === POLYMORPHIC_VIEW_JS && components.has(ui.component));
	return bundleFileName(showsGraph ? BUNDLE_NAMES.reportWithGraph : BUNDLE_NAMES.report);
};

/** Every `@context` address the data `carried` states: a record refers to its context by address, so the addresses its records
 *  and views name are the documents a page opened from the file has to hold beside them, each under its address. */
function contextAddressesOf(carried: unknown, out: Set<string> = new Set()): Set<string> {
	if (typeof carried !== "object" || carried === null) return out;
	for (const [key, child] of Object.entries(carried)) {
		if (key !== "@context") contextAddressesOf(child, out);
		else for (const address of Array.isArray(child) ? child : [child]) if (typeof address === "string") out.add(address);
	}
	return out;
}

/** Returns the shared documents a report holds, keyed by address: the actuality's own context document beside every context
 *  address the data `carried` names, each held once however many records state it. Under an address rides the context document
 *  this site builds at that namespace, the one it serves there; where an address names no document this site builds (a standard
 *  vocabulary's own), the address rides as a reference and no copy does, since that vocabulary's terms ride once inside the
 *  context documents that bind its prefix. */
export function heldDocuments(world: Pick<TWorld, "domains" | "runtime">, carried: unknown): Record<string, TJsonLdContextDocument> {
	return Object.fromEntries(
		[...new Set([contextDocumentAddress(HAIBUN_NS), ...contextAddressesOf(carried)])].flatMap((address) => {
			const namespace = address.slice(0, address.lastIndexOf("/") + 1);
			return contextDocumentAddress(namespace) === address ? [[address, getJsonLdContext(world.domains, namespace, world.runtime.records)] as const] : [];
		}),
	);
}

/**
 * The standalone report of actuality: its records and the graph in the client cache, the site's declarations as the
 * registry, what the views showed, the bundle that defines the views actuality showed, and the label font, with every secret
 * obscured. The report opens where the actuality's page ended, or else at the type a graph query read last. The font rides in the
 * hydration rather than in the report bundle, so a report opened from a file draws its labels offline while the bundle keeps its budget.
 */
export async function reportHtml(scope: TReportScope): Promise<string> {
	const { world } = scope;
	if (!world.runtime.steppers) throw new Error("a report reads actuality's steppers, and actuality doesn't hold them");
	const viewProducts = await viewProductsOf(scope);
	// Actuality's declarations ride in the cache as the registry, read as every caller reads them: every step, with whether
	// the report's writer may call it, which for actuality's own report is every step.
	const registry = stepDefinitions(world, runRegistry(world), shownTo());
	const graph = await graphSource(world);
	// The report carries the task states of every record of its graph under the clustered read's method, so a view that places tasks
	// reads them offline as it reads them from the site.
	const clusteredRead = (world.runtime.steppers as AStepper[]).find((stepper) => stepper.steps[CLUSTERED_READ] !== undefined);
	if (clusteredRead !== undefined)
		viewProducts[stepMethodName(clusteredRead, CLUSTERED_READ)] = { taskStates: await sampleTaskStates(scope.taskStates, world, graph.clusters) } satisfies TCarriedSnapshot;
	// Which views were open, the page reads from the records it carries. The report inlines the code those views need.
	const shown = await world.shared.getStore().distinctPropertyValues(SEQ_PATH_LABEL, SEQ_PATH_FIELD.showed);
	const savedScene = latestSceneId(graph.quads);
	const graphShown = shown.values.some((view) => componentOfView(world.domains, view) === SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
	const viewHash = scope.pageHash ?? openedAt(scope.openedAddress, savedScene) ?? reportOpensAt(scope.queriedLabel, graphShown ? savedScene : undefined);
	// The report's bundle defines each view actuality showed, and each view its address opens, so each opens from the file.
	const opened =
		viewHash === undefined
			? []
			: hashParams(viewHash)
					.getAll(COLUMN_PARAM)
					.map((entry) => splitPaneEntry(entry).id);
	const components = new Set([...shown.values, ...opened].map((view) => componentOfView(world.domains, view)));
	const carried = {
		viewProducts,
		viewHash,
		actualityId: world.runtime.actualityId,
		cache: carriedActuality(actualityFeatureOf(world.tag), registry, graph.quads),
		labelFont: carriedLabelFont(scope.bundles.labelFont(), scope.bundles.labelFontRanges(), { font: scope.bundles.mathFont(), points: MATH_CODE_POINTS }),
	} satisfies THydration;
	const hydration = JSON.stringify(carried);
	// Each record this file carries refers to its context document by its address, and a page opened from the file has no site to
	// read that address from, so the file holds each shared document once, keyed by address: the actuality's own context document,
	// which every view scopes a field's term through, beside every context address the data this file carries names
	// (`page/adapters/held-documents.ts` reads the hold from here).
	const documents = heldDocuments(world, carried);
	const inlined = reportBundleFile(world.domains, components);
	const obscured = world.shared.obscured(JSON.stringify({ bundle: scope.bundles.whole(inlined), hydration, documents }));
	return buildReportHtml(scope.compressed ? { gzipped: Buffer.from(await scope.gzip(obscured)).toString("base64") } : { plain: obscured }, inlined);
}
