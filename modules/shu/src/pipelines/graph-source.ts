/**
 * The graph a page draws: the clustered sample of the store with the schema its terms use, the same sample as the report
 * carries it, the layout a feature reads as tokens, the axioms of what a graph view shows, and a federated peer's graph
 * merged into this instance's.
 */
import type { TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, actionOKWithProducts, actionRefuted } from "@haibun/core/lib/domains/util.js";
import { AUTHORITY_STEPPER } from "@haibun/core/lib/steps/domains/stepper-names.js";
import { MAX_PAGE_ROWS, buildResourceRels, isVocabularyEdge, pageLimit, enumValuesOf, selectFieldsOf } from "@haibun/core/lib/domains/hypermedia.js";
import { hypermediaDomainMap, linkVocabularyFor, persistedDomainOf } from "@haibun/core/lib/domains/domains.js";
import { AccessQuery, LinkRelations, PRINCIPAL_LABEL, RESOURCE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { topologyEdges, type THypermediaTopology } from "@haibun/core/lib/domains/domain-topology.js";
import type { TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { pageBound, recordFieldsOf, type TClusteredQuads, type TOnlyRecords, type TQuad } from "@haibun/core/lib/quad-types.js";
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { QuadStore } from "@haibun/core/lib/quad-store.js";
import { queriedRecords } from "@haibun/core/lib/records/pipelines/sample-queries.js";
import { enumerateStandardVocab } from "@haibun/core/lib/records/pipelines/standard-vocabulary.js";
import { activeSitePrincipal, adoptSitePrincipal, assertAdoptsSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { persistPrincipalIndividual } from "@haibun/core/lib/domains/principal-individual.js";
import { mountedStore, runReadingAsTheInstance } from "@haibun/core/lib/domains/capability-context.js";
import { requestSigner } from "@haibun/core/lib/domains/session-authority.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { readTaskStates, taskTypes, type TTaskStatesPorts } from "@haibun/core/lib/records/pipelines/task-states.js";
import type { TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { withOntologySchema } from "../derivations/ontology-projection.js";
import { buildGraphModelFromQuads } from "../derivations/graph-model.js";
import { recordOf, recordsWithEdges } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { readIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { GraphEdge, GraphNode } from "../domains/graph-model.js";
import type { TOpenPeerGraphSource, TPeerCalls } from "../ports.js";
import { RPC_METHOD } from "../domains/elements.js";
import { AUTHORITY_CAPABILITIES } from "@haibun/core/lib/domains/actions.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { visibleGraphModel } from "../page/graph/derivations/scene-data.js";
import { ontologyToQuads } from "@haibun/core/lib/records/derivations/ontology.js";
import { withVocabularyAxioms } from "@haibun/core/lib/records/derivations/vocabulary-axioms.js";
import { concernCatalogOf } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { graphAxioms } from "../derivations/graph-axioms.js";
import type { TGraphView, TPresentedRecords, TRecordsAxioms, TSampleSelection, TViewAxioms } from "../domains/graph-view.js";
import { effectiveHiddenTypes } from "../page/graph/derivations/graph-filter.js";
import type { TSubSearchRange } from "@haibun/core/lib/records/derivations/concern-type.js";
import { edgeOptions, SUB_SEARCH_BOUND, type TSelectOption } from "../page/derivations/catalog.js";

type TClusters = Awaited<ReturnType<IQuadStore["getClusteredQuads"]>>["clusters"];

/** The graph a report carries: the quads with their schema, the clusters, each node and each typed reference. */
type TReportGraph = {
	quads: TQuad[];
	clusters: TClusters;
	nodeMap: Map<string, { graph: string; subject: string }>;
	edges: { source: string; predicate: string; object: string }[];
};

/** The tokens a feature matches a graph's layout by: a node is `graph|subject|label`, an edge `source|predicate|target`. */
type TGraphLayout = { nodes: string[]; edges: string[]; clusters: { type: string; total: number; sampled: number }[] };

/** What a page requests of the clustered sample: records per type, the types, the records it selects, and the read's scope. The sample is
 *  the drawn form: each record states the fields its view draws and its link, which is what the store is read for here. */
type TClusteredRequest = { perTypeLimit: number; types?: string[]; selection?: TSampleSelection; scope?: "own" | "federated" };

/** The resource relations of a world's domains, built once for each count of them, so a domain declared at runtime builds
 *  them again. Building them walks every domain. */
const relsHeld = new WeakMap<TWorld["domains"], { rels: ReturnType<typeof buildResourceRels>; size: number }>();
function resourceRels(domains: TWorld["domains"]): ReturnType<typeof buildResourceRels> {
	const size = Object.keys(domains).length;
	const held = relsHeld.get(domains);
	if (held?.size === size) return held.rels;
	const rels = buildResourceRels(domains);
	relsHeld.set(domains, { rels, size });
	return rels;
}

/** The first line of an axiom text whose sample leaves out records, naming the count omitted per type. */
export const sampleOmitsNote = (omitted: readonly string[]): string => `# Sample omits records (${omitted.join("; ")}). Universal claims aren't proved by these frames.`;

/** Whether a field's value is a literal an individual's fact states: text, a number or a boolean. */
const isLiteral = (value: unknown): value is string | number | boolean => typeof value === "string" || typeof value === "number" || typeof value === "boolean";

/** The steps a peer instance serves federation through: its clustered read, and its naming of a connecting site. */
export const PEER_CALLS: TPeerCalls = {
	clustered: RPC_METHOD.CLUSTERED_QUADS,
	nameSite: { method: stepMethodName(AUTHORITY_STEPPER, "nameConnectingSite"), action: AUTHORITY_CAPABILITIES.name },
};

/** Returns each edge of `topology` that reaches exactly one declared record type, by the type it reaches and the fields that
 *  identify and name such a record. The site reads its own declarations the way the page reads its catalog
 *  (core's `ConcernCatalogModel.subSearchRanges`), so either supply offers the same edges: an edge of more than one range,
 *  or one that reaches the generic resource, offers no sub-search. */
function edgeRangesOf(vocabulary: TLinkVocabulary, topology: THypermediaTopology): Record<string, TSubSearchRange> {
	const reaching = vocabulary.typeOf(topology.persistedAs);
	if (reaching === undefined) return {};
	return Object.fromEntries(
		Object.keys(topologyEdges(topology)).flatMap((edge) => {
			const range = reaching.rangeOf(edge);
			const reached = range === undefined || range === RESOURCE_LABEL ? undefined : vocabulary.typeOf(range);
			return range === undefined || reached === undefined ? [] : [[edge, { range, idField: reached.id, nameField: reached.fieldOf(LinkRelations.NAME.rel) }] as const];
		}),
	);
}

/** The graph of one world's store, as a page, a report and a federated peer read it. */
export class GraphSource {
	constructor(private readonly world: TWorld) {}

	/**
	 * The clustered sample a graph view draws, bounded by the records requested of each type. The store's sample merges into
	 * one model that admits at most that many of each type, and the response carries the schema its terms use and the site
	 * that served it.
	 */
	async clustered(request: TClusteredRequest): Promise<TClusteredQuads> {
		const perTypeLimit = pageLimit("getClusteredQuads", request.perTypeLimit);
		const { accessLevel = AccessQuery.all, queries, window } = request.selection === undefined ? {} : request.selection;
		// A query reads every level: the records it names are sampled at the level the selection states, as every other record is.
		const only = queries === undefined ? undefined : await this.sampledOnly(queries, window);
		const result = await this.world.shared.getStore().getClusteredQuads({ perTypeLimit, types: request.types, accessLevel, records: "drawn", scope: request.scope, only, window });
		const rels = resourceRels(this.world.domains);
		const model = new QuadGraphModel(
			perTypeLimit,
			(type) => rels.fields(type),
			(type) => rels.titledBy(type),
			(type) => rels.ownedEdges(type),
		);
		model.seed({ quads: result.quads as TQuad[], clusters: [...result.clusters] });
		const quads = model.snapshot.quads.map(({ subject, predicate, object, objectType, namedGraph, timestamp, properties, accessLevel }) => ({
			accessLevel,
			subject,
			predicate,
			object,
			objectType,
			namedGraph,
			timestamp,
			properties,
		}));
		return { ...(await this.withSchema({ quads, clusters: model.snapshot.clusters })), site: activeSitePrincipal(this.world) };
	}

	/** Returns the task states of each sampled record of a type that states actionStatus, read in one bounded read, as a clustered read
	 *  serves them beside its sample and a report carries them for the graph it holds. */
	taskStates(ports: TTaskStatesPorts, sampled: TClusters): Promise<TTaskStatesRead> {
		const tasks = taskTypes(this.world.domains);
		return readTaskStates(
			ports,
			sampled.flatMap(({ type, sampledSubjects }) => (tasks.has(type) ? sampledSubjects.map((id) => ({ persistedAs: type, id })) : [])),
		);
	}

	/** The layout of the report's graph as tokens. A node without a display label is labelled by its subject. */
	async layout(): Promise<TGraphLayout> {
		const { nodeMap, edges, clusters } = await this.report();
		const labels = new Map(clusters.map((c) => [c.type, c.displayLabels]));
		const labelOf = (graph: string, subject: string): string => {
			const label = labels.get(graph)?.[subject];
			return label === undefined ? subject : label;
		};
		return {
			nodes: [...nodeMap.values()].map((n) => `${n.graph}|${n.subject}|${labelOf(n.graph, n.subject)}`),
			edges: edges.map((e) => `${e.source}|${e.predicate}|${e.object}`),
			clusters: clusters.map((c) => ({ type: c.type, total: c.totalCount, sampled: c.sampledCount })),
		};
	}

	/**
	 * The axioms of what a graph view shows, in DL notation: a frame for each record it shows, each type and each link relation
	 * of its edges. The view hides the types and predicates the reader hid and the types a view hides by default, as the page does.
	 */
	async axiomsOf(view: TGraphView): Promise<TViewAxioms> {
		const { quads, clusters } = await this.clustered({ perTypeLimit: view.perTypeLimit, selection: { accessLevel: view.accessLevel, window: view.window } });
		const { timeCursor } = view;
		const rels = resourceRels(this.world.domains);
		const types = new Set([...clusters.map((cluster) => cluster.type), ...quads.map((quad) => quad.namedGraph)]);
		const hiddenGraphs = effectiveHiddenTypes(types, view.overrides, new Set([...types].filter((type) => rels.instrumentation(type))));
		const shown = timeCursor === undefined ? quads : quads.filter((quad) => quad.timestamp <= timeCursor);
		const model = visibleGraphModel({
			quads: shown,
			clusters,
			hiddenGraphs,
			hiddenPredicates: view.hiddenPredicates,
			prune: view.prune,
			roleRels: [],
			groupRels: [],
			references: [],
		});
		const axioms = graphAxioms(model, this.ontologyStatements(), this.edgeRelOf());
		const omitted = clusters.filter(({ omittedCount }) => omittedCount > 0).map(({ type, omittedCount }) => `${type}: ${omittedCount}`);
		return { ...axioms, text: omitted.length === 0 ? axioms.text : `${sampleOmitsNote(omitted)}\n${axioms.text}`, graphView: view };
	}

	/**
	 * The axioms of the records a view presents (L1): each record read with its edges through one windowed read (`recordsWithEdges`),
	 * and the records its edges reach, as individuals with the facts their types declare, beside their classes and the link relations
	 * of their edges. A record the caller doesn't read isn't stated.
	 */
	async axiomsOfRecords(presented: TPresentedRecords): Promise<TRecordsAxioms> {
		const read = await recordsWithEdges(this.world.shared.getStore(), presented.records, AccessQuery.all);
		const concerns = new Map(Object.values(concernCatalogOf(this.world).persisted).map((concern) => [concern.label, concern]));
		const nodes = new Map<string, GraphNode>();
		const nodeOf = (vertex: Readonly<Record<string, unknown>>): GraphNode => {
			const type = String(vertex["@type"]);
			const id = readIdOf(vertex);
			const concern = concerns.get(type);
			const declared = (field: string): boolean => concern === undefined || (field in concern.properties && field !== concern.idField);
			const properties = Object.fromEntries(Object.entries(vertex).filter(([field, value]) => declared(field) && isLiteral(value) && !/^[@_]/.test(field)));
			const held = nodes.get(id);
			if (held !== undefined) return held;
			const node = { id, type, properties };
			nodes.set(id, node);
			return node;
		};
		const edges = [...read.values()].flatMap(({ vertex, edges: outgoing }) => {
			const from = nodeOf(vertex);
			return outgoing.map(({ type, target }): GraphEdge => ({ from: from.id, to: nodeOf(target).id, predicate: type, graph: from.type }));
		});
		return { ...graphAxioms({ nodes: [...nodes.values()], edges }, this.ontologyStatements(), this.edgeRelOf()), presented };
	}

	/** Checks that this instance's merged sample holds `subject` at a level its caller reads, served by `site`. This instance serves a subject without a site.
	 *  Where the sample left out records of the type, a subject it doesn't hold is unknown. */
	async servedBy(type: string, subject: string, site: string): Promise<TActionResult> {
		const { clusters } = await this.world.shared.getStore().getClusteredQuads({ perTypeLimit: MAX_PAGE_ROWS, accessLevel: AccessQuery.all, records: "drawn" });
		const cluster = clusters.find((c) => c.type === type);
		if (cluster?.sampledSubjects.includes(subject)) {
			const serving = cluster.sites?.[subject];
			if (serving === site) return actionOKWithProducts({ subject, site });
			return actionRefuted(`${subject} is served by ${serving === undefined ? "this site, which doesn't stamp its own subjects" : serving}, not ${site}`);
		}
		if (cluster !== undefined && (cluster.omittedCount > 0 || cluster.saturated === true))
			return actionNotOK(`the clustered graph samples ${cluster.sampledCount} of the ${type} records, and ${subject} isn't among them`);
		return actionRefuted(`the clustered graph holds no ${type} ${subject}`);
	}

	/** The options each sub-search field of `label` offers, every one a value and the label it is chosen by: an enum's or a facet's text
	 *  labelled by itself, and for an edge the records of the one type it reaches, valued by their address and labelled by their display
	 *  name. A field whose values are more than `SUB_SEARCH_BOUND` offers no sub-search at all, so no reader is handed the store's whole
	 *  collection. Undefined where actuality doesn't declare the type's topology. */
	async selectValues(label: string): Promise<Record<string, TSelectOption[]> | undefined> {
		const domain = hypermediaDomainMap(this.world.domains).get(label);
		if (domain?.topology === undefined) return undefined;
		const enums = enumValuesOf(domain.schema);
		const store = this.world.shared.getStore();
		const reached = edgeRangesOf(linkVocabularyFor(this.world.domains), domain.topology);
		const offered = await Promise.all(
			[...new Set([...selectFieldsOf(domain.topology, enums), ...Object.keys(reached)])].map(async (field) => {
				const range = reached[field];
				if (range === undefined) {
					const values = enums[field] ?? (await store.distinctPropertyValues(label, field)).values;
					return values.length > SUB_SEARCH_BOUND ? undefined : ([field, values.map((value) => ({ value, label: value }))] as const);
				}
				const page = await store.readRecords({ label: range.range, accessLevel: AccessQuery.all, bound: pageBound(SUB_SEARCH_BOUND + 1) });
				const options = edgeOptions(
					range,
					page.vertices.map((vertex) => recordFieldsOf(vertex)),
				);
				return options === undefined || options.length === 0 ? undefined : ([field, options] as const);
			}),
		);
		return Object.fromEntries(offered.flatMap((entry) => (entry === undefined ? [] : [entry])));
	}

	/**
	 * Merges a peer's clustered reads into this instance's, each of the peer's subjects stamped with its site principal. Site
	 * principals are unique in a federation: where this instance still carries the default principal and it collides with
	 * the peer's, the peer assigns this instance one. An operator-set principal that collides is refused.
	 */
	async federate(open: TOpenPeerGraphSource, url: string): Promise<string> {
		const source = open(url, requestSigner(this.world.runtime, mountedStore), PEER_CALLS);
		const peer = await source.connect();
		if (peer === activeSitePrincipal(this.world)) {
			assertAdoptsSitePrincipal(this.world);
			const assigned = await source.requestName();
			const held = await runReadingAsTheInstance(() => recordOf(this.world.shared.getStore(), PRINCIPAL_LABEL, assigned, AccessQuery.all));
			adoptSitePrincipal(this.world, assigned, held !== undefined);
			await persistPrincipalIndividual(this.world, { id: assigned, controller: assigned, generatedAtTime: recordTime(this.world) });
		}
		const store = this.world.shared.getStore();
		if (!(store instanceof QuadStore)) throw new Error("federate: the world's store doesn't federate");
		store.federate(source);
		return peer;
	}

	/**
	 * The graph a report carries: the whole of this site's own graph, instrumentation included, as the live clustered read
	 * returns it, with the nodes and references the page builds from it. The read's scope is this site's own graph, so a
	 * report written at shutdown doesn't depend on a federated peer being reachable.
	 */
	async report(): Promise<TReportGraph> {
		// The report holds records to open without a site, so it reads each one whole; a graph view's read states the fields it draws.
		const raw = await this.world.shared.getStore().getClusteredQuads({ perTypeLimit: MAX_PAGE_ROWS, accessLevel: AccessQuery.all, records: "whole", scope: "own" });
		const { quads, clusters } = await this.withSchema({ quads: raw.quads as TQuad[], clusters: raw.clusters });
		const model = buildGraphModelFromQuads(quads);
		const nodeMap = new Map(model.nodes.map((n) => [n.id, { graph: n.type, subject: n.id }]));
		const edges = model.edges.map((e) => ({ source: e.from, predicate: e.predicate, object: e.to }));
		return { quads, clusters, nodeMap, edges };
	}

	/** The records each type's query selects in what this instance holds, within the sample's window of time where it has one. A view that federates peers draws types only a peer declares, and a peer
	 *  is sent queries of types only its reader declares, so a query of a type this instance doesn't declare selects none of its records. */
	private async sampledOnly(queries: Readonly<Record<string, string>>, window: TTimeWindow | undefined): Promise<TOnlyRecords> {
		const declared = ([type]: readonly [string, string]): boolean => persistedDomainOf(this.world.domains, type) !== undefined;
		const none = Object.fromEntries(Object.entries(queries).map(([type, expression]) => [type, { expression, ids: [] }]));
		return { ...none, ...(await queriedRecords(this.world, this.world.shared.getStore(), Object.fromEntries(Object.entries(queries).filter(declared)), window)) };
	}

	/** The schema a response carries beside its quads: the Class, Property and rdf:type statements its terms use. */
	private async withSchema(sample: { quads: TQuad[]; clusters: TClusters }): Promise<{ quads: TQuad[]; clusters: TClusters }> {
		const standardVocab = await enumerateStandardVocab(this.world.domains, (message) => this.world.eventLogger.warn(message));
		return withOntologySchema(sample, sample.quads, this.world.domains, withVocabularyAxioms, standardVocab);
	}

	/** The statements of the ontology that axioms read: the declared types' and the shared vocabularies'. */
	private ontologyStatements() {
		return withVocabularyAxioms(ontologyToQuads(this.world.domains)).quads;
	}

	/** Returns the link relation of an edge of a type: the relation the type declares for the edge, an edge that states a relation the
	 *  type declares, or an edge of the shared vocabulary. Throws where the type doesn't declare the edge. */
	private edgeRelOf(): (type: string, edge: string) => string {
		const concerns = new Map(Object.values(concernCatalogOf(this.world).persisted).map((concern) => [concern.label, concern]));
		return (type, edge) => {
			const declared = concerns.get(type)?.edges;
			const rel = declared?.[edge]?.rel ?? (declared && Object.values(declared).find((one) => one.rel === edge)?.rel) ?? (isVocabularyEdge(edge) ? edge : undefined);
			if (rel === undefined) throw new Error(`${type} doesn't declare the edge ${edge} that the graph shows. Declare the edge in the type's topology.`);
			return rel;
		};
	}
}
