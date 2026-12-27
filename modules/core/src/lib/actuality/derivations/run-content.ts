/**
 * What one feature's writes state apart from the actuality it ran in, so two runs that wrote the same content give the same text. The rule replaces what only the actuality gives, and leaves
 * everything else as it is, so what the rule doesn't cover makes two contents differ:
 *  - the name of the actuality's feature, and an instant between the feature's start and the write, are each one text;
 *  - an id that the store made, or that is the content address of what the record states, is the record's place among those the feature wrote of its type, since the content it is made from is compared
 *    itself. Such an id of a record that the feature didn't create is left as it is, since it names a record that another feature wrote;
 *  - an edge that the store states to what wrote the record, which is a record of the actuality itself, is left out. An edge that a feature states to a step is compared.
 */
import { canonicalJson, NAMED_INFORMATION_SHA256 } from "../../domains/content-address.js";
import { PROVENANCE_RELS } from "../../domains/link-relations.js";
import { WRITE_VERB } from "../../records/domains/unit.js";
import type { TObservedPart, TObservedWrite } from "../domains/feature-trace.js";

const RUN_FEATURE = "this feature of the actuality";
const RUN_INSTANT = "an instant of the actuality";
/** An id that a store makes: a content address or a UUID URN. */
const STORE_MADE_ID = /ni:\/\/\/sha-256;[\w-]{43}|urn:uuid:[\da-f-]{36}/g;
/** An RFC 3339 instant within a text. */
const INSTANT = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)/g;
const MS_PER_SECOND = 1000;

export class RunContent {
	readonly #places = new Map<string, string>();
	readonly #counts = new Map<string, number>();
	readonly #from: number;

	/** The content of the feature named `feature` in its actuality's records, which started at `started`. `recordsRun` returns whether a type's records state the actuality itself. */
	constructor(
		private readonly feature: string,
		started: number,
		private readonly recordsRun: (label: string) => boolean,
	) {
		// An instant can be stated to the second.
		this.#from = started - (started % MS_PER_SECOND);
	}

	/** Returns what a write at the instant `at` states of each of its records, in order. */
	textsOf({ verb, parts }: TObservedWrite, at: number): string[] {
		for (const part of parts) if (part.id !== undefined && this.#givesId(verb, part)) this.#place(part.label, part.id);
		return parts.map((part) =>
			this.#apartFromRun(
				canonicalJson({
					verb,
					...part,
					...(part.edges === undefined ? {} : { edges: part.edges.filter(({ rel, label }) => !(PROVENANCE_RELS.has(rel) && this.recordsRun(label))) }),
				}),
				at,
			),
		);
	}

	/** Whether the write gives a record its id, from what it states or as the store makes one. */
	#givesId(verb: TObservedWrite["verb"], { id, givenBy, made }: TObservedPart): boolean {
		return made === true || (id?.startsWith(NAMED_INFORMATION_SHA256) === true && (verb === WRITE_VERB.create || givenBy !== undefined));
	}

	#place(label: string, id: string): void {
		if (this.#places.has(id)) return;
		const count = (this.#counts.get(label) ?? 0) + 1;
		this.#counts.set(label, count);
		this.#places.set(id, `${label} ${count} of the feature`);
	}

	#apartFromRun(text: string, at: number): string {
		const during = (instant: number) => instant >= this.#from && instant <= at;
		return text
			.replaceAll(this.feature, RUN_FEATURE)
			.replace(STORE_MADE_ID, (id) => this.#places.get(id) ?? id)
			.replace(INSTANT, (instant) => (during(Date.parse(instant)) ? RUN_INSTANT : instant));
	}
}
