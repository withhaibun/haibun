/**
 * Pure projection from the unification snapshot into the
 * renderer-agnostic `TGraph` shape consumed by `shu-graph`.
 *
 * The chain view is the type-centric variant: domains are nodes, steps are labeled edges from the domains a step takes to those it
 * returns. Each node links what it stands for: a goal's domain its entry in the Unification view, any other domain and a composite's field
 * the view of the type the domain persists as, a waypoint its entry, which selects it, a feature its file or, where a package doesn't hold the file,
 * the record of its waypoints, and a fact the record of the step that produced it.
 *
 * Goal verdicts drive node `kind` via the built-in vocabulary:
 *   - satisfied  →  proved: a fact of the domain holds
 *   - reachable  →  unknown: a plan would prove it
 *   - unreachable  →  unknown without a plan: a fact doesn't hold and a plan doesn't prove it
 *
 * Step readiness drives edge `kind`:
 *   - ready      →  inputs satisfied; bold arrow
 *   - blocked    →  inputs unsatisfied; dashed arrow
 * The forward steps are those the caller may call, so the capability a step requires doesn't mark its edge.
 *
 * A waypoint's node is of the kind its verdict gives it. A feature of this actuality is a node of the kind its status gives it, whose hint
 * states that status, whether this actuality or the last recorded one gave it, and why the feature ran or didn't, with a `uses` edge (`prov:used`) to each waypoint it uses and an `establishes` edge (`hbn:establishes`) to each it establishes.
 */
import { UNIFICATION_PARAM, SHU_TAG } from "../../domains/elements.js";
import { hashWithColumns } from "./address.js";
import { FEATURE_EVIDENCE_SAID, type TCompositeRanges, type TFeatureEntry, type TForwardAffordance, type TWaypointEntry } from "@haibun/core/lib/domains/goal-resolution.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { PROV_WAS_INFORMED_BY, WAYPOINT_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { CAUSE, causeSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { EDGE_KIND, NODE_KIND, featureNodeKind, waypointNodeKind, type TGraph, type TGraphEdge, type TGraphNode } from "../domains/graph.js";
import { producingStepRecord } from "@haibun/core/lib/seq-path.js";
import { FEATURE_WAYPOINTS_LABEL } from "@haibun/core/lib/actuality/domains/feature-waypoints.js";
import { stepLabelOf } from "./steps.js";
import { paneHref } from "./pane-kinds.js";

/** A link to the Unification view, opened on the goal, the waypoint or the criterion `param` names as `value`. */
export const unificationHref = (param: (typeof UNIFICATION_PARAM)[keyof typeof UNIFICATION_PARAM], value: string): string =>
	hashWithColumns([SHU_TAG.UNIFICATION], { [param]: value });

/** The chain projection consumes the waypoint fields it renders: a subset of the core panel entry. */
type TWaypointSnapshot = Pick<TWaypointEntry, "outcome" | "method" | "verdict" | "proofStatements"> & { cause?: string };

/** A feature's hint: its status and where it was read, then why it ran or didn't, where its process planned it. */
const featureHint = ({ status, evidence, cause }: TFeatureEntry): string =>
	[`${status}, ${FEATURE_EVIDENCE_SAID[evidence]}`, ...(cause === null ? [] : [causeSaid(cause)])].join("\n");

/** A waypoint's hint: its verdict with the cause where it isn't proved, then each line of its proof. */
const waypointHint = ({ verdict, cause, proofStatements }: TWaypointSnapshot): string => [cause === undefined ? verdict : `${verdict}: ${cause}`, ...proofStatements].join("\n");

/** A forward step as the chain reads it: its name, its pattern, the domains it takes and returns, and whether it is ready. */
type TForwardEdge = Pick<TForwardAffordance, "stepperName" | "stepName" | "gwta" | "inputDomains" | "outputDomains" | "readyToRun">;

/** Minimal plan shape the projection consumes. The full TPlan
 * carries bindings (composite / fact / argument trees) too; the chain projection
 * only needs the step list to tag schema edges. */
type TPathStepRef = { stepperName: string; stepName: string };
type TGoalPathRef = { steps: TPathStepRef[] };

export type TUnificationSnapshot = {
	forward: TForwardEdge[];
	goals: Array<{ domain: string; resolution: { verdict: string; plans?: TGoalPathRef[]; factIds?: string[]; unmet?: string } }>;
	/**
	 * Per-domain field-range map carried from the server's `topology.ranges`
	 * (haibun's SHACL `sh:node` / RDFS `rdfs:range` equivalent). When present,
	 * the projection draws synthetic field nodes between each composite domain
	 * and its component domains, so the type-centric view reflects the
	 * structural relationships the resolver decomposes.
	 */
	composites?: TCompositeRanges;
	/** Registered WayfareStepper waypoints, merged into the graph as nodes. */
	waypoints?: TWaypointSnapshot[];
	/** The features of this actuality, each a node with its edges to the waypoints it uses and establishes. */
	features: TFeatureEntry[];
	/**
	 * Every domain that currently has at least one asserted fact. Sourced
	 * unfiltered from the facts, distinct from `goals[]` which the
	 * Unification view filters down to non-trivial entries. Used by the chain
	 * view to color satisfied domains even when their only producer is a
	 * single-step argument-only path.
	 */
	satisfiedDomains: string[];
	/**
	 * Per-domain map of asserted fact identifiers. Each fact becomes a small
	 * instance node attached to its domain, surfacing individual created
	 * instances (e.g. each issuer) in the chain rather than just a green
	 * domain blob.
	 */
	satisfiedFacts?: Record<string, string[]>;
};

/** Id of the synthetic fact-instance node for a given factId. */
export function factNodeId(factId: string): string {
	return `fact:${factId}`;
}

/** Id of the synthetic waypoint node for an outcome. */
export function waypointNodeId(outcome: string): string {
	return `waypoint:${outcome}`;
}

/** Id of the node of a feature, by its path and its name, since a kireji file's keys are features that share its path. */
export const featureNodeId = (path: string, name: string): string => `feature:${path}#${name}`;

/** The nodes a selection of the waypoint `outcome` lights in the chain: the waypoint's own, and the node of each feature of `features`
 *  that establishes it, upstream, and that uses it, downstream. */
export const waypointRelatedNodes = (features: readonly TFeatureEntry[], outcome: string): string[] => [
	waypointNodeId(outcome),
	...features.filter(({ uses, establishes }) => establishes.includes(outcome) || uses.includes(outcome)).map(({ path, name }) => featureNodeId(path, name)),
];

/** What the chain links a node to beyond the Unification view: the type each domain persists as, whose view a domain's node opens, and
 *  the type a step's record is shown as, which a fact's node opens, read where the chain draws a fact. */
export type TChainLinks = { readonly typeOf: (domain: string) => string; readonly stepShownAs: () => string };

/** The link to the record `id` of the type `persistedAs`. */
const recordLink = (persistedAs: string, id: string): TGraphNode["link"] => ({ href: paneHref({ paneType: "entity", persistedAs, id }) });

/** A goal's resolution as the chain reads it: its verdict, and whether a plan would prove it. */
type TResolved = { verdict: string; planned: boolean };

function resolvedToKind(resolved: TResolved | undefined): string {
	if (resolved?.verdict === VERDICT.proved) return NODE_KIND.satisfied;
	if (resolved === undefined) return NODE_KIND.default;
	return resolved.planned ? NODE_KIND.reachable : NODE_KIND.unreachable;
}

const edgeKind = (f: TForwardEdge): string => (f.readyToRun ? EDGE_KIND.ready : EDGE_KIND.blocked);

/** Id of the synthetic field node for `${domain}.${fieldName}`. */
function fieldNodeId(domain: string, fieldName: string): string {
	return `${domain}#${fieldName}`;
}

/** The chain of `a`, each node linked through `links`. */
export function projectDomainChain(a: TUnificationSnapshot, links: TChainLinks): TGraph {
	const goalVerdicts = new Map<string, TResolved>(a.goals.map((g) => [g.domain, { verdict: g.resolution.verdict, planned: g.resolution.unmet === undefined }]));
	// Working-memory truth: a domain with a fact is satisfied, regardless of whether
	// the goal-frontier kept it (trivial-filtered goals are absent from `goals[]` but
	// their producing fact may still exist).
	const satisfied = new Set(a.satisfiedDomains);
	for (const d of satisfied) goalVerdicts.set(d, { verdict: VERDICT.proved, planned: true });

	const goals = new Set(a.goals.map(({ domain }) => domain));
	/** The link of the domain `d`: its goal's entry in the Unification view, or the view of the type it persists as. */
	const domainLink = (d: string): TGraphNode["link"] => ({
		href: goals.has(d) ? unificationHref(UNIFICATION_PARAM.GOAL, d) : paneHref({ paneType: "type", persistedAs: links.typeOf(d) }),
	});
	const domains = new Set<string>();
	for (const f of a.forward) {
		for (const d of f.inputDomains) domains.add(d);
		for (const d of f.outputDomains) domains.add(d);
	}

	// Producer index: for each domain, the unique step (if exactly one) that produces it.
	// Used to route clicks on trivial-filtered domain nodes directly to the step-caller.
	const producersByDomain = new Map<string, TForwardEdge>();
	const ambiguousProducer = new Set<string>();
	for (const f of a.forward) {
		for (const out of f.outputDomains) {
			if (ambiguousProducer.has(out)) continue;
			if (producersByDomain.has(out)) {
				ambiguousProducer.add(out);
				producersByDomain.delete(out);
			} else {
				producersByDomain.set(out, f);
			}
		}
	}

	/** A domain's node: its verdict as its kind, its link, and its one producer, if one. */
	const domainNode = (d: string): TGraphNode => {
		const node: TGraphNode = { id: d, label: d, kind: resolvedToKind(goalVerdicts.get(d)), link: domainLink(d) };
		const producer = producersByDomain.get(d);
		if (producer) node.invokes = { stepperName: producer.stepperName, stepName: producer.stepName };
		return node;
	};
	const nodes: TGraphNode[] = [...domains].map(domainNode);
	/** A domain an edge ends at is a node of the graph, whether or not a step takes or returns it. */
	const declareDomain = (d: string): void => {
		if (domains.has(d)) return;
		domains.add(d);
		nodes.push(domainNode(d));
	};

	const edges: TGraphEdge[] = [];
	// Dedup edges by (from, to, stepperName, stepName): a step with multiple
	// inputs of the same domain (e.g. `check record {id: string} against {baselineId: string}`)
	// would otherwise contribute N identical from→to edges, one per input position.
	const edgeKeys = new Set<string>();
	for (const f of a.forward) {
		const label = stepLabelOf(f);
		for (const from of f.inputDomains) {
			for (const to of f.outputDomains) {
				const key = `${from}${to}${f.stepperName}.${f.stepName}`;
				if (edgeKeys.has(key)) continue;
				edgeKeys.add(key);
				edges.push({ from, to, label, kind: edgeKind(f), stepperName: f.stepperName, stepName: f.stepName });
			}
		}
	}

	// Composite ranges: for each declared field, emit a synthetic field node and
	// connect (component domain → field node → composite). The chain view then
	// shows the structural decomposition the resolver follows. The field node
	// links what its component domain links, so the typed slot opens the domain it accepts.
	if (a.composites) {
		for (const [composite, ranges] of Object.entries(a.composites)) {
			for (const [fieldName, fieldDomain] of Object.entries(ranges)) {
				const fieldId = fieldNodeId(composite, fieldName);
				nodes.push({ id: fieldId, label: `${fieldName} : ${fieldDomain}`, kind: NODE_KIND.field, link: domainLink(fieldDomain) });
				declareDomain(fieldDomain);
				declareDomain(composite);
				edges.push({ from: fieldDomain, to: fieldId, label: undefined, kind: EDGE_KIND.default });
				edges.push({ from: fieldId, to: composite, label: fieldName, kind: EDGE_KIND.default });
			}
		}
	}

	// Waypoint nodes: registered WayfareStepper outcomes, of the kind their verdict gives them.
	const drawn = new Set<string>();
	if (Array.isArray(a.waypoints)) {
		for (const w of a.waypoints) {
			const id = waypointNodeId(w.outcome);
			const [stepperName, stepName] = w.method.includes("-") ? [w.method.slice(0, w.method.indexOf("-")), w.method.slice(w.method.indexOf("-") + 1)] : [w.method, w.method];
			nodes.push({
				id,
				label: `waypoint: ${w.outcome}`,
				kind: waypointNodeKind(w.verdict),
				hint: waypointHint(w),
				link: { href: unificationHref(UNIFICATION_PARAM.WAYPOINT, w.outcome) },
				invokes: { stepperName, stepName },
			});
			drawn.add(w.outcome);
		}
	}

	// Feature nodes, which open their declaration where a package holds the feature's file, else the record of the feature's waypoints. A
	// waypoint whose rule applies in another feature's scope isn't a node here, so a feature's edge ends only at a waypoint the chain draws.
	for (const f of a.features) {
		const id = featureNodeId(f.path, f.name);
		nodes.push({
			id,
			label: `feature: ${f.name}`,
			kind: featureNodeKind(f.status),
			hint: featureHint(f),
			...(f.declaration === null ? { link: recordLink(FEATURE_WAYPOINTS_LABEL, f.path) } : { declaration: f.declaration }),
		});
		const related = [
			[EDGE_KIND.uses, WAYPOINT_TERMS.uses, f.uses],
			[EDGE_KIND.establishes, WAYPOINT_TERMS.establishes, f.establishes],
		] as const;
		for (const [kind, rel, outcomes] of related) for (const outcome of outcomes.filter((one) => drawn.has(one))) edges.push({ from: id, to: waypointNodeId(outcome), kind, rel });
		const informing = a.features.find((other) => f.cause !== null && "of" in f.cause && other.path === f.cause.of && other !== f);
		if (informing === undefined || f.cause === null) continue;
		// A feature that ran because another ran again is informed by it, and a feature that ran to provide output another reads informs it.
		const [from, to] = f.cause.kind === CAUSE.provides ? [informing, f] : [f, informing];
		edges.push({ from: featureNodeId(from.path, from.name), to: featureNodeId(to.path, to.name), kind: EDGE_KIND.informedBy, rel: PROV_WAS_INFORMED_BY });
	}

	// APG annotation pass, tag every schema edge with the plans that
	// include it. The renderer reads `edge.paths` to style active edges
	// (traversed by some goal-path) distinctly from potential edges (a runnable
	// step without a current goal-path through it). One edge per step in the
	// topology; metadata carries the path semantics.
	const edgesByStep = new Map<string, TGraphEdge[]>();
	for (const edge of edges) {
		if (!edge.stepperName || !edge.stepName) continue;
		const key = `${edge.stepperName}.${edge.stepName}`;
		const bucket = edgesByStep.get(key);
		if (bucket) bucket.push(edge);
		else edgesByStep.set(key, [edge]);
	}
	for (const goal of a.goals) {
		// A goal whose resolution doesn't state paths doesn't mark an edge.
		const plans = goal.resolution.plans;
		if (plans === undefined) continue;
		plans.forEach((m, pathIdx) => {
			const pid = `${goal.domain}/path-${pathIdx}`;
			for (const step of m.steps) {
				const bucket = edgesByStep.get(`${step.stepperName}.${step.stepName}`);
				if (!bucket) continue;
				for (const edge of bucket) {
					if (edge.paths === undefined) edge.paths = [pid];
					else if (!edge.paths.includes(pid)) edge.paths.push(pid);
				}
			}
		});
	}

	// Fact-instance nodes: every asserted fact gets a small node attached to its
	// domain, surfacing the actual created entities (e.g. each issuer) rather
	// than just a coloured domain blob.
	if (a.satisfiedFacts) {
		for (const [domain, factIds] of Object.entries(a.satisfiedFacts)) {
			if (!domains.has(domain)) continue;
			for (const factId of factIds) {
				const id = factNodeId(factId);
				const label = factId.length > 24 ? `${factId.slice(0, 12)}…${factId.slice(-10)}` : factId;
				nodes.push({ id, label, kind: NODE_KIND.factInstance, wasGeneratedBy: { factId, domain }, link: recordLink(links.stepShownAs(), producingStepRecord(factId)) });
				edges.push({ from: domain, to: id, label: undefined, kind: EDGE_KIND.default });
			}
		}
	}

	return { nodes, edges, direction: "LR" };
}

/** Returns the record of the step that produced the fact a node stands for, or undefined where the node doesn't stand for a fact. */
export function producingStepOf(node: TGraphNode): string | undefined {
	const factId = node.wasGeneratedBy?.factId;
	return factId === undefined ? undefined : producingStepRecord(factId);
}
