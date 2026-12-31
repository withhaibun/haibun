/**
 * What a caller reaches from the domains it holds: the producer rules a goal's proof reads backward, read forward by `src/rules/reachable.n3`. The derivation states the steps, the
 * domains and the rounds as the engine's terms, and reads the closure back as each step that is ready to call, each reached domain with the path of steps that reaches it, and each
 * step that leads on but for one action.
 */
import type { NamedNode, Quad, Term } from "@rdfjs/types";
import { DataFactory } from "n3";
import { lackedActions } from "@haibun/core/lib/domains/actions.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { LACK, REACHABLE, type TLack, type TLacking, type TPathStep, type TReachable } from "@haibun/core/lib/domains/holdings.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { RDF } from "@haibun/core/lib/domains/vocabularies.js";
import { DIFFERENT_BUILDS } from "../domains/logic.js";
import { REASONER_NAMESPACE } from "../domains/reasoning.js";
import { domainIri, domainOf, GOAL_TERM, stepIri, stepOf, type TCompositeField } from "./goal-rules.js";
import type { TStepSignature } from "./goals.js";
import { listItems, literalOf, pattern, patternText, termIn, type TN3Pattern } from "./n3.js";

const h = termIn(REASONER_NAMESPACE);
/** The terms of the closure's facts and of what its query selects, as `src/rules/reachable.n3` names them beside a goal's own. */
const T = {
	...GOAL_TERM,
	rounds: h("rounds"),
	first: h("first"),
	last: h("last"),
	next: h("next"),
	callable: h("callable"),
	lacks: h("lacks"),
	returns: h("returns"),
	reaches: h("reaches"),
	readyAt: h("readyAt"),
	lacking: h("lacking"),
};

/** How many rounds of steps a closure states at first. One that reaches a domain in its last round is derived again over twice as many (`reachedFrom`), until a round adds none. */
export const FIRST_ROUNDS = 8;
/** The most domains, and the most steps that lead on but for an action, that a read lists, the nearest first. */
export const MOST_REACHED = 200;

/** What the closure reads: each step, the actions its caller holds, each composite domain's fields, the domain each reference names a record of, and the domains the caller holds. */
export type TReachFrom = {
	readonly signatures: readonly TStepSignature[];
	readonly actions: string | string[] | undefined;
	readonly composites: Readonly<Record<string, readonly TCompositeField[]>>;
	readonly references: Readonly<Record<string, string>>;
	readonly held: readonly string[];
	/** How many rounds of steps the facts state. */
	readonly rounds: number;
};

/** A round as the closure's facts name it, since a literal isn't a subject. */
const roundIri = (round: number): NamedNode => DataFactory.namedNode(`${REASONER_NAMESPACE}round/${round}`);
const roundOf = (term: Term, rounds: number): number => {
	const round = Array.from({ length: rounds + 1 }, (_, at) => at).find((at) => roundIri(at).equals(term));
	if (round === undefined) throw new Error(`the reasoner's closure states the round ${term.value}, which its facts don't. ${DIFFERENT_BUILDS}`);
	return round;
};

/** Returns the closure's facts as N3: the rounds in order, each step that takes or returns a domain with those domains and whether its caller may call it or lacks one action, each domain a step
 *  returns and each domain held. A step that lacks more than one action isn't stated, since one request doesn't lead on by it. */
export function reachableFacts({ signatures, actions, held, rounds }: TReachFrom): string {
	const steps = signatures.flatMap((step): TN3Pattern[] => {
		const [lacked, ...others] = lackedActions(actions, step);
		if (others.length > 0 || step.inputDomains.length + step.outputDomains.length === 0) return [];
		const iri = stepIri(step.method);
		return [
			pattern(iri, T.takes, { list: step.inputDomains.map(domainIri) }),
			...step.outputDomains.map((domain) => pattern(iri, T.returns, domainIri(domain))),
			lacked === undefined ? pattern(iri, T.callable, literalOf(true)) : pattern(iri, T.lacks, literalOf(lacked)),
		];
	});
	return [
		pattern(T.rounds, T.first, roundIri(0)),
		pattern(T.rounds, T.last, roundIri(rounds)),
		...Array.from({ length: rounds }, (_, round) => pattern(roundIri(round), T.next, roundIri(round + 1))),
		...steps,
		...[...new Set(signatures.flatMap((step) => step.outputDomains))].map((domain) => pattern(domainIri(domain), RDF.type, T.produced)),
		...[...new Set(held)].map((domain) => pattern(domainIri(domain), T.held, literalOf(true))),
	]
		.map(patternText)
		.join("\n");
}

/** A step that reaches a domain, at the round it first does. */
type TReaching = { readonly step: TStepSignature; readonly domain: string; readonly round: number };

/** What a closure derived, for the steps and the domains it read. */
class Closure {
	private readonly byMethod: ReadonlyMap<string, TStepSignature>;
	private readonly rounds: ReadonlyMap<string, number>;
	private readonly reaching: readonly TReaching[];
	private readonly byDomain: ReadonlyMap<string, readonly TReaching[]>;
	constructor(
		private readonly quads: readonly Quad[],
		private readonly from: TReachFrom,
	) {
		this.byMethod = new Map(from.signatures.map((step) => [step.method, step]));
		this.reaching = this.stated(T.reaches, 2).map(({ step, items: [domain, round] }) => ({ step, domain: domainOf(domain as Term), round: roundOf(round as Term, from.rounds) }));
		this.byDomain = Map.groupBy(this.reaching, ({ domain }) => domain);
		this.rounds = new Map([...from.held.map((domain): [string, number] => [domain, 0]), ...this.reaching.map(({ domain, round }): [string, number] => [domain, round])]);
	}

	/** Each step the closure states `predicate` of, with the items of the list it states, which are `length`. */
	private stated(predicate: NamedNode, length: number): { step: TStepSignature; items: Term[] }[] {
		return this.quads
			.filter((quad) => quad.predicate.equals(predicate))
			.map(({ subject, object }) => {
				const items = listItems(this.quads, object);
				if (items.length !== length) throw new Error(`the reasoner's closure states ${predicate.value} by ${items.length} terms, not ${length}. ${DIFFERENT_BUILDS}`);
				return { step: valueAt(this.byMethod, stepOf(subject), "the steps of the closure"), items };
			});
	}

	/** The domains `input` is read from before `round`: itself where it is held or reached by then, for a reference the domain whose record it names, and for a composite no step returns
	 *  those of its fields, where each required one is. Returns undefined for one the step's caller supplies. */
	private sources(input: string, round: number, above: readonly string[] = []): string[] | undefined {
		const target = this.from.references[input];
		const named = target === undefined ? undefined : this.sources(target, round, [...above, input]);
		if (named !== undefined) return named;
		const at = this.rounds.get(input);
		if (at !== undefined) return at < round ? [input] : undefined;
		const ranged = above.includes(input) ? [] : (this.from.composites[input] ?? []).filter(({ optional }) => !optional);
		const fields = ranged.map(({ range }) => (range === undefined ? undefined : this.sources(range, round, [...above, input])));
		return fields.length === 0 || fields.includes(undefined) ? undefined : fields.flatMap((sources) => sources as string[]);
	}

	/** Whether a step reaches a domain in the last round, which can lead on past it, so the closure isn't at its fixed point. */
	get leadsPast(): boolean {
		return this.reaching.some(({ round }) => round === this.from.rounds);
	}

	/** A step called at `round`, with what it takes from what is held or reached before it and what it lacks. */
	private called({ method, stepperName, stepName, inputDomains, ...step }: TStepSignature, round: number): TPathStep {
		const read = inputDomains.map((input) => ({ input, sources: this.sources(input, round) }));
		const from = [...new Set(read.flatMap(({ sources }) => sources ?? []))].map((source) => DomainKeySchema.parse(source));
		const actions = lackedActions(this.from.actions, step).map((action): TLack => ({ kind: LACK.action, action }));
		const supplied = read.flatMap(({ input, sources }): TLack[] => (sources === undefined ? [{ kind: LACK.domain, domain: input }] : []));
		return { method, stepperName, stepName, from, lacks: [...actions, ...supplied] };
	}

	/** The path that ends with `last`: before each step, the first of those that reach each domain it takes, once each. */
	private pathTo(last: TPathStep): TPathStep[] {
		const before = new Map<string, TPathStep>();
		const lead = ({ from }: TPathStep): void => {
			for (const domain of from) {
				const [reached] = this.byDomain.get(domain) ?? [];
				if (reached === undefined || before.has(reached.step.method)) continue;
				const step = this.called(reached.step, reached.round);
				lead(step);
				before.set(step.method, step);
			}
		};
		lead(last);
		return [...before.values(), last];
	}

	/** The steps the caller may call now, those that take a domain held first. */
	ready(): TPathStep[] {
		const steps = this.quads
			.filter(({ predicate }) => predicate.equals(T.readyAt))
			.map(({ subject }) => this.called(valueAt(this.byMethod, stepOf(subject), "the steps of the closure"), 1));
		return steps.sort((one, other) => Number(other.from.length > 0) - Number(one.from.length > 0) || one.method.localeCompare(other.method));
	}

	/** The domains reached, the nearest first, each with the steps that reach it at its round. A reference stands for a record of a domain that is reached with it (`goalDomains`). */
	reachable(): TReachable {
		const reaching = this.reaching.filter(({ domain }) => this.from.references[domain] === undefined);
		const domains = [...Map.groupBy(reaching, ({ domain }) => domain)].map(([domain, steps]) => {
			const { round } = itemAt(steps, 0);
			return { domain: DomainKeySchema.parse(domain), label: REACHABLE, round, by: steps.map(({ step }) => this.called(step, round)) } as const;
		});
		const nearest = domains.sort((one, other) => one.round - other.round || one.domain.localeCompare(other.domain));
		const listed = nearest.slice(0, MOST_REACHED).map((reached) => ({ ...reached, path: this.pathTo(itemAt(reached.by, 0)) }));
		return { total: domains.length, saturated: false, domains: listed };
	}

	/** The steps that lead on to a domain nothing reaches but for one action, the nearest first. */
	lacking(): TLacking {
		const stated = this.stated(T.lacking, 2)
			.map(({ step, items: [domain, round] }) => ({ step, domain: DomainKeySchema.parse(domainOf(domain as Term)), round: roundOf(round as Term, this.from.rounds) }))
			.filter(({ domain }) => this.from.references[domain] === undefined);
		const steps = [...Map.groupBy(stated, ({ step }) => step)].map(([step, led]) => {
			const round = Math.min(...led.map((one) => one.round));
			return { called: this.called(step, round), round, domains: [...new Set(led.map(({ domain }) => domain))] };
		});
		const nearest = steps.sort((one, other) => one.round - other.round || one.called.method.localeCompare(other.called.method));
		return { total: steps.length, saturated: false, steps: nearest.slice(0, MOST_REACHED).map(({ called, ...led }) => ({ ...called, ...led, path: this.pathTo(called) })) };
	}
}

/** What a closure derives: each domain that steps reach, and each step that leads on but for one action. */
export type TReached = { readonly reachable: TReachable; readonly lacking: TLacking };

/** Returns the steps the caller may call now, as the closure's first round `quads` derived them of `from`. */
export const readyOf = (quads: readonly Quad[], from: TReachFrom): TPathStep[] => new Closure(quads, from).ready();

/** Returns what the closure `quads` derived of `from`, or undefined where its last round reaches a domain, so more rounds can reach others. */
export function reachedOf(quads: readonly Quad[], from: TReachFrom): TReached | undefined {
	const closure = new Closure(quads, from);
	if (closure.leadsPast) return undefined;
	return { reachable: closure.reachable(), lacking: closure.lacking() };
}
