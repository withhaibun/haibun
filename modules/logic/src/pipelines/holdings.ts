/**
 * What the caller of a step holds, by category, and what follows from it: the records of each type that declares what a caller holds by them, the actions it holds, the products of
 * the steps of this actuality, and which of these aren't settled, then the domains that steps lead to from there. Each read is one the caller makes, so it states no more than the
 * caller reads.
 */
import { actionsOf } from "@haibun/core/lib/domains/actions.js";
import { callReadsEveryRecord, readCeiling } from "@haibun/core/lib/domains/capability-context.js";
import { DOMAIN_ALLOWED_ACTIONS, DomainKeySchema, getPersistedDomains, persistedDomainOf, type TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { HOLDING, HOLDINGS_IN_ORDER, UNSETTLED } from "@haibun/core/lib/domains/holding.js";
import type { THeldDomain, THeldRecord, THoldings } from "@haibun/core/lib/domains/holdings.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { FACT_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { writingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import { unheldRefusal } from "@haibun/core/lib/domains/references.js";
import { titledByOf } from "@haibun/core/lib/domains/title-sources.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, TEST_CASE_KIND, TEST_VERDICT_OF_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { ANCHOR_STATE, anchorStateOf } from "@haibun/core/lib/domains/quote-anchor.js";
import { BODY_DIGEST, LinkRelations, SOURCE_DIGEST, topologyEdges } from "@haibun/core/lib/domains/resources.js";
import { readIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import { INVALIDATION_LABEL, InvalidationSchema, STANDING_QUERY_LABEL, StandingQuerySchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { curieOf, referencedNames, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { declaresType, staleOfRecords, type TStaleRecordsPorts } from "@haibun/core/lib/records/pipelines/stale-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordSelection, TRecordsPage } from "@haibun/core/lib/steps/domains/quad-types.js";
import { refusalSaid } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { THeldFact } from "../derivations/goals.js";
import { MOST_REACHED } from "../derivations/reachable.js";
import type { TGoalScope } from "./goals.js";
import { heldDerivations } from "./held-derivations.js";
import { HeldReads, individualsOf, MOST_HELD, persistedKeyOf, selectionOf, type THeldPage } from "./held.js";
import { forwardFrom, reachedFrom } from "./reachable.js";
import { LogicStore } from "./reads.js";

type TVertex = TRecordsPage["vertices"][number];
/** What is held of a domain, with the category it is held in. */
type THeldOf = { category: (typeof HOLDINGS_IN_ORDER)[number]; held: THeldDomain };
/** A record that isn't settled, by the domain of its type. */
type TUnsettled = { domain: TDomainKey; record: THeldRecord };

/** What one read of the unsettled records found, and whether the store can hold more than it read. */
type TUnsettledRead = { readonly unsettled: readonly TUnsettled[]; readonly saturated: boolean };
const NONE_UNSETTLED: TUnsettledRead = { unsettled: [], saturated: false };
const togetherOf = (reads: readonly TUnsettledRead[]): TUnsettledRead => ({
	unsettled: reads.flatMap(({ unsettled }) => unsettled),
	saturated: reads.some(({ saturated }) => saturated),
});
/** Whether the store holds more records than `page` does. */
const cutShort = (page: TRecordsPage): boolean => page.saturated || page.total > page.vertices.length;

/** Why a test case isn't proved whose latest assertion states no cause. */
const assertedSaid = (outcome: string): string => `its latest assertion states ${outcome}`;
/** Why an anchor is held as unknown whose Body reads otherwise than the text it quotes. */
export const staleAnchorSaid = ({ id }: TRecordName): string => `the Body "${id}" changed after this record quoted it`;
/** Why a record is held as unknown where a record it depends on was written after it. */
export const staleSaid = ({ label, id }: TRecordName, atTime: string): string =>
	`the ${label} "${id}" is stale: a record it depends on was written at ${atTime}, and it hasn't been written again since`;

/** Returns a record's address, with its title where its type titles it by a field. */
function listed({ topology }: THeldPage["persisted"], vertex: TVertex): THeldRecord {
	const titled = titledByOf(topology);
	const title = titled === undefined || titled.through ? undefined : vertex[titled.key];
	return { persistedAs: topology.persistedAs, id: readIdOf(vertex), ...(typeof title === "string" && title !== "" ? { title } : {}) };
}

/** The reads of what one caller holds, of the records `selection` selects. */
class Holder {
	private readonly world;
	private readonly store: LogicStore;
	constructor(
		private readonly scope: TGoalScope,
		private readonly selection: TRecordSelection,
		private readonly staleness: TStaleRecordsPorts,
	) {
		this.world = scope.ctx.world;
		this.store = new LogicStore(this.world.shared.getStore());
	}

	/** Returns, among the records that those `pages` hold name, the ones the store doesn't hold. A caller that doesn't read every record is told of none, since a record that is missing from
	 *  what it reads can be one it may not read. */
	private async absent(pages: readonly THeldPage[]): Promise<TUnsettled[]> {
		if (!callReadsEveryRecord()) return [];
		const named = pages.flatMap(({ persisted, page }) =>
			page.vertices.flatMap((vertex) =>
				Object.entries(topologyEdges(persisted.topology)).flatMap(([edge, { reference }]) => (reference === true ? referencedNames(vertex[edge]) : [])),
			),
		);
		const names = [...new Map(named.map((name) => [curieOf(name), name])).values()].filter(({ label }) => declaresType(this.world.domains, label));
		return (await this.store.unread(names, AccessQuery.all)).map((name) => {
			const { refused, remedy } = unheldRefusal(name);
			return this.unsettled(name, VERDICT.unknown, refusalSaid(refused, remedy));
		});
	}

	/** Returns the products of steps by the domain each states, in the category their own type declares. */
	private ofSteps(facts: readonly THeldFact[]): THeldOf[] {
		const category = persistedDomainOf(this.world.domains, FACT_LABEL)?.topology.holding?.category;
		if (category === undefined) throw new Error(`the type ${FACT_LABEL}, which the products of steps persist as, declares no holding. Declare one in its topology.`);
		return [...Map.groupBy(facts, ({ domain }) => domain)].map(([domain, held]) => ({
			category,
			held: { domain: DomainKeySchema.parse(domain), total: held.length, saturated: false, records: held.slice(0, MOST_HELD).map(({ id }) => ({ persistedAs: FACT_LABEL, id })) },
		}));
	}

	/** Returns the records that the latest invalidations the caller reads state stale, those the caller reads now at the level selected alone: an invalidation keeps the level it was written at, so one of a
	 *  record that was moved to a more confidential level since, or removed, still names it. */
	private async stale(): Promise<TUnsettledRead> {
		if (!declaresType(this.world.domains, INVALIDATION_LABEL)) return NONE_UNSETTLED;
		const page = await this.store.latest(INVALIDATION_LABEL, MAX_PAGE_ROWS, { ...this.selection, accessLevel: AccessQuery.all });
		const named = new Map(
			page.vertices.flatMap((vertex): [string, TRecordName][] => {
				const { invalidatedType: label, invalidatedId: id } = InvalidationSchema.parse(vertex);
				return declaresType(this.world.domains, label) ? [[curieOf({ label, id }), { label, id }]] : [];
			}),
		);
		const unread = new Set((await this.store.unread([...named.values()], this.selection.accessLevel)).map(curieOf));
		const read = [...named].flatMap(([curie, name]) => (unread.has(curie) ? [] : [name]));
		const stale = await staleOfRecords(this.staleness, read);
		const unsettled = [...stale].map(([curie, { atTime }]) => {
			const name = valueAt(named, curie, "the records whose staleness was read");
			return this.unsettled(name, VERDICT.unknown, staleSaid(name, atTime));
		});
		return { unsettled, saturated: cutShort(page) };
	}

	/** Returns the standing queries the caller reads whose last evaluation didn't prove their statement, each with the verdict and the cause it states. */
	private async unproved(): Promise<TUnsettledRead> {
		if (!declaresType(this.world.domains, STANDING_QUERY_LABEL)) return NONE_UNSETTLED;
		const page = await this.store.latest(STANDING_QUERY_LABEL, MAX_PAGE_ROWS, this.selection);
		const unsettled = page.vertices.flatMap((vertex) => {
			const { id, name, verdict, cause } = StandingQuerySchema.parse(vertex);
			return verdict === undefined || verdict === VERDICT.proved || cause === undefined ? [] : [this.unsettled({ label: STANDING_QUERY_LABEL, id }, verdict, cause, name)];
		});
		return { unsettled, saturated: cutShort(page) };
	}

	/** Returns the test cases named by the latest assertions selected whose own latest assertion doesn't prove them, each with the verdict and the cause it states. A watched statement is
	 *  listed by its standing query (`unproved`). */
	private async unprovedTests(): Promise<TUnsettledRead> {
		if (!declaresType(this.world.domains, EARL_LABEL.assertion)) return NONE_UNSETTLED;
		const page = await this.store.latest(EARL_LABEL.assertion, MAX_PAGE_ROWS, this.selection);
		const tests = [...new Map(page.vertices.flatMap((vertex) => referencedNames(vertex[EARL_ASSERTION_EDGE.test])).map((name) => [curieOf(name), name])).values()];
		const [asserted, cases] = await Promise.all([this.store.asserted(tests.map(({ id }) => id)), this.store.named(tests, ["name", "kind"])]);
		const unsettled = tests.flatMap((name) => {
			const [stated, test] = [asserted.get(name.id), cases.get(curieOf(name))];
			if (stated === undefined || test === undefined || test.kind === TEST_CASE_KIND.watchedStatement) return [];
			const verdict = TEST_VERDICT_OF_OUTCOME[stated.outcome];
			return verdict === VERDICT.proved ? [] : [this.unsettled(name, verdict, stated.info ?? assertedSaid(stated.outcome), String(test.name))];
		});
		return { unsettled, saturated: cutShort(page) };
	}

	/** Returns the anchors selected that quote a Body the caller reads which changed since, of each type that states the digest of the Body it is written on. */
	private async staleAnchors(): Promise<TUnsettledRead> {
		const source = LinkRelations.HAS_SOURCE.rel;
		const anchoring = getPersistedDomains(this.world.domains).filter(
			({ topology }) => topology.properties[SOURCE_DIGEST] !== undefined && topologyEdges(topology)[source] !== undefined,
		);
		const reads = anchoring.map(async ({ topology: { persistedAs: label } }): Promise<TUnsettledRead> => {
			const page = await this.store.latest(label, MAX_PAGE_ROWS, this.selection);
			const quoting = page.vertices.flatMap((vertex) => referencedNames(vertex[source]).map((body) => ({ vertex, body })));
			const bodies = await this.store.named(
				quoting.map(({ body }) => body),
				[BODY_DIGEST],
			);
			const unsettled = quoting.flatMap(({ vertex, body }) => {
				const held = bodies.get(curieOf(body))?.[BODY_DIGEST];
				if (held === undefined || anchorStateOf(String(vertex[SOURCE_DIGEST]), String(held)) === ANCHOR_STATE.current) return [];
				return [this.unsettled({ label, id: readIdOf(vertex) }, VERDICT.unknown, staleAnchorSaid(body))];
			});
			return { unsettled, saturated: cutShort(page) };
		});
		return togetherOf(await Promise.all(reads));
	}

	private unsettled({ label, id }: TRecordName, verdict: THeldRecord["verdict"], why: string, title?: string): TUnsettled {
		const domain = persistedDomainOf(this.world.domains, label);
		if (domain === undefined) throw new Error(`the store holds a record of ${label}, which none of the loaded steppers declares. Load the stepper that declares it.`);
		return { domain: persistedKeyOf(domain), record: { persistedAs: label, id, ...(title === undefined ? {} : { title }), verdict, why } };
	}

	/** Returns what the caller holds and what it reaches from there. */
	async holdings(): Promise<THoldings> {
		const reads = new HeldReads(this.world);
		const [pages, facts, ...open] = await Promise.all([
			reads.pages(this.selection, MOST_HELD),
			reads.products(this.selection),
			this.stale(),
			this.unproved(),
			this.unprovedTests(),
			this.staleAnchors(),
		]);
		const { unsettled: found, saturated } = togetherOf(open);
		const absent = await this.absent(pages);
		const ended = pages.flatMap(({ persisted, ended: of }) =>
			of.map(({ vertex, why }): TUnsettled => ({ domain: persistedKeyOf(persisted), record: { ...listed(persisted, vertex), verdict: VERDICT.refuted, why } })),
		);
		const records = pages.flatMap(({ persisted, category, page: { vertices, total, saturated } }): THeldOf[] =>
			total === 0 ? [] : [{ category, held: { domain: persistedKeyOf(persisted), total, saturated, records: vertices.map((vertex) => listed(persisted, vertex)) } }],
		);
		const actions = actionsOf(this.scope.held);
		const authority: THeldOf[] =
			actions.length === 0
				? []
				: [{ category: HOLDING.authority, held: { domain: DomainKeySchema.parse(DOMAIN_ALLOWED_ACTIONS), total: actions.length, saturated: false, records: [], values: actions } }];
		const unsettled = [...Map.groupBy([...found, ...absent, ...ended], ({ domain }) => domain)].map(([domain, of]): THeldOf => {
			return { category: UNSETTLED, held: { domain, total: of.length, saturated, records: of.slice(0, MOST_HELD).map(({ record }) => record) } };
		});
		const every = [...authority, ...records, ...this.ofSteps(facts), ...unsettled];
		const { reasoner, ctx } = this.scope;
		const from = forwardFrom(this.scope, { facts, records: individualsOf(pages) });
		const { ready, ...reached } = await reachedFrom(reasoner, from, heldDerivations(ctx.registry));
		const principal = writingPrincipal(this.world);
		return {
			principal: principal === undefined ? null : principal,
			level: readCeiling(),
			selection: this.selection,
			categories: HOLDINGS_IN_ORDER.map((category) => {
				const held = every.flatMap((one) => (one.category === category ? [one.held] : []));
				return { category, total: held.reduce((sum, { total }) => sum + total, 0), saturated: held.some((one) => one.saturated), held };
			}),
			ready: { total: ready.length, saturated: false, steps: ready.slice(0, MOST_REACHED) },
			...reached,
		};
	}
}

/** Returns what the caller of the step in progress holds of the records `selection` selects, those of every level it reads where the step states none, and what it reaches from there.
 *  `staleness` reads which records are stale. */
export const holdingsOf = (scope: TGoalScope, selection: TRecordSelection | undefined, staleness: TStaleRecordsPorts): Promise<THoldings> =>
	new Holder(scope, selection ?? selectionOf(undefined), staleness).holdings();
