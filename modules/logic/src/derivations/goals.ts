/**
 * The producer rules the registry derives from step signatures, and the step graph the lint reads. A step that returns a
 * domain D and takes the domains D₁ … states the rule fact(D) ← fact(D₁) ∧ … ∧ do(s). This derivation writes the rules a
 * caller may use and the read of the domains a fact holds of as the engine's terms, reads a goal's proof back as a plan, and renders a failed proof's sub-goals as the statements that state them.
 */
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { AStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { isPersisted } from "@haibun/core/lib/domains/resources.js";
import type { TFact } from "@haibun/core/lib/records/domains/facts.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { DomainKeySchema, domainParts, fieldRangesOf, isPrimitiveDomain, isWrittenByCaller, normalizeDomainKey, refTargetOf } from "@haibun/core/lib/domains/domains.js";
import { stepRequirements, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { LACK, lacksOf } from "@haibun/core/lib/domains/lacks.js";
import type { TAccessVerdict } from "@haibun/core/lib/domains/refusal-terms.js";
import { declaredSteps } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import { stepParts } from "@haibun/core/lib/steps/domains/phrase.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { heldPerSteps } from "@haibun/core/lib/steps/derivations/held-per-entries.js";
import { unwrap, unwrapToShape } from "@haibun/core/lib/domains/zod-unwrap.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import {
	FieldDomainSchema,
	type TBinding,
	type TCompositeRanges,
	type TFieldBinding,
	type TForwardAffordance,
	type TGoalResolution,
	type TPlan,
	type TSupply,
} from "@haibun/core/lib/domains/goal-resolution.js";
import { DIFFERENT_BUILDS, type TGoalProof, type TProofNode } from "../domains/logic.js";
import { UNMET_WHY, type TCompositeField, type TGoalFacts } from "./goal-rules.js";
import type { TLintGraph } from "./lint-rules.js";
import { productDomains } from "@haibun/core/lib/contract.js";

type TDomains = Record<string, TRegisteredDomain>;
/** A fact as a goal's proof reads it: its id and its domain. */
export type THeldFact = Pick<TFact, "id" | "domain">;

/** A step's signature: its method, the domains it takes other than primitives, the domains it returns, and what a call of it requires. */
export type TStepSignature = Omit<TForwardAffordance, "readyToRun">;
/** Returns the verdict of a call of a step that the caller makes, by which the gate decides (`accessVerdict`). */
export type TVerdictOf = (step: Pick<TStepSignature, "method"> & TRequirements) => TAccessVerdict;
/** Returns whether the caller may call `step`, whose verdict then lacks nothing. */
const mayCall = (verdictOf: TVerdictOf, step: TStepSignature): boolean => verdictOf(step).lacks.length === 0;

/** A record the reader holds, which supplies the domain of its type. */
export type THeldIndividual = { readonly domain: string; readonly record: TIndividualAddress };
/** What a reader holds, which a goal's proof and the closure of steps both start from: the products of steps, the latest first, and the latest record of each type that declares what
 *  its reader holds. */
export type THeld = { readonly facts: readonly THeldFact[]; readonly records: readonly THeldIndividual[] };

/** Returns what supplies each domain `held` supplies: a domain by its latest fact, else by the record held of it, and each reference that names a record of a supplied domain by the
 *  same. */
// C-DECISION: a record held doesn't supply an address of any record, since a step that takes one doesn't say which type it needs.
export function suppliesOf({ facts, records }: THeld, domains: TDomains): ReadonlyMap<string, TSupply> {
	const own = new Map<string, TSupply>([
		...records.map(({ domain, record }): [string, TSupply] => [domain, { kind: "record", record }]),
		...facts.toReversed().map(({ domain, id }): [string, TSupply] => [domain, { kind: "fact", factId: id }]),
	]);
	const named = Object.entries(referencesOf(domains)).flatMap(([reference, target]): [string, TSupply][] => {
		const supply = own.get(target);
		return supply === undefined ? [] : [[reference, supply]];
	});
	return new Map([...named, ...own]);
}

function signaturesOf(steppers: readonly AStepper[]): TStepSignature[] {
	return declaredSteps(steppers).map(({ stepperName, actionName: stepName, step }) => {
		const outputs = productDomains(step);
		return {
			method: stepMethodName(stepperName, stepName),
			stepperName,
			stepName,
			...(step.gwta === undefined ? {} : { gwta: step.gwta }),
			inputDomains: [...new Set(stepParts(step).flatMap(({ domain }) => (isPrimitiveDomain(domain) ? [] : [DomainKeySchema.parse(domain)])))],
			outputDomains: outputs.map((key) => DomainKeySchema.parse(normalizeDomainKey(key))),
			...stepRequirements(stepperName, stepName, step),
		};
	});
}

/** The signature of each step of the steppers, derived again only where a step is added, removed or replaced, since a graph
 *  source's build and each goal read it. */
export const stepSignatures = heldPerSteps(signaturesOf);

/** The fields of a domain whose schema is an object, each with the domain `topology.ranges` names for it. */
function compositeFields(domain: TRegisteredDomain | undefined, domains: TDomains): TCompositeField[] {
	const shape = domain === undefined ? null : unwrapToShape(domain.schema);
	if (domain === undefined || shape === null) return [];
	const ranges = domain.topology?.ranges;
	return Object.entries(shape).map(([name, type]) => {
		const { inner, optional } = unwrap(type);
		const range = ranges?.[name];
		return { name, ...(range !== undefined && domains[range] !== undefined ? { range } : {}), type: inner._zod.def.type, optional };
	});
}

/** Returns each domain a step returns that a reader proves as a goal or reaches. A step that returns a reference to a record returns the record's domain too, so the reference isn't one. */
export function goalDomains(signatures: readonly TStepSignature[], domains: TDomains): string[] {
	const references = referencesOf(domains);
	return [...new Set(signatures.flatMap((one) => one.outputDomains))].filter((domain) => references[domain] === undefined);
}

/** The fields of each domain whose schema is an object with fields. */
export const compositesOf = (domains: TDomains): Record<string, readonly TCompositeField[]> =>
	Object.fromEntries(
		Object.keys(domains).flatMap((key) => {
			const fields = compositeFields(domains[key], domains);
			return fields.length === 0 ? [] : [[key, fields]];
		}),
	);

/** The domain each reference names a record of, by the reference's key. */
export const referencesOf = (domains: TDomains): Record<string, string> =>
	Object.fromEntries(
		Object.entries(domains).flatMap(([key, domain]) => {
			const target = refTargetOf(domain, domains);
			return target === undefined ? [] : [[key, target]];
		}),
	);

/** What a proof of `goals` reads for the caller whose calls `verdictOf` decides: the producer rules of the steps it may call, each domain a step
 *  returns, each composite's fields, and the domains `supplied` to it. A proof reads the domains and not what supplies them, so its size follows the
 *  domains. */
export function goalFactsOf(signatures: readonly TStepSignature[], domains: TDomains, verdictOf: TVerdictOf, supplied: Iterable<string>, goals: readonly string[]): TGoalFacts {
	const producers = signatures
		.filter((one) => mayCall(verdictOf, one))
		.flatMap((one) => one.outputDomains.map((output) => ({ method: one.method, output, inputs: one.inputDomains })));
	return { producers, produced: [...new Set(signatures.flatMap((one) => one.outputDomains))], composites: compositesOf(domains), held: [...supplied], goals };
}

/** The step graph the lint reads: each step's domains, each domain's place in the graph, each reference, each union's parts, each
 *  composite's field ranges, and the domain of an individual's address. */
export function stepGraph(signatures: readonly TStepSignature[], domains: TDomains): TLintGraph {
	const keys = [...new Set([...Object.keys(domains), ...signatures.flatMap((one) => one.inputDomains)])];
	return {
		steps: signatures.map(({ stepperName, stepName, method, inputDomains, outputDomains }) => ({ stepperName, stepName, method, inputs: inputDomains, outputs: outputDomains })),
		domains: keys.map((key) => {
			const domain = domains[key];
			const persisted = domain !== undefined && isPersisted(domain.topology);
			return {
				key,
				node: domain !== undefined && !isPrimitiveDomain(key),
				written: isWrittenByCaller(key, domains),
				// A quantifier reads a member domain by its name, beyond the steps that take or return it.
				beyond: persisted || typeof domain?.ui?.component === "string" || domain?.members !== undefined,
				persisted,
			};
		}),
		refs: Object.entries(referencesOf(domains)),
		parts: keys.flatMap((key) => (domainParts(key).length > 1 ? domainParts(key).map((part) => [key, part] as [string, string]) : [])),
		ranges: Object.entries(domains).flatMap(([key, domain]) => fieldRangesOf(domain, domains).map((range) => [key, range] as [string, string])),
		address: DOMAIN_INDIVIDUAL_ADDRESS,
	};
}

/** Each composite domain's fields by the domain each ranges over. A reference names a record of its target, so it is left out. */
export const compositeRanges = (domains: TDomains): TCompositeRanges =>
	Object.fromEntries(
		Object.entries(domains).flatMap(([key, domain]) =>
			refTargetOf(domain, domains) === undefined && domain.topology?.ranges !== undefined ? [[key, { ...domain.topology.ranges }]] : [],
		),
	);

/** The steps on offer: each step the caller may call that takes or returns a domain, ready where it is among `ready`, which the closure of steps derives (`reachedFrom`). */
export function forwardOf(signatures: readonly TStepSignature[], ready: readonly Pick<TStepSignature, "method">[], verdictOf: TVerdictOf): TForwardAffordance[] {
	const now = new Set(ready.map(({ method }) => method));
	return signatures.filter((one) => mayCall(verdictOf, one) && one.inputDomains.length + one.outputDomains.length > 0).map((one) => ({ ...one, readyToRun: now.has(one.method) }));
}

type TFlat = { steps: TPlan["steps"]; bindings: TBinding[] };

/** A proof that holds as a plan: the steps it leaves to call, in the order their products are taken, and how each input holds,
 *  a domain the reader holds by what `supplies` states of it. */
export function planOf(proof: TProofNode, byMethod: ReadonlyMap<string, TStepSignature>, supplies: ReadonlyMap<string, TSupply>): TPlan {
	const flat = (node: TProofNode): TFlat => {
		if ("fact" in node)
			return { steps: [], bindings: [{ domain: DomainKeySchema.parse(node.fact), ...valueAt(supplies, node.fact, "what supplies a domain the engine read as held") }] };
		if ("argument" in node) return { steps: [], bindings: [{ kind: "argument", domain: DomainKeySchema.parse(node.argument) }] };
		if ("composite" in node) {
			const fields = node.fields.map((field) => ({ field, sub: flat(field.proof) }));
			const bound = fields.map(({ field, sub }): TFieldBinding => {
				const base = { fieldName: field.name, fieldDomain: FieldDomainSchema.parse(field.domain), fieldType: field.type, optional: field.optional };
				const leaf = sub.bindings[0];
				if (leaf?.kind === "fact") return { ...base, kind: leaf.kind, factId: leaf.factId };
				if (leaf?.kind === "record") return { ...base, kind: leaf.kind, record: leaf.record };
				return leaf?.kind === "composite" ? { ...base, kind: "composite", fields: leaf.fields } : { ...base, kind: "argument" };
			});
			return { steps: fields.flatMap(({ sub }) => sub.steps), bindings: [{ kind: "composite", domain: DomainKeySchema.parse(node.composite), fields: bound }] };
		}
		const step = byMethod.get(node.do);
		if (step === undefined) throw new Error(`A plan the step program returned calls ${node.do}, which this process doesn't declare. ${DIFFERENT_BUILDS}`);
		const subs = node.inputs.map(flat);
		const called = { stepperName: step.stepperName, stepName: step.stepName, ...(step.gwta === undefined ? {} : { gwta: step.gwta }), produces: node.domain };
		return { steps: [...subs.flatMap((sub) => sub.steps), called], bindings: subs.flatMap((sub) => sub.bindings) };
	};
	return flat(proof);
}

/** A step that returns what a goal's proof needs and that the caller may not call, with what its access lacks. */
export type TLackingProducer = NonNullable<TGoalResolution["lacking"]>[number];
/** Returns the steps that return `domain` and that the caller may not call, each with what its access lacks. */
export const lackingProducers = (signatures: readonly TStepSignature[], domain: string | undefined, verdictOf: TVerdictOf): TLackingProducer[] =>
	signatures.flatMap((step) => {
		if (!step.outputDomains.some((output) => output === domain)) return [];
		const [first, ...others] = lacksOf(verdictOf(step));
		return first === undefined ? [] : [{ method: step.method, stepName: step.stepName, lacks: [first, ...others] }];
	});

/** What makes a call of `producer` one the caller may make, as the remedy of a refusal. */
const remedyOf = ({ method, lacks }: TLackingProducer): string => {
	const needed = lacks.map((lack) => (lack.kind === LACK.action ? `the action ${lack.action}` : "a granted change request"));
	return `${method} returns it and needs ${needed.join(" and ")}`;
};
/** The refusal of a sub-goal over `domain` that no step the caller may call returns, with each step of `lacking` that returns it and what the caller lacks for it. */
export const noProducerRefusal = (domain: string, lacking: readonly TLackingProducer[]): string =>
	`none of the steps the caller may call returns ${domain}. ${lacking.length === 0 ? "Declare a step that returns it." : `${lacking.map(remedyOf).join("; ")}.`}`;

/** The refusal of a sub-goal over `domain` that requires `domain` itself, a cycle. */
export const cycleRefusal = (domain: string): string => `proving ${domain} requires ${domain} itself, which is a cycle. Declare a step that returns it from other domains.`;

/** Why a goal's proof failed: the sub-goal it couldn't prove, why the engine couldn't prove it, and what proves it. */
export function unmetReason(proof: TGoalProof, lacking: readonly TLackingProducer[]): string {
	const last = proof.unmet.at(-1);
	if (last === undefined || !("why" in last))
		throw new Error(`The reasoner left the goal ${proof.goal} without a plan and without the goal it couldn't prove. ${DIFFERENT_BUILDS}`);
	const { unmet: domain, why } = last;
	if (why === UNMET_WHY.noProducer) return noProducerRefusal(domain, lacking);
	if (why === UNMET_WHY.cycle) return cycleRefusal(domain);
	throw new Error(`The reasoner left the goal ${proof.goal} without a plan for a reason the TypeScript prover doesn't read. ${DIFFERENT_BUILDS}`);
}
