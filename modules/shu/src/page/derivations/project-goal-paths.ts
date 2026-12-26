/**
 * Pure projection from one goal's resolution into a combined `TGraph`.
 *
 * Each plan is a chain of steps: the last step produces the goal, and
 * any earlier step in `m.steps` produces a sub-domain that fills one of the
 * goal-step's composite field slots. The projection mirrors this exactly:
 *
 *   - Step nodes are emitted up-front with the step kind. Steps are shared
 *     across paths by `(stepperName, stepName)`; a step that appears in
 *     every path renders as one node with its incoming edges tagged with
 *     every participating path id. Every step also carries its
 *     `produces`, so the projection builds a map
 *     `produces → stepNodeId`.
 *   - Bindings flow into the LAST step (the goal producer). A composite-kind
 *     field whose `fieldDomain` has a producer step in this plan routes its
 *     sub-fields INTO that producer step instead of attaching them to the
 *     field slot; the producer step's output edge then fills the slot. So a
 *     sub-composite field whose domain is `B` and a step in the chain that
 *     produces `B` end up structurally connected: the sub-fields feed the
 *     `B`-producing step, and that step's output becomes the slot's value.
 *   - Edges are labelled with the slot or domain they carry, field name on
 *     value-into-slot edges, produced domain on producer-step output edges,
 *     binding domain on binding-to-goal-step edges. The renderer draws the
 *     labels alongside each arrow so the reader sees which argument fills
 *     which slot without inferring it from layout.
 *   - Edges shared across paths are merged via `EdgeBag` and their `paths`
 *     array unions every participating path id; the renderer draws one arrow
 *     and the consumer's `highlightedPath` option dims the others.
 *
 * Primitive argument fields (without a `fieldDomain`, or with one identical to the field
 * name) render as `argument`-kind nodes so the path's entry points stand out
 * from intermediate composite slots. A typed-composite argument whose domain
 * doesn't have a producer chain still emits a separate `argument`-kind node carrying
 * the domain name: the field slot itself stays a structural `field` node
 * because the typed value, not the slot, is supplied as an argument.
 *
 * Each node leads somewhere: a step to its form, an argument to the form of the step that takes it, a fact to the record of the step that
 * produced it, a composite and a typed field to their domain's goal or type, and the goal to the view of its type.
 *
 * `pathId(i)` is the stable id used in `TGraphEdge.paths`: a consumer
 * emphasises a path by that id.
 */
import type { TBinding, TFieldBinding, TGoalResolution, TSupply } from "@haibun/core/lib/domains/goal-resolution.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { EDGE_KIND, NODE_KIND, kindOfEdge, type TGraph, type TGraphEdge, type TGraphNode, type TNodeLink } from "../domains/graph.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { factSaid, recordSaid } from "./record-said.js";
import { stepLabelOf } from "./steps.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TNodeLinks } from "./project-domain-chain.js";

export function pathId(index: number): string {
	return `path-${index}`;
}

/** The nodes a path runs through: each end of every edge the path takes. */
export function pathNodeIds(graph: TGraph, index: number): string[] {
	const id = pathId(index);
	return [...new Set(graph.edges.filter((edge) => edge.paths?.includes(id)).flatMap((edge) => [edge.from, edge.to]))];
}

function stepNodeId(stepperName: string, stepName: string): string {
	return `step:${stepperName}.${stepName}`;
}

function bindingNodeId(domain: string): string {
	return `arg:${domain}`;
}

function fieldNodeId(parentDomain: string, fieldPath: string): string {
	return `field:${parentDomain}#${fieldPath}`;
}

/**
 * Edge accumulator. Edges with the same `(from, to, kind, label)` are merged
 * so a route used by every path renders as one arrow; the merged entry's
 * `paths` is the union of every participating path id.
 */
export class EdgeBag {
	private readonly byKey = new Map<string, TGraphEdge>();

	add(edge: TGraphEdge): void {
		const key = JSON.stringify([edge.from, edge.to, kindOfEdge(edge), edge.label]);
		const existing = this.byKey.get(key);
		if (!existing) {
			this.byKey.set(key, { ...edge, paths: edge.paths ? [...edge.paths] : undefined });
			return;
		}
		if (!edge.paths) return;
		const merged = new Set(existing.paths === undefined ? edge.paths : [...existing.paths, ...edge.paths]);
		existing.paths = [...merged];
	}

	values(): TGraphEdge[] {
		return [...this.byKey.values()];
	}
}

type TEmitContext = {
	nodes: Map<string, TGraphNode>;
	edges: EdgeBag;
	pid: string;
	/** The step that produces each domain, which a composite field of the domain is routed through. */
	producerByDomain: Map<string, TStepNode>;
	links: TNodeLinks;
};

/** A step's node, as what flows into it names it: its id, and the link that opens its form. */
type TStepNode = { readonly id: string; readonly form: TNodeLink };

/** Whether a binding states what supplies its domain. */
const isSupply = <T extends TBinding | TFieldBinding>(binding: T): binding is T & TSupply => binding.kind === "fact" || binding.kind === "record";

/** What proves a goal: each fact of it, or the record held of it. */
const suppliesOfGoal = ({ factIds, record }: Pick<TGoalResolution, "factIds" | "record">): TSupply[] => [
	...factIds.map((factId): TSupply => ({ kind: "fact", factId })),
	...(record === undefined ? [] : [{ kind: "record" as const, record }]),
];

/** Emits the node of what supplies `domain`, a step's fact or a held record, once, and returns its id. */
function emitSupply(domain: string, supply: TSupply, nodes: Map<string, TGraphNode>, links: TNodeLinks): string {
	const [id, said, link] =
		supply.kind === "fact"
			? [`fact:${domain}#${supply.factId}`, factSaid(supply.factId), links.fact(supply.factId)]
			: [`record:${domain}#${curieOf({ label: supply.record.persistedAs, id: supply.record.id })}`, recordSaid(supply.record), links.record(supply.record)];
	if (!nodes.has(id)) nodes.set(id, { id, label: `${domain}: ${said}`, kind: NODE_KIND.satisfied, link });
	return id;
}

/**
 * Emit a top-level binding, an input of the step `taker`. Returns the node id
 * the binding ultimately resolves to, so the caller can connect it to that step.
 */
// C-DECISION: an argument leads to the form of the step that takes it, where the reader supplies it, and not to its domain's view.
function emitBinding(binding: TBinding, taker: TStepNode, ctx: TEmitContext): string {
	if (binding.kind === "argument") {
		const id = bindingNodeId(binding.domain);
		if (!ctx.nodes.has(id)) ctx.nodes.set(id, { id, label: binding.domain, kind: NODE_KIND.argument, link: taker.form });
		return id;
	}
	if (isSupply(binding)) return emitSupply(binding.domain, binding, ctx.nodes, ctx.links);
	// Composite binding: emit a structural node for the composite, recurse into
	// each field, draw `field → composite` edges so the assembled composite is
	// what the consuming step receives.
	const compositeId = `composite:${binding.domain}`;
	if (!ctx.nodes.has(compositeId)) ctx.nodes.set(compositeId, { id: compositeId, label: binding.domain, kind: NODE_KIND.composite, link: ctx.links.domain(binding.domain) });
	for (const field of binding.fields) {
		emitField(field, binding.domain, "", compositeId, taker, ctx);
	}
	return compositeId;
}

function emitField(field: TFieldBinding, parentDomain: string, parentPath: string, parentNodeId: string, taker: TStepNode, ctx: TEmitContext): void {
	const fieldPath = parentPath ? `${parentPath}.${field.fieldName}` : field.fieldName;
	const fieldId = fieldNodeId(parentDomain, fieldPath);
	const fieldLabel = field.fieldDomain ? `${field.fieldName} : ${field.fieldDomain}` : field.fieldName;
	// Primitive arguments (without a typed domain) render as yellow `argument` nodes
	// so the chain's entry points are visible. Typed slots and intermediate
	// composite fields stay purple: the incoming edge from the producer step
	// or typed-argument node shows the source of the value.
	const isPrimitiveArgument = field.kind === "argument" && (!field.fieldDomain || field.fieldDomain === field.fieldName);
	ctx.nodes.set(fieldId, {
		id: fieldId,
		label: fieldLabel,
		kind: isPrimitiveArgument ? NODE_KIND.argument : NODE_KIND.field,
		link: isPrimitiveArgument || field.fieldDomain === "" ? taker.form : ctx.links.domain(field.fieldDomain),
	});

	if (field.kind === "argument") {
		const argDomain = field.fieldDomain;
		if (argDomain && argDomain !== field.fieldName) {
			const argId = bindingNodeId(argDomain);
			if (!ctx.nodes.has(argId)) ctx.nodes.set(argId, { id: argId, label: argDomain, kind: NODE_KIND.argument, link: taker.form });
			ctx.edges.add({ from: argId, to: fieldId, kind: EDGE_KIND.ready, paths: [ctx.pid], label: field.fieldName });
		}
	} else if (isSupply(field)) {
		ctx.edges.add({ from: emitSupply(field.fieldDomain, field, ctx.nodes, ctx.links), to: fieldId, kind: EDGE_KIND.ready, paths: [ctx.pid], label: field.fieldName });
	} else {
		// Composite field. If a step in this plan produces the field's
		// domain, the field is satisfied by that step, route the sub-fields
		// into the producer step and connect the step's output to the field
		// slot. Otherwise the sub-fields attach directly to the slot
		// (primitive composite or pure user-supplied aggregate).
		const producer = field.fieldDomain ? ctx.producerByDomain.get(field.fieldDomain) : undefined;
		if (producer) {
			for (const sub of field.fields) emitField(sub, field.fieldDomain || parentDomain, fieldPath, producer.id, producer, ctx);
			ctx.edges.add({ from: producer.id, to: fieldId, kind: EDGE_KIND.ready, paths: [ctx.pid], label: field.fieldDomain });
		} else {
			for (const sub of field.fields) emitField(sub, field.fieldDomain || parentDomain, fieldPath, fieldId, taker, ctx);
		}
	}
	ctx.edges.add({ from: fieldId, to: parentNodeId, kind: EDGE_KIND.ready, paths: [ctx.pid], label: field.fieldName });
}

/** A goal's name, its verdict, its plans, and the facts or the record that prove it. Each renders as a node that points at the goal, so a proved
 *  goal without plans doesn't project to a lone goal node. */
type TGoalPathsInput = Pick<TGoalResolution, "goal" | "verdict" | "plans" | "factIds" | "record"> & { readonly name: string };

/** The graph of the plans that prove a goal, each node with what `links` gives it. */
// C-DECISION: the goal leads to its type's view, since its entry of the Unification view is where a reader opens this graph from.
export function projectGoalPaths(input: TGoalPathsInput, links: TNodeLinks): TGraph {
	const nodes = new Map<string, TGraphNode>();
	const edges = new EdgeBag();
	const goalId = `goal:${input.goal}`;
	const goalKind = input.verdict === VERDICT.proved ? NODE_KIND.satisfied : NODE_KIND.reachable;
	nodes.set(goalId, { id: goalId, label: input.name, kind: goalKind, link: links.type(input.goal) });

	for (const supply of suppliesOfGoal(input)) edges.add({ from: emitSupply(input.goal, supply, nodes, links), to: goalId, kind: EDGE_KIND.ready, label: "satisfies" });

	input.plans.forEach((m, pathIndex) => {
		const pid = pathId(pathIndex);

		// Emit every step in the path as a node, sharing across paths by
		// `(stepperName, stepName)` so a step used by N paths renders once.
		// EdgeBag then merges the value-into-step edges so a step common to
		// every path takes one incoming arrow tagged with every pid. The
		// resolver produces steps in dependency order (sub-producers first,
		// goal step at the tail); the projection keeps that order in `stepNodes`.
		const stepNodes: TStepNode[] = [];
		const producerByDomain = new Map<string, TStepNode>();
		m.steps.forEach((step) => {
			const stepId = stepNodeId(step.stepperName, step.stepName);
			const stepNode = { id: stepId, form: { method: stepMethodName(step.stepperName, step.stepName) } };
			stepNodes.push(stepNode);
			producerByDomain.set(step.produces, stepNode);
			if (!nodes.has(stepId)) nodes.set(stepId, { id: stepId, label: stepLabelOf(step), kind: NODE_KIND.step, link: stepNode.form });
		});

		const goalStep = itemAt(stepNodes, stepNodes.length - 1);
		const ctx: TEmitContext = { nodes, edges, pid, producerByDomain, links };

		// Bindings are the input the goal-producing step consumes. Route them
		// directly into that step; the composite field machinery in `emitField`
		// handles producer routing for sub-domains.
		for (const binding of m.bindings) {
			const sourceId = emitBinding(binding, goalStep, ctx);
			edges.add({ from: sourceId, to: goalStep.id, kind: EDGE_KIND.ready, paths: [pid], label: binding.domain });
		}

		// A bindings-less plan (e.g. a step that doesn't take a graph-typed input)
		// still needs a visible connection from its first step to the goal.
		edges.add({ from: goalStep.id, to: goalId, kind: EDGE_KIND.ready, paths: [pid], label: input.goal });
	});

	return { nodes: [...nodes.values()], edges: edges.values(), direction: "LR" };
}
