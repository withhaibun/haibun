// @vitest-environment jsdom
/** The lists of an instance's records, read over HTTP: by a visitor and by a reader whose proof states a confidential read, of an instance whose deployment allows every caller the unrestricted read and of one that doesn't. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { recordsAt, RECORD_LIST_ROUTE, RECORD_TYPES_ROUTE } from "@haibun/core/lib/domains/resource-identity.js";
import { Access, AccessLevelSchema, LinkRelations, PersistedVertexSchema, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { AS_TERM } from "@haibun/core/lib/domains/vocabularies.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { recordAddress, recordListAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { TIME_BASIS } from "@haibun/core/lib/records/domains/time-window.js";
import FakeAuthorityStepper, { FakeInvoker, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { WEB_SERVER_ALLOW_WITHOUT_DELEGATION_OPTION } from "@haibun/web-server-hono/domains/web-server.js";
import { servingInstance, type TServingInstance } from "@haibun/web-server-hono/test/serving-instance.js";
import { ROBOTS_ROUTE, SITEMAP_ROUTE } from "../derivations/sitemap.js";
import { HYDRATION_ID, SERVED_RECORD_ID } from "../domains/elements.js";
import { GUIDE_ROUTE } from "../domains/guide.js";
import { HydrationSchema } from "../domains/hydration.js";
import GraphSourceStepper from "../graph-source-stepper.js";
import { routeHash } from "../page/derivations/address.js";
import ShuStepper from "../shu-stepper.js";
import { LISTED_ON_A_PAGE, malformedListSaid, NO_LIST_SAID, notSearchedSaid } from "./list-routes.js";

const LETTER = "Letter";
class LettersStepper extends AStepper implements IHasCycles {
	description = "The letters a test lists.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["test-letter"],
					schema: PersistedVertexSchema.extend({ id: z.string(), name: z.string(), generatedAtTime: z.string() }),
					description: "A letter a test lists",
					topology: {
						persistedAs: LETTER,
						identity: MADE_HERE,
						id: "id",
						accessLevel: [...AccessLevelSchema.options],
						properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
					},
				}),
			],
		}),
	};
	steps = declareSteps({});
}

const APP = "/app";
const READER = "reader";
/** More letters than two pages of a list hold, the later the higher their number. */
const LETTERS = LISTED_ON_A_PAGE * 2 + 1;
const letterAt = (at: number): string => `l-${at}`;
const [PRIVATE, WORD] = ["private-letter", "heron"];
const madeAt = (day: number): string => new Date(Date.UTC(2026, 0, 1 + day)).toISOString();

const served = (allows: boolean): Promise<TServingInstance> =>
	servingInstance({
		steppers: [Haibun, ResourcesStepper, LogicStepper, ShuStepper, AuthorityStepper, GraphSourceStepper, FakeAuthorityStepper, LettersStepper],
		options: allows ? { [WEB_SERVER_ALLOW_WITHOUT_DELEGATION_OPTION]: readAction(Access.unrestricted) } : {},
		lines: [`serve shu app at "${APP}"`, `accept authority from "${READER}" for "${readAction(Access.confidential)}"`],
		holds: async (world) => {
			const hold = (id: string, day: number, accessLevel: AccessLevel, name: string) =>
				world.shared.getStore().merge({ "@type": LETTER, id, name, generatedAtTime: madeAt(day), accessLevel });
			for (let at = 0; at < LETTERS; at++) await hold(letterAt(at), at, Access.unrestricted, at === 3 ? `a ${WORD} & a <b>reed</b>` : `letter ${at}`);
			await hold(PRIVATE, LETTERS, Access.confidential, `a private ${WORD}`);
		},
	});

describe("the lists of an instance that allows every caller the unrestricted read", () => {
	let instance: TServingInstance;
	let list: string;
	let record: (id: string) => string;
	const read = (at: string, accept: string) => fetch(at, { headers: { accept } });
	const json = async (at: string) => (await read(at, MEDIA_TYPE.activity)).json() as Promise<Record<string, unknown>>;
	const pageAt = async (at: string): Promise<Document> => new DOMParser().parseFromString(await (await read(at, MEDIA_TYPE.html)).text(), "text/html");
	const linksFrom = (at: string, within: ParentNode | null): string[] =>
		[...(within?.querySelectorAll("a[href]") ?? [])].map((link) => new URL(String(link.getAttribute("href")), at).href);
	const signed = async (at: string, accept: string) =>
		fetch(at, { headers: await new FakeInvoker(READER).sign({ method: "GET", url: at, headers: { accept } }, readAction(Access.confidential), SIGNING_AS_ITSELF) });
	const idsIn = (page: Record<string, unknown>): string[] => (page.orderedItems as { id: string }[]).map(({ id }) => id);

	beforeAll(async () => {
		instance = await served(true);
		list = recordListAddress(recordsAt(instance.origin), LETTER);
		record = (id) => recordAddress(recordsAt(instance.origin), LETTER, id);
	}, 60_000);
	afterAll(() => instance.stop());

	it("is an ActivityStreams collection whose pages link each other and state each record the reader reads once, the latest first", async () => {
		const whole = await read(list, "*/*");
		expect([whole.status, whole.headers.get("content-type")]).toEqual([200, MEDIA_TYPE.activity]);
		const collection = (await whole.json()) as Record<string, unknown>;
		expect(collection).toMatchObject({ id: list, type: AS_TERM.orderedCollection, totalItems: LETTERS, first: `${list}?page=1` });
		const found: string[] = [];
		let at: unknown = collection.first;
		for (let pages = 0; typeof at === "string"; pages++) {
			expect(pages).toBeLessThan(3);
			const page = await json(at);
			expect(page).toMatchObject({ id: at, type: AS_TERM.orderedCollectionPage, partOf: list, startIndex: pages * LISTED_ON_A_PAGE });
			found.push(...idsIn(page));
			at = page.next;
		}
		expect(found).toEqual(Array.from({ length: LETTERS }, (_, back) => record(letterAt(LETTERS - 1 - back))));
	});

	it("is the same list for a reader whose proof states more, with the confidential record", async () => {
		const response = await signed(`${list}?page=1`, MEDIA_TYPE.json);
		const page = (await response.json()) as Record<string, unknown>;
		expect([page.totalItems, idsIn(page)[0]]).toEqual([LETTERS + 1, record(PRIVATE)]);
	});

	it("is narrowed by when what each record records happened, and its page opens at the same window of time", async () => {
		const days = "from=2026-01-02&to=2026-01-03";
		expect(idsIn(await json(`${list}?${days}&page=1`))).toEqual([record(letterAt(2)), record(letterAt(1))]);
		const opening = HydrationSchema.parse(JSON.parse(String((await pageAt(`${list}?${days}`)).getElementById(HYDRATION_ID)?.textContent)));
		expect(opening.named?.hash).toBe(routeHash({ label: LETTER, basis: TIME_BASIS.valid, at: "2026-01-03T23:59:59.999Z", span: "172800s" }));
	});

	it("offers no search of records that its store doesn't index, and refuses one", async () => {
		expect((await pageAt(list)).querySelectorAll('input[type="search"]')).toHaveLength(0);
		for (const [at, label] of [
			[list, LETTER],
			[`${instance.origin}${RECORD_TYPES_ROUTE}`, undefined],
		] as const) {
			const response = await read(`${at}?search=${WORD}`, MEDIA_TYPE.json);
			expect([response.status, ((await response.json()) as { error: string }).error]).toEqual([400, malformedListSaid(notSearchedSaid(label))]);
		}
	});

	it("refuses a query that isn't one of a list, and responds to an undeclared type and a page past the last as to no list", async () => {
		for (const query of ["page=0", "page=x", "from=yesterday", "from=2026-02-01&to=2026-01-01"]) {
			const response = await read(`${list}?${query}`, MEDIA_TYPE.json);
			expect([response.status, ((await response.json()) as { error: string }).error.startsWith(malformedListSaid(""))], query).toEqual([400, true]);
		}
		for (const at of [`${list}?page=9`, `${instance.origin}${RECORD_LIST_ROUTE.replace(":type", "nothing")}`]) {
			const response = await read(at, MEDIA_TYPE.json);
			expect([response.status, ((await response.json()) as { error: string }).error], at).toEqual([404, NO_LIST_SAID]);
		}
		expect((await read(`${list}?search=&from=&utm=x`, MEDIA_TYPE.json)).status, "a form's empty fields, and a parameter of another").toBe(200);
	});

	it("reaches each unrestricted record from the app's page by its links alone, and no address of the confidential one", async () => {
		const [reached, waiting] = [new Set<string>(), [`${instance.origin}${APP}`]];
		for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
			if (reached.has(at)) continue;
			reached.add(at);
			const response = await read(at, MEDIA_TYPE.html);
			expect(response.status, at).toBe(200);
			const page = new DOMParser().parseFromString(await response.text(), "text/html");
			const links = linksFrom(at, page.body).filter((href) => href.startsWith(`${instance.origin}${RECORD_TYPES_ROUTE}`) || href === `${instance.origin}${GUIDE_ROUTE}`);
			waiting.push(...links);
		}
		const letters = [...reached].filter((at) => at.startsWith(`${list}/`));
		expect(new Set(letters)).toEqual(new Set(Array.from({ length: LETTERS }, (_, at) => record(letterAt(at)))));
		expect([...reached]).toContain(`${instance.origin}${GUIDE_ROUTE}`);
	}, 60_000);

	it("states a title as text in its page", async () => {
		const page = (await pageAt(`${list}?from=2026-01-04&to=2026-01-04`)).getElementById(SERVED_RECORD_ID);
		expect(page?.querySelector("ol")?.textContent).toContain(`a ${WORD} & a <b>reed</b>`);
		expect(page?.querySelector("b")).toBeNull();
	});

	it("names its sitemap to a crawler, which names the list of each type and each record every reader reads", async () => {
		expect(await (await read(`${instance.origin}${ROBOTS_ROUTE}`, "*/*")).text()).toContain(`Sitemap: ${instance.origin}${SITEMAP_ROUTE}`);
		const index = await (await read(`${instance.origin}${SITEMAP_ROUTE}`, "*/*")).text();
		const ofLetters = `${instance.origin}${SITEMAP_ROUTE}?type=${LETTER.toLowerCase()}`;
		expect(index).toContain(`<loc>${ofLetters}</loc>`);
		const addresses = [...(await (await read(ofLetters, "*/*")).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, at]) => at);
		expect([addresses.length, addresses[0], addresses.includes(record(PRIVATE))]).toEqual([LETTERS + 1, list, false]);
	});
});

describe("the lists of an instance that allows no read without a delegation", () => {
	it("are none for a visitor, whose page names none of them, and the same lists for a reader whose proof states the read", async () => {
		const instance = await served(false);
		try {
			const list = recordListAddress(recordsAt(instance.origin), LETTER);
			for (const at of [list, `${list}?page=1`]) expect((await fetch(at, { headers: { accept: MEDIA_TYPE.json } })).status, at).toBe(404);
			for (const path of [SITEMAP_ROUTE, ROBOTS_ROUTE, RECORD_TYPES_ROUTE]) expect((await fetch(`${instance.origin}${path}`)).status, path).toBe(404);
			expect(await (await fetch(`${instance.origin}${APP}`)).text()).not.toContain('href="records"');
			expect((await fetch(recordAddress(recordsAt(instance.origin), LETTER, letterAt(0)))).status, "a record is still read at its own address").toBe(200);
			const headers = await new FakeInvoker(READER).sign({ method: "GET", url: list, headers: {} }, readAction(Access.confidential), SIGNING_AS_ITSELF);
			expect(((await (await fetch(list, { headers })).json()) as { totalItems: number }).totalItems).toBe(LETTERS + 1);
		} finally {
			await instance.stop();
		}
	}, 60_000);
});
