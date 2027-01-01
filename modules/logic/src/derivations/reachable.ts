/**
 * What a caller reaches from the domains it holds: the producer rules a goal's proof reads backward, read forward by `src/rules/reachable.n3`. The derivation states the steps, the
 * domains and the rounds as the engine's terms, and reads the closure back as each step that is ready to call, each reached outcome with the path of steps that reaches it, and each
 * step that leads on but for one premise of its access: an action, or the attestations that grant a change request.
 */
import type { NamedNode, Quad, Term } from "@rdfjs/types";
import { DataFactory } from "n3";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { OUTCOME, outcomeAddress, REACHABLE, type TLacking, type TPathStep, type TReachable, type TReachedOutcome } from "@haibun/core/lib/domains/holdings.js";
import { LACK, lacksOf, type TLack } from "@haibun/core/lib/domains/lacks.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { RDF } from "@haibun/core/lib/domains/vocabularies.js";
import { DIFFERENT_BUILDS } from "../domains/logic.js";
import { REASONER_NAMESPACE } from "../domains/reasoning.js";
import { domainIri, domainOf, GOAL_TERM, stepIri, stepOf, type TCompositeField } from "./goal-rules.js";
import type { TStepSignature, TVerdictOf } from "./goals.js";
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

/** A step as the closure reads it: its signature, and for a waypoint the address of the criterion that a call of it proves, which it returns as a step returns a domain. */
export type TClosureStep = TStepSignature & { readonly proves?: string };

/** What the closure reads: each step, the verdict of its caller's call of one, each composite domain's fields, the domain each reference names a record of, and the domains the caller holds. */
export type TReachFrom = {
	readonly signatures: readonly TClosureStep[];
	readonly verdictOf: TVerdictOf;
	readonly composites: Readonly<Record<string, readonly TCompositeField[]>>;
	readonly references: Readonly<Record<string, string>>;
	readonly held: readonly string[];
	/** How many rounds of steps the facts state. */
	readonly rounds: number;
};

/** The IRI of a criterion, by its address. */
const CRITERION_PREFIX = `${REASONER_NAMESPACE}criterion/`;
const outcomeIri = (outcome: TReachedOutcome): NamedNode =>
	outcome.kind === OUTCOME.domain ? domainIri(outcome.domain) : DataFactory.namedNode(`${CRITERION_PREFIX}${encodeURIComponent(outcome.criterion)}`);
const outcomeOf = (term: Term): TReachedOutcome =>
	term.value.startsWith(CRITERION_PREFIX)
		? { kind: OUTCOME.criterion, criterion: decodeURIComponent(term.value.slice(CRITERION_PREFIX.length)) }
		: { kind: OUTCOME.domain, domain: DomainKeySchema.parse(domainOf(term)) };
/** What a step returns, as the closure reaches it. */
const outcomesOf = ({ outputDomains, proves }: TClosureStep): TReachedOutcome[] => [
	...outputDomains.map((domain) => ({ kind: OUTCOME.domain, domain })),
	...(proves === undefined ? [] : [{ kind: OUTCOME.criterion, criterion: proves }]),
];

/** A round as the closure's facts name it, since a literal isn't a subject. */
const roundIri = (round: number): NamedNode => DataFactory.namedNode(`${REASONER_NAMESPACE}round/${round}`);
const roundOf = (term: Term, rounds: number): number => {
	const round = Array.from({ length: rounds + 1 }, (_, at) => at).find((at) => roundIri(at).equals(term));
	if (round === undefined) throw new Error(`the reasoner's closure states the round ${term.value}, which its facts don't. ${DIFFERENT_BUILDS}`);
	return round;
};

/** Returns the closure's facts as N3: the rounds in order, each step that takes a domain or returns an outcome with those and whether its caller may call it or lacks one premise of its access, each domain a step
 *  returns and each domain held. A step that lacks more than one isn't stated, since one request doesn't lead on by it. */
export function reachableFacts({ signatures, verdictOf, held, rounds }: TReachFrom): string {
	const steps = signatures.flatMap((step): TN3Pattern[] => {
		const [lacked, ...others] = lacksOf(verdictOf(step));
		const returned = outcomesOf(step);
		if (others.length > 0 || step.inputDomains.length + returned.length === 0) return [];
		const iri = stepIri(step.method);
		return [
			pattern(iri, T.takes, { list: step.inputDomains.map(domainIri) }),
			...returned.map((outcome) => pattern(iri, T.returns, outcomeIri(outcome))),
			lacked === undefined ? pattern(iri, T.callable, literalOf(true)) : pattern(iri, T.lacks, literalOf(lacked.kind)),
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

/** A step that reaches an outcome, at the round it first does. */
type TReaching = { readonly step: TClosureStep; readonly outcome: TReachedOutcome; readonly round: number };

/** What a closure derived, for the steps and the domains it read. */
class Closure {
	private readonly byMethod: ReadonlyMap<string, TClosureStep>;
	private readonly rounds: ReadonlyMap<string, number>;
	private readonly reaching: readonly TReaching[];
	private readonly byAddress: ReadonlyMap<string, readonly TReaching[]>;
	constructor(
		private readonly quads: readonly Quad[],
		private readonly from: TReachFrom,
	) {
		this.byMethod = new Map(from.signatures.map((step) => [step.method, step]));
		this.reaching = this.stated(T.reaches, 2).map(({ step, items: [outcome, round] }) => ({
			step,
			outcome: outcomeOf(outcome as Term),
			round: roundOf(round as Term, from.rounds),
		}));
		this.byAddress = Map.groupBy(this.reaching, ({ outcome }) => outcomeAddress(outcome));
		this.rounds = new Map([
			...from.held.map((domain): [string, number] => [domain, 0]),
			...this.reaching.map(({ outcome, round }): [string, number] => [outcomeAddress(outcome), round]),
		]);
	}

	/** Each step the closure states `predicate` of, with the items of the list it states, which are `length`. */
	private stated(predicate: NamedNode, length: number): { step: TClosureStep; items: Term[] }[] {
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

	/** Whether a step reaches an outcome in the last round, which can lead on past it, so the closure isn't at its fixed point. */
	get leadsPast(): boolean {
		return this.reaching.some(({ round }) => round === this.from.rounds);
	}

	/** A step called at `round`, with what it takes from what is held or reached before it and what it lacks. */
	private called(step: TClosureStep, round: number): TPathStep {
		const { method, stepperName, stepName, inputDomains } = step;
		const read = inputDomains.map((input) => ({ input, sources: this.sources(input, round) }));
		const from = [...new Set(read.flatMap(({ sources }) => sources ?? []))].map((source) => DomainKeySchema.parse(source));
		const supplied = read.flatMap(({ input, sources }): TLack[] => (sources === undefined ? [{ kind: LACK.domain, domain: input }] : []));
		return { method, stepperName, stepName, from, lacks: [...lacksOf(this.from.verdictOf(step)), ...supplied] };
	}

	/** The path that ends with `last`: before each step, the first of those that reach each domain it takes, once each. */
	private pathTo(last: TPathStep): TPathStep[] {
		const before = new Map<string, TPathStep>();
		const lead = ({ from }: TPathStep): void => {
			for (const domain of from) {
				const [reached] = this.byAddress.get(domain) ?? [];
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

	/** Whether an outcome is one a reader is told of. A reference stands for a record of a domain that is reached with it (`goalDomains`), so it isn't one. */
	private isTold = ({ outcome }: Pick<TReaching, "outcome">): boolean => outcome.kind !== OUTCOME.domain || this.from.references[outcome.domain] === undefined;

	/** The outcomes reached, the nearest first, each with the steps that reach it at its round. */
	reachable(): TReachable {
		const outcomes = [...Map.groupBy(this.reaching.filter(this.isTold), ({ outcome }) => outcomeAddress(outcome)).values()].map((steps) => {
			const { outcome, round } = itemAt(steps, 0);
			return { outcome, label: REACHABLE, round, by: steps.map(({ step }) => this.called(step, round)) } as const;
		});
		const nearest = outcomes.sort((one, other) => one.round - other.round || outcomeAddress(one.outcome).localeCompare(outcomeAddress(other.outcome)));
		const listed = nearest.slice(0, MOST_REACHED).map((reached) => ({ ...reached, path: this.pathTo(itemAt(reached.by, 0)) }));
		return { total: outcomes.length, saturated: false, outcomes: listed };
	}

	/** The steps that lead on to an outcome nothing reaches but for one premise of their access, the nearest first. */
	lacking(): TLacking {
		const stated = this.stated(T.lacking, 2)
			.map(({ step, items: [outcome, round] }): TReaching => ({ step, outcome: outcomeOf(outcome as Term), round: roundOf(round as Term, this.from.rounds) }))
			.filter(this.isTold);
		const steps = [...Map.groupBy(stated, ({ step }) => step)].map(([step, led]) => {
			const round = Math.min(...led.map((one) => one.round));
			return { called: this.called(step, round), round, outcomes: [...new Map(led.map(({ outcome }) => [outcomeAddress(outcome), outcome])).values()] };
		});
		const nearest = steps.sort((one, other) => one.round - other.round || one.called.method.localeCompare(other.called.method));
		return { total: steps.length, saturated: false, steps: nearest.slice(0, MOST_REACHED).map(({ called, ...led }) => ({ ...called, ...led, path: this.pathTo(called) })) };
	}
}

/** What a closure derives: each step that is ready to call, each outcome that steps reach, and each step that leads on but for one premise of its access. */
export type TReached = { readonly ready: readonly TPathStep[]; readonly reachable: TReachable; readonly lacking: TLacking };

/** Returns what the closure `quads` derived of `from`, or undefined where its last round reaches an outcome, so more rounds can reach others. */
export function reachedOf(quads: readonly Quad[], from: TReachFrom): TReached | undefined {
	const closure = new Closure(quads, from);
	if (closure.leadsPast) return undefined;
	return { ready: closure.ready(), reachable: closure.reachable(), lacking: closure.lacking() };
}
