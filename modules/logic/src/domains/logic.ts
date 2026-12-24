/**
 * The logic engine's declarations: what a query of a line's proof returns, the effects a proof requests, and the
 * derivation a proof writes as records.
 */
import { StatementAstSchema } from "@haibun/core/lib/steps/domains/statement-ast.js";
import * as z from "zod";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_DOMAIN_KEY } from "@haibun/core/lib/domains/domains.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { LOGIC_VIEW_COMPONENT, GraphAxiomsSchema } from "@haibun/core/lib/records/domains/axioms.js";
import type { TQuad } from "@haibun/core/lib/steps/domains/quad-types.js";
import { planDomainDefinition } from "./plan.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The name of the logic stepper, which a page names its reads by without importing the stepper. */
export const LOGIC_STEPPER_NAME = "LogicStepper";
/** The statement of a goal, which the resolve step's pattern parses and a goal's proof and conjecture render. */
export const RESOLVE_STATEMENT = `resolve {goal: ${DOMAIN_DOMAIN_KEY}}`;
/** A domain goal as ensure states it: a registered domain's key, whose fact ensure makes hold by the goal's plan. */
export const DOMAIN_DOMAIN_GOAL = "domain-goal";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_DOMAIN_GOAL]: string;
	}
}

const VerdictSchema = z.enum(VERDICT);

/** A binding a proof passes to an effect, innermost first: a quantifier's member, a waypoint's arguments, which a waypoint's
 *  session passes to its lines, or the context a node opens. */
export const BindingSchema = z.union([
	z.object({ node: z.string(), member: z.string() }),
	z.object({ node: z.string(), args: z.array(z.object({ name: z.string(), value: z.string() })) }),
	z.object({ node: z.string(), within: z.array(z.number()) }),
]);
export type TBinding = z.infer<typeof BindingSchema>;
/** A waypoint's arguments as a binding of its node. */
export type TArgsBinding = Extract<TBinding, { args: unknown }>;
/** The positions of the open nodes in whose contexts `bindings` run a call, in the order the bindings state them. */
export const contextPaths = (bindings: readonly TBinding[]): number[][] => bindings.flatMap((binding) => ("within" in binding ? [binding.within] : []));

/** The effects a proof requests, by kind. */
export const EFFECT = { call: "call", open: "open", close: "close", members: "members", waypoint: "waypoint", wait: "wait", refusal: "refusal" } as const;
/** What the prover returns for a refusal effect, which the step program reads. */
export const REFUSAL_MATCH = { matched: "matched", unmatched: "unmatched" } as const;
/** The functor of a term that calls a step: `read` where the step declares itself a read, which a conjunction still proves after a
 *  statement that is unknown, and `call` otherwise. */
export const CALL_TERM = { call: EFFECT.call, read: "read" } as const;
/** The remedy where a proof reaches a request or a result the TypeScript prover doesn't hold, which a step program from another
 *  build of haibun makes. */
export const DIFFERENT_BUILDS = "The step program and the TypeScript prover are from different builds; run `npm run build` in haibun.";

/** A fact a read returns: its subject, predicate, object and named graph. */
export type TFact = Pick<TQuad, "subject" | "predicate" | "object" | "namedGraph">;
/** The positions of a fact, in the order a read's key states them. */
export const FACT_POSITIONS = ["subject", "predicate", "object", "namedGraph"] as const;

const NodeRequestSchema = z.object({ node: z.string(), bindings: z.array(BindingSchema) });
/** A node's close: its verdict and what determined it, the position of a part or the reason the engine states. */
/** What determined a verdict: the position of a part, or the reason the engine states. */
const WhySchema = z.union([z.array(z.number()), z.string()]);
const CloseRequestSchema = z.object({ node: z.string(), verdict: VerdictSchema, why: WhySchema });

/** How a proof reads a waypoint: in a proof, a goal of the reasoner; under a negation, its proof P alone, without its wayfare; in
 *  ensure, P ∨ (¬P ∧ [A]P); and in a line run alone, P ∨ [A]. */
export const APPLY_MODE = { prove: "prove", check: "check", ensure: "ensure", run: "run" } as const;
/** A waypoint effect: how it reads the waypoint a node applies, and the node's bindings. */
const WaypointEffectSchema = z.object({ mode: z.enum(APPLY_MODE), node: z.string(), bindings: z.array(BindingSchema) });
export type TWaypointEffect = z.infer<typeof WaypointEffectSchema>;
export type TNodeRequest = z.infer<typeof NodeRequestSchema>;
export type TCloseRequest = z.infer<typeof CloseRequestSchema>;
/** A refusal effect: the node that reads its statements as refused, and the position of the part that left them unknown or the reason the engine states. */
const RefusalRequestSchema = z.object({ node: z.string(), why: WhySchema });
export type TRefusalRequest = z.infer<typeof RefusalRequestSchema>;

/** A node of a goal's proof over producer rules: the domain a fact holds of, a producer whose inputs are its nodes, a composite's
 *  fields, or an argument a caller supplies. */
export type TProofNode =
	| { fact: string }
	| { argument: string }
	| { do: string; domain: string; inputs: TProofNode[] }
	| { composite: string; fields: { name: string; domain: string; type: string; optional: boolean; proof: TProofNode }[] };
/** A goal's proof: whether a fact of its domain holds, a proof for each producer whose inputs hold, and, where it doesn't have
 *  either, the chain of sub-goals down to the first it couldn't prove. */
export type TGoalProof = { goal: string; held: boolean; plans: TProofNode[]; unmet: ({ domain: string; do: string } | { unmet: string; why: string })[] };

/** The state of a proof after one query: a line's verdict where the proof ended, or the effect it needs. */
export const ProofStateSchema = z.union([
	z.object({ verdict: VerdictSchema }),
	z.object({
		need: z.string(),
		path: z.array(z.number()),
		// A waypoint effect holds a node and its bindings as a node's request does, so it is read first.
		request: z.union([WaypointEffectSchema, NodeRequestSchema, CloseRequestSchema, z.object({ node: z.string(), attempt: z.number() }), RefusalRequestSchema]),
	}),
]);
export type TProofState = z.infer<typeof ProofStateSchema>;

/** A condition of a rule of a proof's export: the part at a position proved, or each part at its positions not proved. */
const ExportConditionSchema = z.union([z.object({ path: z.array(z.number()) }).strict(), z.object({ notIncludes: z.array(z.array(z.number())) }).strict()]);
/** A line's proof as the engine exports it: each part, a call or a node with its reading, at its position with its node, its verdict
 *  and the bindings it was proved under, and each rule that derives a node proved from the conditions of its reading. */
export const ProofExportSchema = z
	.object({
		parts: z.array(z.object({ path: z.array(z.number()), node: z.string(), verdict: VerdictSchema, reading: z.string().optional(), bindings: z.array(BindingSchema) }).strict()),
		rules: z.array(z.object({ head: z.array(z.number()), body: z.array(ExportConditionSchema) }).strict()),
	})
	.strict();
export type TProofExport = z.infer<typeof ProofExportSchema>;

/** The outcome of a built-in call, as the engine reads it: `contradicted` where the call read that its statement both holds and doesn't. */
export const CALL_OUTCOME = { passed: "passed", failed: "failed", refused: "refused", contradicted: "contradicted" } as const;

/** The record of a call in a derivation: its position, its line, what it called, its verdict and the actions that allowed it. */
export const DerivationCallSchema = z.object({
	path: z.string(),
	stepText: z.string(),
	called: z.string().optional(),
	verdict: VerdictSchema.optional(),
	allowedAction: z.string().optional(),
	capabilityAction: z.string().optional(),
	error: z.string().optional(),
});

/** A statement's derivation: its verdict, the records its proof wrote under the step that requested it as the frames of their
 *  axioms in proof order, the calls among them, and the line of the first goal it couldn't prove with the reason its record
 *  states, where its proof failed. */
export const DerivationSchema = GraphAxiomsSchema.extend({
	verdict: VerdictSchema,
	calls: z.array(DerivationCallSchema),
	firstUnmet: z.string().optional(),
	reason: z.string().optional(),
	/** The frame of the first goal the proof couldn't prove, at which a reader opens the frames. */
	line: z.string().optional(),
});
export type TDerivation = z.infer<typeof DerivationSchema>;
export type TDerivationCall = z.infer<typeof DerivationCallSchema>;

/** The domain of a statement's derivation, which showDerivation returns, and of a line with its statement. */
export const DOMAIN_DERIVATION = "derivation";
export const DOMAIN_LINE_STATEMENT = "line-statement";

// U-DECISION: the step `line {line} renders from its term as written` keeps its pattern, which features state, and returns the
// line's statement in place of the term's text.
/** A line and the statement it parses to, with the canonical line the statement renders as. */
const LineStatementSchema = z.object({ line: z.string(), statement: StatementAstSchema, rendered: z.string() }).strict();

export const logicDomainDefinitions: TDomainDefinition[] = [
	planDomainDefinition,
	declareDomain({
		selectors: [DOMAIN_DERIVATION],
		schema: DerivationSchema,
		// A proof's records are axioms, which the axioms pane shows; the graph view's declaration of the pane names its script.
		ui: { component: LOGIC_VIEW_COMPONENT, inspects: "The proof of a statement: the axioms of the records it wrote, its calls and the goal it couldn't prove" },
		list: listOf(DerivationSchema, "frames"),
		description:
			"The result of proving a statement: whether it was proved, the records the proof wrote, the steps it called, and the first goal it couldn't prove, with the reason",
	}),
	declareDomain({
		selectors: [DOMAIN_LINE_STATEMENT],
		schema: LineStatementSchema,
		description: "A line, the statement its step parses it to, and the canonical line the statement renders as",
	}),
];
