/**
 * Reasons over N3 rules through the reasoner. Each type whose graph the rules close over is stated as one formula of its records, `<class>
 * h:complete { … }`, and only a type that declares its graph complete is stated so, since scoped negation over an open graph would take an
 * unproved claim as false. Every other fact is read through the read built-in, where a fact the store doesn't hold leaves a claim unproved.
 * A read runs under the caller's authority, as a proof's read does. A graph is complete only to a reader that reads every record of its
 * type: one at or above the type's access level, which is the narrowest level that holds its records, whose confidential reads an audience or a
 * delegation's types don't confine to a part of them. Every other reader reads part of the graph, so for that reader the graph is open and
 * isn't stated as a formula: a claim its records don't prove stays unknown. A complete graph is read in pages up to a ceiling, and a graph
 * whose read stops there is open as well. An explained reasoning returns the proof of what its query selects and names the graphs that
 * stayed open to the reader, so a verdict carries how it was reached and why a claim stayed unknown.
 */
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { AccessQuery, broadestOf, levelsOf, type TRecordNamespace, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { persistedDomainOf } from "@haibun/core/lib/domains/domains.js";
import { accessBound } from "@haibun/core/lib/domains/capability-context.js";
import { isReadable, readableBy } from "@haibun/core/lib/domains/readable.js";
import type { NamedNode, Quad } from "@rdfjs/types";
import { DataFactory } from "n3";
import { COMPLETE_GRAPH, neededBy, REASONING_READ_CEILING, type TExplained, type TOpenGraph, type TReasoning, type TReasonerValue } from "../domains/reasoning.js";
import { patternText, quadsOf } from "../derivations/n3.js";
import { recordTermsOf } from "./record-terms.js";
import { proofOf } from "../derivations/proof.js";
import type { TReasoner } from "../ports.js";
import { LogicStore } from "./reads.js";

/** The refusal of a record type that a rule treats as complete while the type doesn't declare its graph complete. */
export const openGraphRefusal = (label: string): string =>
	`the rules treat the ${label} records as complete, but the type ${label} doesn't declare its graph complete. Declare \`complete: true\` on ${label}'s topology, or read its facts with h:read.`;

/** How a session's needs are performed: a read of the store's facts of a subject and a predicate, and an effect of a proof. A
 *  need its caller doesn't perform is refused, naming the need. */
type TSessionNeeds = {
	read?: (subject: NamedNode, predicate: NamedNode) => Promise<readonly TReasonerValue[]>;
	effect?: (request: readonly TReasonerValue[]) => Promise<readonly TReasonerValue[]>;
};

/** Runs one session of `reasoner` over `sources` and `query`, performing each need through `needs`, and returns what EYE printed.
 *  A need `needs` doesn't perform throws, stating `what`, the limit of what the session reads, and the need its rules reached. */
export function derive(reasoner: TReasoner, sources: string, query: string, explained: boolean, needs: TSessionNeeds, what: string): Promise<string> {
	return reasoner.session(async (session) => {
		let state = await session.start(sources, query, explained);
		while ("need" in state) {
			const performed = state.need === "read" ? needs.read?.(state.subject, state.predicate) : needs.effect?.(state.request);
			if (performed === undefined) throw new Error(`${what}, and its rules reached ${neededBy(state)}. Check its rules.`);
			state = await session.resume(await performed);
		}
		return state.derived;
	});
}

/** What a reasoning over a store reads: the reasoner, the store, the declarations and the records' namespace. */
export type TClaimScope = { reasoner: TReasoner; store: IQuadStore; domains: Record<string, TRegisteredDomain>; records: TRecordNamespace };

/** The reasonings over one store and its declarations. */
export class Reasoning {
	constructor(private readonly scope: TClaimScope) {}

	/** Returns the triples a reasoning's query selects from what its rules derive over the store. */
	async select(reasoning: TReasoning): Promise<Quad[]> {
		return quadsOf((await this.run(reasoning, false)).derived);
	}

	/** Returns the proof of what a reasoning's query selects, and the graphs its rules close over that are open to the reader. */
	async explain(reasoning: TReasoning): Promise<TExplained> {
		const { derived, open } = await this.run(reasoning, true);
		return { proof: proofOf(derived), open };
	}

	/** Runs a reasoning's session, stating each graph it closes over that is complete to the reader as one formula, and returns
	 *  what EYE printed and the graphs it closes over that are open to the reader. */
	private async run({ ruleSets, rules, query, closedOver }: TReasoning, explained: boolean): Promise<{ derived: string; open: TOpenGraph[] }> {
		const { reasoner, store, domains, records } = this.scope;
		const readable = readableBy(accessBound(), AccessQuery.all);
		const closing = closedOver.map((label) => {
			const topology = persistedDomainOf(domains, label)?.topology;
			if (topology?.complete !== true) throw new Error(openGraphRefusal(label));
			const accessLevel = broadestOf(levelsOf(topology));
			// An audience's reader reads the records posted in it alone, so a type that holds confidential records is open to that reader.
			return { graph: label, accessLevel, complete: isReadable(readable, { level: accessLevel, label }, () => false) };
		});
		const terms = await recordTermsOf(domains, records);
		const reader = new LogicStore(store).reader();
		// A graph complete to the reader is read up to the ceiling; one whose read stopped there is open, and isn't stated.
		const reads = await Promise.all(closing.filter(({ complete }) => complete).map(async ({ graph }) => ({ graph, ...(await reader.records(graph)) })));
		const formulas = reads.flatMap(({ graph, facts, truncated }) =>
			truncated ? [] : [patternText({ subject: terms.classIri(graph), predicate: DataFactory.namedNode(COMPLETE_GRAPH), object: { formula: terms.statements(graph, facts) } })],
		);
		const open: TOpenGraph[] = [
			...closing.flatMap(({ graph, accessLevel, complete }) => (complete ? [] : [{ graph, accessLevel }])),
			...reads.flatMap(({ graph, truncated }) => (truncated ? [{ graph, readCeiling: REASONING_READ_CEILING }] : [])),
		];
		const read = async (subject: NamedNode, predicate: NamedNode) => (await reader.facts(terms.patternOf(subject, predicate))).map(terms.objectOf);
		const derived = await derive(reasoner, [...ruleSets.map(reasoner.rules), rules, ...formulas].join("\n"), query, explained, { read }, "a reasoning reads the store");
		return { derived, open };
	}
}
