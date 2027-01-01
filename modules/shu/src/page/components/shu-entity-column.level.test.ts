// @vitest-environment jsdom
/** A record column at the page's access level: the record is read again as a reader chooses another level, and a refused read again is drawn above the
 *  record an earlier read returned. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access, AccessQuery, LinkRelations, PRINCIPAL_LABEL, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { authorityLinks, delegationsCatalog } from "../../test/authority-fixture.js";
import { hydrate, makeEntityDispatch, mounted, PAGE_ACTUALITY, refusalsIn, servedWith, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { hydrateFromDom } from "../controllers/hydration-controller.js";
import { selectAccessLevel } from "../controllers/view-query-controller.js";
import { GRAPH_ABOUT } from "../domains/route.js";
import { READ_EARLIER } from "./load-renders.js";
import { SHU_ATTR } from "../../domains/elements.js";
import { PHRASE } from "../../domains/guide.js";
import { SHARED_CACHES_KEEP, SHARED_CACHES_KEEP_NONE } from "./shu-access-level.js";
import { ShuEntityColumn } from "./shu-entity-column.js";

const PRIVATE_WORDS = "a confidential title";
const REFUSED = "the record isn't held at this level";

describe("shu-entity-column at the page's access level", () => {
	let handle: TShuTestHandle;
	/** The level of each read of the record. */
	let readAt: AccessQueryLevel[];
	/** What the record states beside its title and its note. */
	let stated: Record<string, unknown>;
	beforeEach(() => {
		endPage();
		readAt = [];
		stated = {};
		let reading: AccessQueryLevel = AccessQuery.all;
		const dispatch = makeEntityDispatch({
			entity: () => {
				readAt.push(reading);
				if (reading === Access.unrestricted) throw new Error(REFUSED);
				return {
					vertex: { "@id": "t1", title: PRIVATE_WORDS, note: "x", ...stated },
					edges: [],
					incomingCount: { total: 0, saturated: false },
					stale: { invalidation: null },
					corrected: { correction: null },
					modelDerived: { verdict: VERDICT.refuted },
					taskStates: { tasks: [] },
				};
			},
		});
		handle = setupShuTest({
			dispatch: (method, params, link) => {
				reading = link.readingAt ?? AccessQuery.all;
				return dispatch(method, params, link);
			},
		});
	});
	afterEach(() => handle.teardown());

	const title = (el: ShuEntityColumn): string | undefined => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("title")))?.textContent.trim();
	const text = (el: ShuEntityColumn): string => String(el.shadowRoot?.textContent);
	const refusals = (el: ShuEntityColumn): string[] => refusalsIn(el).map(({ error }) => error);

	it("reads its record again where a reader chooses another level, and draws a refusal of that read above the record it still shows", async () => {
		const el = await mounted(new ShuEntityColumn());
		await el.open("t1", "Task");
		expect(readAt).toEqual([AccessQuery.all]);
		selectAccessLevel(Access.unrestricted);
		await vi.waitFor(() => expect(refusals(el)).toEqual([expect.stringContaining(REFUSED)]));
		expect(readAt).toEqual([AccessQuery.all, Access.unrestricted]);
		expect(text(el)).toContain(READ_EARLIER);
		expect(title(el), "the record an earlier read returned").toContain(PRIVATE_WORDS);
		selectAccessLevel(AccessQuery.all);
		await vi.waitFor(() => expect(refusals(el)).toEqual([]));
		expect(text(el)).not.toContain(READ_EARLIER);
	});

	it.each([
		[Access.disclosed, SHARED_CACHES_KEEP],
		[Access.confidential, SHARED_CACHES_KEEP_NONE],
	])("states in the access of a %s record whether shared caches may keep a copy, where the deployment names some", async (level, said) => {
		const caches = async (sharedCaches: boolean): Promise<string | undefined> => {
			hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ sharedCaches }) });
			hydrateFromDom();
			const el = await mounted(new ShuEntityColumn());
			el.toggleAttribute(SHU_ATTR.SHOW_DETAILS, true);
			stated = { [LinkRelations.ACCESS_LEVEL.rel]: level };
			await el.open("t1", "Task");
			await el.updateComplete;
			return [...(el.shadowRoot?.querySelectorAll(`${targetSelector(SHU_TARGETS["entity-governance"])} tr`) ?? [])]
				.map((row) => String(row.textContent))
				.find((row) => row.includes(PHRASE.sharedCaches.said));
		};
		expect(await caches(true)).toContain(said);
		expect(await caches(false)).toBeUndefined();
	});

	it("reads a record that was refused at one level again where a reader chooses another", async () => {
		selectAccessLevel(Access.unrestricted);
		const el = await mounted(new ShuEntityColumn());
		await el.open("t1", "Task");
		await el.updateComplete;
		expect(refusals(el)).toEqual([expect.stringContaining(REFUSED)]);
		expect(text(el), "no earlier read returned the record").not.toContain(READ_EARLIER);
		selectAccessLevel(AccessQuery.all);
		await vi.waitFor(() => expect(title(el)).toContain(PRIVATE_WORDS));
		expect(refusals(el)).toEqual([]);
	});

	it("shows the products a step returned in place of a refusal of the record it opened before, whichever level a reader chooses then", async () => {
		selectAccessLevel(Access.unrestricted);
		const el = await mounted(new ShuEntityColumn());
		await el.open("t1", "Task");
		el.openProducts({ title: "what a step returned", note: "y" });
		await el.updateComplete;
		expect(refusals(el)).toEqual([]);
		expect(title(el)).toContain("what a step returned");
		const reads = readAt.length;
		selectAccessLevel(AccessQuery.all);
		await el.updateComplete;
		expect(readAt).toHaveLength(reads);
	});

	it("links its header to who may read the record, at the level the record states", async () => {
		handle.teardown();
		const record = {
			vertex: { "@type": PRINCIPAL_LABEL, id: "t1", title: PRIVATE_WORDS, accessLevel: Access.confidential },
			edges: [],
			incomingCount: { total: 0, saturated: false },
			stale: { invalidation: null },
		};
		handle = setupShuTest({
			may: () => true,
			dispatch: makeEntityDispatch({
				entity: () => ({ ...record, corrected: { correction: null }, modelDerived: { verdict: VERDICT.refuted }, taskStates: { tasks: [] } }),
				concerns: delegationsCatalog(),
			}),
		});
		hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ verifiesDelegations: true, allowedWithoutDelegation: [] }) });
		hydrateFromDom();
		const el = await mounted(new ShuEntityColumn());
		await el.open("t1", PRINCIPAL_LABEL);
		expect(refusals(el)).toEqual([]);
		await el.updateComplete;
		expect(authorityLinks(el.shadowRoot, "record").map(({ shown }) => [shown.focus, shown.about])).toEqual([[{ label: PRINCIPAL_LABEL, id: "t1" }, GRAPH_ABOUT.readers]]);
	});
});
