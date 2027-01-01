/**
 * GraphSourceStepper declares the steps that serve a page's reads of the graph. A page reads the site's graph the same
 * way whatever serves the read: a query, a count over a span, one individual with its edges, the clustered sample a
 * graph view draws, the axioms of what a graph view shows, and the reads a federated peer serves.
 *
 * Each step reads the store this instance holds. The reads a consumer may serve for itself declare `fallback`, so a
 * consumer with an engine of its own serves those instead, and the page sends the same request.
 *
 * The monitor records one run. This stepper serves reads of the graph, from which every view draws.
 */
import { GRAPH_SOURCE_STEPPER } from "./domains/stepper-names.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import * as z from "zod";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import { listOf, type TListQuery } from "@haibun/core/lib/domains/lists.js";
import { CountedFields, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { Access, DOMAIN_PERSISTED_TYPE, LinkRelations, PRINCIPAL_LABEL, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { recordChange } from "@haibun/core/lib/steps/domains/contract.js";
import { actionNotOK, actionOKWithProducts, errorDetail } from "@haibun/core/lib/domains/util.js";
import { MODIFIER, MODIFIER_USE, withModifiers } from "@haibun/core/lib/domains/modifiers.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { requestHaibunNs } from "@haibun/core/lib/request-context.js";
import { dereference, jsonLdText, unreadResult, type TRecordCalls } from "./pipelines/dereference.js";
import { DOMAIN_GRAPH_QUERY, GraphQueryResultSchema, type TRecordQuery, QUERY_BOUND, DOMAIN_DENSITY_QUERY, DensityResultSchema } from "@haibun/core/lib/quad-types.js";
import { queriedList } from "@haibun/core/lib/steps/domains/query-bound.js";
import { RecordQueries } from "@haibun/core/lib/records/pipelines/record-query.js";
import { TaskStatesReadSchema } from "@haibun/core/lib/records/domains/task-state.js";
import { refusedResult } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { RefusalError } from "@haibun/core/lib/domains/refusal-terms.js";
import { DOMAIN_RECORD_ID, DOMAIN_LINK, DOMAIN_NUMBER, DOMAIN_PRINCIPAL_REF } from "@haibun/core/lib/domains/domains.js";
import { GraphSource } from "./pipelines/graph-source.js";
import { DOMAIN_LOGIC_VIEW } from "@haibun/core/lib/records/domains/axioms.js";
import { DOMAIN_INDIVIDUAL_WITH_EDGES, individualDomainDefinition } from "./domains/individual.js";
import { SampleSelectionSchema, ShownAxiomsSchema, ViewShownSchema, type TSampleSelection } from "./domains/graph-view.js";
import { LOGIC_VIEW, SHU_TAG } from "./domains/elements.js";
import { POLYMORPHIC_VIEW_JS } from "./domains/serving.js";
import { openPeerGraphSource, taskStatesPorts } from "./root.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { storeAccessDomainDefinition } from "@haibun/core/lib/records/domains/access-ring.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The options a sub-search offers for each field of a type that names one, each a value and the label it is chosen by: a property's
 *  text labelled by itself, or an edge's records by their address and display label. */
const ShuSelectOptionSchema = z.object({ value: z.string(), label: z.string() });
const ShuSelectValuesSchema = z.object({ values: z.record(z.string(), z.array(ShuSelectOptionSchema)) });

/** The clustered sample a graph view draws: the quads, and per type what was sampled and what was left out. */
const ClusteredQuadsSchema = z.object({
	quads: z.array(z.unknown()),
	clusters: z.array(
		z.object({
			type: z.string(),
			totalCount: z.number(),
			sampledCount: z.number(),
			omittedCount: z.number(),
			saturated: z.boolean().optional(),
			sampledSubjects: z.array(z.string()),
			omittedUnder: z.record(z.string(), z.number()).optional(),
			omittedEdges: z.record(z.string(), z.number()).optional(),
			displayLabels: z.record(z.string(), z.string()).optional(),
			// Site principal per sampled subject SERVED BY A FEDERATED PEER; a subject without an entry was served by `site` below.
			sites: z.record(z.string(), z.string()).optional(),
		}),
	),
	// The responding instance's site principal: the serving site of every subject for which a cluster doesn't name one.
	site: z.string().optional(),
	/** The task states of each sampled record of a type that states actionStatus, read in one bounded read, or that read's refusal. */
	taskStates: TaskStatesReadSchema,
});

/** What the graph a page reads returns: core's one shape for each, so a site serving its own store and a page
 *  reading what it holds return the same shape. */
const DOMAIN_SELECT_VALUES = "select-values";
const DOMAIN_CLUSTERED_QUADS = "clustered-quads";
const DOMAIN_SUBJECT_SERVED = "subject-served";
const DOMAIN_SITE_FEDERATED = "site-federated";
const DOMAIN_DENSITY = "density";
const DOMAIN_GRAPH_ROWS = "graph-rows";
const DOMAIN_VIEW_SHOWN = "view-shown";
/** The parameters of a clustered read beside how many records of each type it reads: the types it reads, the records it selects, and
 *  whether a federated read requests the peer's own data rather than its view of the world (see TClusteredQuadsOpts). */
const DOMAIN_TYPE_NAMES = "type-names";
const DOMAIN_SAMPLE_SELECTION = "sample-selection";
const DOMAIN_READ_SCOPE = "read-scope";
const TypeNamesSchema = z.array(z.string());
const ReadScopeSchema = z.enum(["own", "federated"]);
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_VIEW_SHOWN]: z.output<typeof ViewShownSchema>;
		[DOMAIN_TYPE_NAMES]: z.output<typeof TypeNamesSchema>;
		[DOMAIN_SAMPLE_SELECTION]: TSampleSelection;
		[DOMAIN_READ_SCOPE]: z.output<typeof ReadScopeSchema>;
	}
	interface DomainInputTypes {
		[DOMAIN_VIEW_SHOWN]: z.input<typeof ViewShownSchema>;
	}
}
/** A subject the merged graph holds, and the site that serves it. */
const SubjectServedSchema = z.object({ subject: z.string(), site: z.string() });
/** The site from which a peer's reads were federated. */
const SiteFederatedSchema = z.object({ site: z.string() });
/** How many records fall in each division of a span, with the count of the divisions. */
const DensityListSchema = DensityResultSchema.extend(CountedFields);
const GRAPH_SOURCE_DOMAINS: TDomainDefinition[] = [
	individualDomainDefinition,
	declareDomain({ selectors: [DOMAIN_SELECT_VALUES], schema: ShuSelectValuesSchema, description: "The options a field of a type offers, which a sub-search selects from" }),
	declareDomain({ selectors: [DOMAIN_CLUSTERED_QUADS], schema: ClusteredQuadsSchema, description: "The clustered sample a graph view draws" }),
	declareDomain({ selectors: [DOMAIN_SUBJECT_SERVED], schema: SubjectServedSchema, description: "A record in the graph merged from several sites, and the site it comes from" }),
	declareDomain({ selectors: [DOMAIN_SITE_FEDERATED], schema: SiteFederatedSchema, description: "The site a peer's reads were federated from" }),
	declareDomain({
		selectors: [DOMAIN_DENSITY],
		schema: DensityListSchema,
		list: listOf(DensityListSchema, "buckets"),
		description: "How many records fall in each division of a span",
	}),
	declareDomain({ selectors: [DOMAIN_TYPE_NAMES], schema: fromJsonText(TypeNamesSchema), description: "The names of the types a read reads" }),
	declareDomain({
		selectors: [DOMAIN_SAMPLE_SELECTION],
		schema: fromJsonText(SampleSelectionSchema),
		description: "The records a sample selects: those stored at one access level, those of a window of time, and those the class expression of a type selects",
	}),
	declareDomain({
		selectors: [DOMAIN_READ_SCOPE],
		schema: ReadScopeSchema,
		description: "Whether a clustered read reads the instance's view with its federated peers, or only what the instance serves to a peer",
	}),
	declareDomain({
		selectors: [DOMAIN_GRAPH_ROWS],
		schema: GraphQueryResultSchema,
		// Every row is a record, which states when it was written.
		list: listOf(GraphQueryResultSchema, "vertices", { time: LinkRelations.GENERATED_AT_TIME.rel }),
		description: "The rows a graph query matched, and how many there are",
	}),
	declareDomain({
		selectors: [DOMAIN_VIEW_SHOWN],
		schema: fromJsonText(ViewShownSchema),
		description:
			"What a view shows: what a graph view reads (the records of each type and their window of time, the types and predicates it shows or hides, its prune and its time cursor), or the records any view presents by type and id with the access level they are read at",
	}),
	storeAccessDomainDefinition,
	declareDomain({
		selectors: [DOMAIN_LOGIC_VIEW],
		schema: ShownAxiomsSchema,
		list: listOf(ShownAxiomsSchema, "frames"),
		// The axioms open in a pane of their own, which reads the view they state again in another format. The graph view's
		// bundle defines the pane, as a graph view opens it.
		ui: {
			component: SHU_TAG.GRAPH_SOURCE,
			js: POLYMORPHIC_VIEW_JS,
			summary: LOGIC_VIEW.name,
			inspects: "The axioms behind what a view shows, in Manchester syntax and DL notation",
		},
		description:
			"The axioms of what a view shows: a frame for each class, property and individual, in Manchester syntax and DL notation, with the statement and the record behind each, beside the graph view or the records they state",
	}),
];

/** The refusal of a select of the filter options of `label`, which no filter topology is registered for. */
export const filterTopologyMissingRefusal = (label: string): string => `a filter topology isn't registered for ${label}`;

/** The issue of a format this read doesn't state a record in. */
export const unstatedFormatIssue = (format: string, formats: readonly string[]): string =>
	`${format} isn't a format this instance states the record in. Name ${formats.join(" or ")}`;

/** The steps this stepper reads a record and the records of a type with. An instance that changes records declares its own read, which offers those calls. */
const RECORD_CALLS: TRecordCalls = { record: stepMethodName(GRAPH_SOURCE_STEPPER, RECORD_READ), query: stepMethodName(GRAPH_SOURCE_STEPPER, "graphQuery") };

export default class GraphSourceStepper extends AStepper implements IHasCycles {
	description = "The graph a page reads: a query, a count over a span, the clustered sample a graph view draws, and the reads a federated peer serves.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: GRAPH_SOURCE_DOMAINS,
			phrases: {
				getIndividualWithEdges: "read the record",
				getSelectValues: "get select values for",
				getClusteredQuads: "get clustered quads of each type",
				showAxioms: "show axioms of",
				clusteredGraphHoldsFromSite: "clustered graph holds from site",
				federateGraphReads: "federate graph reads",
				density: "run shape",
				graphQuery: "graph query",
			},
		}),
	};

	/** The graph of the world these steps read. */
	private graph(): GraphSource {
		return new GraphSource(this.getWorld());
	}

	steps = declareSteps({
		getIndividualWithEdges: {
			readsRecordsAt: Access.unrestricted,
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: withModifiers(`get {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}`, { as: MODIFIER_USE.optional }),
			description: `Returns the record of the given type and id with the graph's context and the calls its reader may follow, the edges either way, how many edges point at it and leave it, the invalidation that states it stale or null where it reads as current, and the frame of a Class or Property record, from the store this instance holds. With \`as\` and the media type ${MEDIA_TYPE.jsonld}, it also returns the record as the text of a JSON-LD document. Fails where the record isn't held, stating each record that names it and the collection that lists the records the instance holds.`,
			recordIds: { id: "label" },
			fallback: true,
			formats: [{ mediaType: MEDIA_TYPE.jsonld }],
			contract: { products: DOMAIN_INDIVIDUAL_WITH_EDGES },
			// A page reads an individual with its edges the same way whatever serves the read. This step reads the store
			// this instance holds, which is what a site without a graph engine of its own has; a deployment that gates a
			// read by what a reader may see declares its own step, and the page reads through that one instead.
			action: async ({ label, id, format }) => {
				const world = this.getWorld();
				const { representations } = world.runtime;
				const own = representations?.of(label);
				const formats = [MEDIA_TYPE.jsonld, ...(own === undefined ? [] : [own.mediaType])];
				if (format !== undefined && !formats.includes(format)) return refusedResult(fieldRefusal(MODIFIER.as.slot, unstatedFormatIssue(format, formats)));
				const read = await dereference(taskStatesPorts(world), { label, id }, { ...RECORD_CALLS, representations }, requestHaibunNs());
				if ("refused" in read) return unreadResult(read);
				return actionOKWithProducts(format === undefined ? read : { ...read, statements: format === own?.mediaType ? await own.text(id) : jsonLdText(world.domains, read) });
			},
		},
		getSelectValues: {
			readsRecordsAt: Access.unrestricted,
			gwta: `get select values for {label: ${DOMAIN_PERSISTED_TYPE}}`,
			description:
				"Returns, for each field of the type, the options a sub-search selects from: an enum's values, the values a field holds, and the records of the one type an edge reaches, each valued by its address and labelled by its display name; a field whose values are more than the sub-search's bound is left out. Fails where a filter topology isn't registered for the type.",
			contract: { products: DOMAIN_SELECT_VALUES },
			action: async ({ label }) => {
				const values = await this.graph().selectValues(label);
				return values === undefined ? actionNotOK(filterTopologyMissingRefusal(label)) : actionOKWithProducts({ values });
			},
		},
		getClusteredQuads: {
			readsRecordsAt: Access.unrestricted,
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `get clustered quads of {perTypeLimit: ${DOMAIN_NUMBER}} of each type( after {offset: ${DOMAIN_NUMBER}})?( of {types: ${DOMAIN_TYPE_NAMES}})?( selecting {selection: ${DOMAIN_SAMPLE_SELECTION}})?( over {scope: ${DOMAIN_READ_SCOPE}})?`,
			description:
				"Returns the clustered sample a graph view draws, of at most the count of records of each type, within the limit its call reads at, which `reading at` narrows, and of the records its selection states, at the access level each is stored at, in its window of time and by the class expression of its type: the quads, and per type what was sampled and what was left out, with the site that serves each sampled subject, and the task states of each sampled record of a type that states actionStatus. Each sampled record states the fields its view draws and its link, and no other field: a field the view doesn't draw reaches the reader through that link, which is how a report reads whole records of the graph it carries. Reads only the types named where the line names them, the part of the sample after the first `offset` records of each type where the line states it, and only what the instance serves to a peer where the scope is own. Fails, stating why the read failed, where the read throws.",
			contract: { products: DOMAIN_CLUSTERED_QUADS },
			// The sampled graph is the RPC response; keeping it on the event too holds a second copy of it per call.
			retainProducts: false,
			action: async (asked) => {
				try {
					const source = this.graph();
					const sample = await source.clustered(asked);
					return actionOKWithProducts({ ...sample, taskStates: await source.taskStates(taskStatesPorts(this.getWorld()), sample.clusters) });
				} catch (err) {
					if (err instanceof RefusalError) return refusedResult(err);
					return actionNotOK(`the clustered sample wasn't read: ${errorDetail(err)}`);
				}
			},
		},
		showAxioms: {
			readsRecordsAt: Access.unrestricted,
			gwta: `show axioms of {view: ${DOMAIN_VIEW_SHOWN}}`,
			description:
				"Returns the axioms of what a view shows: an individual frame for each record with its class and facts, a class frame for each type with its superclasses, and a property frame for each link relation with the unions of its domain and range, each in Manchester syntax and DL notation. A graph view's axioms state what it reads; the axioms of the records a view presents state those records and each record their edges reach, read in one windowed read. Either is returned beside what it states.",
			contract: { products: DOMAIN_LOGIC_VIEW },
			// The description is the RPC response; keeping it on the event too holds a second copy of it per call.
			retainProducts: false,
			action: async ({ view }) => actionOKWithProducts("records" in view ? await this.graph().axiomsOfRecords(view) : await this.graph().axiomsOf(view)),
		},
		clusteredGraphHoldsFromSite: {
			gwta: `clustered graph holds {type: ${DOMAIN_PERSISTED_TYPE}} {subject: ${DOMAIN_RECORD_ID}} from site {site: ${DOMAIN_PRINCIPAL_REF}}`,
			description:
				"Checks that this instance's merged view holds the individual of the given type and subject, served by the given site, over the same clustered surface a graph view draws, and returns the subject with the site that serves it. It is refuted where the view doesn't hold the subject or a different site serves it, and unknown where the instance has no record of the subject and where the view samples the type's records and the subject isn't in the sample.",
			recordIds: { subject: "type" },
			refutedByRead: true,
			readsRecordsAt: Access.unrestricted,
			contract: { products: DOMAIN_SUBJECT_SERVED },
			// Federation-health inspection: does this instance's merged view hold {subject} (a {type} individual)
			// SERVED BY {site}? Reads the same clustered surface the views render from, so it asserts exactly what a
			// user would see, including that the subject's stamp names the site that serves it.
			action: ({ type, subject, site }) => this.graph().servedBy(type, subject, site.id),
		},
		federateGraphReads: {
			gwta: `federate graph reads from {where: ${DOMAIN_LINK}}`,
			readsQualifiers: ["signingAs"],
			description:
				"Merges the peer instance at the link into this instance's view, stamping each of the peer's subjects with its site principal so the view groups by site, and returns the site of the federated reads. Fails, stating why, where the reads weren't federated.",
			// Reads-first federation: a peer instance's clustered reads merge into this one's view, each of the peer's subjects
			// stamped with its site principal, so the view groups by site. The merged reads are the quad store's in-memory
			// sources; where the peer's principal collides with this site's default, naming a unique one writes the two
			// Principal individuals to the store.
			contract: { products: DOMAIN_SITE_FEDERATED, changes: [recordChange(PRINCIPAL_LABEL)] },
			action: async ({ where }) => {
				try {
					return actionOKWithProducts({ site: await this.graph().federate(openPeerGraphSource, where) });
				} catch (err) {
					if (err instanceof RefusalError) throw err;
					return actionNotOK(`the graph reads of ${where} weren't federated: ${errorDetail(err)}`);
				}
			},
		},
		density: {
			readsRecordsAt: Access.unrestricted,
			gwta: `run shape {query: ${DOMAIN_DENSITY_QUERY}}`,
			description:
				"Returns how many records fall in each division of the span the query states. The step computes the same counts a page computes over its own copy of the graph, so the two never drift.",
			fallback: true,
			contract: { products: DOMAIN_DENSITY },
			// The counts are the products; keeping them on the event too is the per-read bloat.
			retainProducts: false,
			// The same counts a page computes over its own copy of the graph, so the two never drift.
			action: async ({ query }) => {
				const compiled = new RecordQueries(this.getWorld()).compiledDensity(query);
				if ("refused" in compiled) return actionNotOK(compiled.refused);
				const { buckets } = await this.getWorld().shared.getStore().density(compiled);
				return actionOKWithProducts({ buckets, ...counted(buckets.length) });
			},
		},

		graphQuery: {
			readsRecordsAt: Access.unrestricted,
			gwta: `graph query {query: ${DOMAIN_GRAPH_QUERY}}`,
			description:
				"Returns the rows the graph query matched, with the count of them. The step reads the same records a page reads from its own copy of the graph, so the two never drift.",
			fallback: true,
			contract: { products: DOMAIN_GRAPH_ROWS },
			takesListQuery: ({ query }: { query: TRecordQuery }, listQuery: TListQuery) => queriedList(query, listQuery, QUERY_BOUND.stated),
			// The same records a page reads from its own copy of the graph, so the two never drift.
			action: async ({ query }) => {
				const store = this.getWorld().shared.getStore();
				const page = await new RecordQueries(this.getWorld()).page(query, (compiled) => store.readRecords(compiled), taskStatesPorts(this.getWorld()));
				if ("remedy" in page) return refusedResult(page);
				return "refused" in page ? actionNotOK(page.refused) : actionOKWithProducts(page);
			},
		},
	});
}
