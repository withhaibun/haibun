/**
 * What the caller of a step holds, as every read of it takes it: the records of each type that declares what a caller holds by them, and the products of actuality's steps. A goal's proof
 * and the closure of steps start from it. Each read is one the caller makes, so it states no more than the caller reads, and of a type whose records name their holder, the caller's own.
 */
import { actualityFeatureOf } from "@haibun/core/lib/actuality/domains/seq-path.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { asDomainKey, DomainKeySchema, getPersistedDomains, type TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { HOLDING, type THolding } from "@haibun/core/lib/domains/holding.js";
import { AccessQuery, isSubPropertyOf, LinkRelations, type THypermediaTopology } from "@haibun/core/lib/domains/resources.js";
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { relOf } from "@haibun/core/lib/domains/type-fields.js";
import { FACT_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { writingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import { readIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import type { TRecordSelection, TRecordsPage } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { THeld, THeldFact, THeldIndividual } from "../derivations/goals.js";
import { LogicStore } from "./reads.js";

type TPersisted = ReturnType<typeof getPersistedDomains>[number];
type TVertex = TRecordsPage["vertices"][number];
/** A record that names the caller as its holder and holds no longer, with why. */
export type TEnded = { readonly vertex: TVertex; readonly why: string };
/** The latest records the caller holds of a type that declares what a caller holds by them, with their count, and those of the latest that ended. */
export type THeldPage = { readonly persisted: TPersisted; readonly category: THolding["category"]; readonly page: TRecordsPage; readonly ended: readonly TEnded[] };

/** The most records of one domain that a read lists, the latest first. The count states how many there are. */
export const MOST_HELD = 20;

/** The relations of the times past which a record holds no longer. */
const HOLDS_UNTIL = [LinkRelations.EXPIRES.rel, LinkRelations.VALID_UNTIL.rel];
/** The fields by which a record of the type states that it ended: each time it holds until, and the time it was revoked. */
// C-DECISION: the vocabulary's relations state which fields these are, so a type declares its expiry and its revocation once, and `holding` doesn't name them again.
const endingFields = ({ properties }: THypermediaTopology): { field: string; revokes: boolean }[] =>
	Object.entries(properties).flatMap(([field, def]) => {
		const revokes = isSubPropertyOf(relOf(def), LinkRelations.REVOKED.rel);
		return revokes || HOLDS_UNTIL.some((rel) => isSubPropertyOf(relOf(def), rel)) ? [{ field, revokes }] : [];
	});
/** Why a record holds no longer: the time it was revoked at, or the time it held until. */
export const endedSaid = (field: string, revokes: boolean, at: string): string => (revokes ? `it was revoked at ${at}` : `its ${field}, ${at}, has passed`);

/** The key of the domain whose records persist as a type. */
export const persistedKeyOf = ({ selectors }: Pick<TPersisted, "selectors">): TDomainKey => DomainKeySchema.parse(asDomainKey(selectors));

/** Returns the latest record of each type that `pages` hold one of. */
export const individualsOf = (pages: readonly THeldPage[]): THeldIndividual[] =>
	pages.flatMap(({ persisted, page: { vertices } }) =>
		vertices.slice(0, 1).map((vertex) => ({ domain: persistedKeyOf(persisted), record: { persistedAs: persisted.topology.persistedAs, id: readIdOf(vertex) } })),
	);

/** The records of every level the caller reads, those of `window` where one is stated. */
export const selectionOf = (window: TTimeWindow | undefined): TRecordSelection => ({ accessLevel: AccessQuery.all, ...(window === undefined ? {} : { window }) });

/** What a read narrows what is held to: what held at a step, or what is within a window of time. */
export type TFactsRead = { readonly asOf?: readonly number[] | undefined; readonly window?: TTimeWindow | undefined };

/** The reads of what the caller of a step holds. */
export class HeldReads {
	private readonly store: LogicStore;
	constructor(private readonly world: TWorld) {
		this.store = new LogicStore(world.shared.getStore());
	}

	/** Returns the latest records the caller holds, up to `most`, of each type that declares what a caller holds by them: those that name the call's principal as their holder, where the
	 *  type states who holds a record, and else those the caller reads. A record that ended is returned apart, as no record held. The products of steps are read by the
	 *  domain each states (`products`), and not by the one type that holds them. */
	pages(selection: TRecordSelection, most: number, skipCount = false): Promise<THeldPage[]> {
		const principal = writingPrincipal(this.world);
		return Promise.all(
			getPersistedDomains(this.world.domains).flatMap((persisted) => {
				const { holding, persistedAs } = persisted.topology;
				if (holding === undefined || persistedAs === FACT_LABEL) return [];
				const { category, by } = holding;
				if (by !== undefined && principal === undefined) return [];
				const own = by === undefined || principal === undefined ? {} : { [by]: principal };
				const ending = endingFields(persisted.topology);
				// Of a type whose records end, the latest one that holds can be behind some that ended.
				const latest = this.store.latest(persistedAs, ending.length === 0 ? most : MOST_HELD, selection, skipCount, own);
				return [
					latest.then(async (page): Promise<THeldPage> => ({ persisted, category, ...(ending.length === 0 ? { page, ended: [] } : await this.standing(category, page, ending)) })),
				];
			}),
		);
	}

	/** Returns the records of `page` that hold now, and those that ended with why. The count is of the records read, and is a floor where the store holds more, since how many of those
	 *  ended isn't read. */
	private async standing(category: THolding["category"], page: TRecordsPage, ending: ReturnType<typeof endingFields>): Promise<Pick<THeldPage, "page" | "ended">> {
		const now = this.world.clock.now();
		const why = new Map<TVertex, string>();
		for (const vertex of page.vertices)
			for (const { field, revokes } of ending) {
				const stated = vertex[field] ?? undefined;
				if (stated === undefined) continue;
				const at = stated instanceof Date ? stated.toISOString() : String(stated);
				if (revokes || !(Date.parse(at) > now)) why.set(vertex, endedSaid(field, revokes, at));
			}
		if (category === HOLDING.authority) for (const [vertex, lapsed] of await this.lapsed(page.vertices.filter((vertex) => !why.has(vertex)))) why.set(vertex, lapsed);
		const vertices = page.vertices.filter((vertex) => !why.has(vertex));
		return {
			page: { ...page, vertices, total: vertices.length, saturated: page.saturated || page.total > page.vertices.length },
			ended: [...why].map(([vertex, said]) => ({ vertex, why: said })),
		};
	}

	/** Returns the capabilities among `vertices` whose chain doesn't hold, each with why, as the authority that opens a call by one decides it: one also ends with a capability above
	 *  it. */
	private async lapsed(vertices: readonly TVertex[]): Promise<[TVertex, string][]> {
		if (vertices.length === 0) return [];
		const authority = heldAuthority(this.world.runtime, "reading the capabilities a caller holds");
		if ((await authority.lapsed({ capabilities: vertices.map(readIdOf) })) === undefined) return [];
		const each = await Promise.all(vertices.map(async (vertex) => ({ vertex, why: await authority.lapsed({ capabilities: [readIdOf(vertex)] }) })));
		return each.flatMap(({ vertex, why }): [TVertex, string][] => (why === undefined ? [] : [[vertex, why]]));
	}

	/** Returns the products of this actuality's steps that `selection` selects, the latest first, those that held at `asOf` where it states a step. */
	products(selection: TRecordSelection, asOf?: readonly number[]): Promise<THeldFact[]> {
		return this.store.reader(asOf).products(actualityFeatureOf(this.world.tag), selection);
	}

	/** Returns what the caller holds, which a goal's proof and the closure of steps both start from. */
	// C-DECISION: a read as of a step starts from the products of steps alone, since a record doesn't name the step it was written at, and one written later didn't hold there.
	async by({ asOf, window }: TFactsRead): Promise<THeld> {
		const selection = selectionOf(window);
		const [facts, pages] = await Promise.all([this.products(selection, asOf), asOf === undefined ? this.pages(selection, 1, true) : []]);
		return { facts, records: individualsOf(pages) };
	}
}
