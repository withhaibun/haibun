/**
 * What the caller of a step holds, as every read of it takes it: the records of each type that declares what a caller holds by them, and the products of actuality's steps. A goal's proof
 * and the closure of steps start from it. Each read is one the caller makes, so it states no more than the caller reads, and of a type whose records name their holder, the caller's own.
 */
import { actualityFeatureOf } from "@haibun/core/lib/actuality/domains/seq-path.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { asDomainKey, DomainKeySchema, getPersistedDomains, type TDomainKey } from "@haibun/core/lib/domains/domains.js";
import type { THolding } from "@haibun/core/lib/domains/holding.js";
import { FACT_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { writingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import { readIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import type { TRecordsPage } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { THeld, THeldFact, THeldIndividual } from "../derivations/goals.js";
import { LogicStore } from "./reads.js";

type TPersisted = ReturnType<typeof getPersistedDomains>[number];
/** The latest records the caller holds of a type that declares what a caller holds by them, with their count. */
export type THeldPage = { readonly persisted: TPersisted; readonly category: THolding["category"]; readonly page: TRecordsPage };

/** The key of the domain whose records persist as a type. */
export const persistedKeyOf = ({ selectors }: Pick<TPersisted, "selectors">): TDomainKey => DomainKeySchema.parse(asDomainKey(selectors));

/** Returns the latest record of each type that `pages` hold one of. */
export const individualsOf = (pages: readonly THeldPage[]): THeldIndividual[] =>
	pages.flatMap(({ persisted, page: { vertices } }) =>
		vertices.slice(0, 1).map((vertex) => ({ domain: persistedKeyOf(persisted), record: { persistedAs: persisted.topology.persistedAs, id: readIdOf(vertex) } })),
	);

/** What a read narrows what is held to: what held at a step, or what is within a window of time. */
export type TFactsRead = { readonly asOf?: readonly number[] | undefined; readonly window?: TTimeWindow | undefined };

/** The reads of what the caller of a step holds. */
export class HeldReads {
	private readonly store: LogicStore;
	constructor(private readonly world: TWorld) {
		this.store = new LogicStore(world.shared.getStore());
	}

	/** Returns the latest records the caller holds, up to `most`, of each type that declares what a caller holds by them: those that name the call's principal as their holder, where the
	 *  type states who holds a record, and else those the caller reads. The products of steps are read by the domain each states (`products`), and not by the one type that holds them. */
	pages(window: TTimeWindow | undefined, most: number, skipCount = false): Promise<THeldPage[]> {
		const principal = writingPrincipal(this.world);
		return Promise.all(
			getPersistedDomains(this.world.domains).flatMap((persisted) => {
				const { holding, persistedAs } = persisted.topology;
				if (holding === undefined || persistedAs === FACT_LABEL) return [];
				const { category, by } = holding;
				if (by !== undefined && principal === undefined) return [];
				const own = by === undefined || principal === undefined ? {} : { [by]: principal };
				return [this.store.latest(persistedAs, most, window, skipCount, own).then((page): THeldPage => ({ persisted, category, page }))];
			}),
		);
	}

	/** Returns the products of this actuality's steps the caller reads, the latest first. */
	products({ asOf, window }: TFactsRead): Promise<THeldFact[]> {
		return this.store.reader(asOf).products(actualityFeatureOf(this.world.tag), window);
	}

	/** Returns what the caller holds, which a goal's proof and the closure of steps both start from. */
	// C-DECISION: a read as of a step starts from the products of steps alone, since a record doesn't name the step it was written at, and one written later didn't hold there.
	async by(read: TFactsRead): Promise<THeld> {
		const [facts, pages] = await Promise.all([this.products(read), read.asOf === undefined ? this.pages(read.window, 1, true) : []]);
		return { facts, records: individualsOf(pages) };
	}
}
