// @vitest-environment jsdom
/**
 * A record at its address, read over HTTP from an instance that serves: in each format the request accepts, by a reader without a proof and
 * by one whose proof states a confidential read. The formats the instance's read declares beside JSON-LD are the deployment's own, so what is
 * read here is JSON-LD, its plain JSON and HTML.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import Haibun, { SOURCES_LEVEL } from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SentFileSchema } from "@haibun/core/lib/domains/media-object.js";
import { actionOKWithProducts, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { RECORDS_PATH, contextDocumentAddress, haibunNsForHost, recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { Access, AccessLevelSchema, LinkRelations, PersistedVertexSchema, type AccessLevel, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { refDomainKey } from "@haibun/core/lib/domains/domains.js";
import { contentAddressOf, recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHAPE_SUFFIX } from "@haibun/core/lib/records/derivations/shapes.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { quadsOfJsonLd } from "@haibun/core/lib/records/pipelines/rdf-projection.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper, { FakeInvoker, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { sourceAddress } from "@haibun/core/lib/domains/source-link.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { runSteppers } from "@haibun/core/lib/world.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import { servingInstance, type TServingInstance } from "@haibun/web-server-hono/test/serving-instance.js";
import { columnEntryOf, paneHref } from "../page/derivations/pane-kinds.js";
import { hashWithColumns } from "../page/derivations/address.js";
import { HydrationSchema } from "../domains/hydration.js";
import { PHRASE } from "../domains/guide.js";
import { HYDRATION_ID, SERVED_RECORD_ID } from "../domains/elements.js";
import { SERVED_REL } from "../derivations/link-header.js";
import { FILE_SAID } from "../derivations/record-html.js";
import GraphSourceStepper from "../graph-source-stepper.js";
import MonitorStepper from "../monitor-stepper.js";
import ShuStepper from "../shu-stepper.js";
import { pairingAddress } from "../domains/pairing-address.js";
import { READ_FAILED_SAID, READ_LOG, notServedAsRefusal } from "./address-reads.js";
import { NO_RECORD_SAID } from "./record-routes.js";
import { NO_SOURCE_SAID } from "./source-routes.js";
import { CACHED } from "@haibun/web-server-hono/domains/cache-fields.js";
import { SHOW_SOURCE_METHOD } from "@haibun/core/lib/step-discovery.js";

const [LETTER, WRITES_ON_OPENING] = ["Letter", "WritesOnOpening"];
const REPLY = LinkRelations.IN_REPLY_TO.rel;
const DOMAIN_LETTER = "test-letter";
const DOMAIN_OPENED = "test-writesonopening";
const DOMAIN_LETTER_FILE = "test-letter-file";
declare module "@haibun/core/lib/domains.js" {
	interface DomainTypes {
		[DOMAIN_LETTER]: { id: string };
		[DOMAIN_OPENED]: { id: string };
		[DOMAIN_LETTER_FILE]: z.output<typeof SentFileSchema>;
	}
}

const PLAIN = "l-1";
/** Ids that hold characters a path, a query, a fragment and a compact IRI each give a meaning: an actor's address, a DID, a test's name. */
const IDS_WITH_DELIMITERS = ["https://example.org/actors/kim?page=2#main", "did:web:example.org:people:kim", "features/a b.feature/100%/é", "urn:test:a/content"];
const DISCLOSED = "disclosed-letter";
const [PRIVATE, PICTURE, SCRIPT, NEVER_HELD] = ["private-letter", "a picture.png", "page.html", "never-held"];
const HOSTILE = `</script><script>document.title="ran"</script><img src=x onerror=alert(1)>`;
const READER = "reader";
const WRITTEN = "2026-01-01T00:00:00.000Z";
const FILES: Record<string, { name: string; file: string }> = {
	[PICTURE]: { name: "a “picture”.png", file: `data:${MEDIA_TYPE.png};base64,${Buffer.from("png bytes").toString("base64")}` },
	[SCRIPT]: { name: SCRIPT, file: `data:${MEDIA_TYPE.html};base64,${Buffer.from(HOSTILE).toString("base64")}` },
};

const letter = (persistedAs: string, content: { method: string; param: string } | undefined): TDomainDefinition =>
	declareDomain({
		selectors: [`test-${persistedAs.toLowerCase()}`],
		schema: PersistedVertexSchema.extend({ id: z.string(), name: z.string(), summary: z.string().optional(), site: z.string().optional(), generatedAtTime: z.string() }),
		description: `A ${persistedAs} a test serves`,
		topology: {
			persistedAs,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [...AccessLevelSchema.options],
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, summary: LinkRelations.TAG.rel, site: LinkRelations.URL.rel },
			edges: { [REPLY]: { rel: REPLY, range: persistedAs, reference: true } },
			...(content === undefined ? {} : { links: { content: { ...content, summary: "Open the letter's file" } } }),
		},
	});

class LettersStepper extends AStepper implements IHasCycles {
	description = "The letters a test serves, some of which hold a file.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [DOMAIN_LETTER_FILE], schema: SentFileSchema, description: "The file a letter holds" }),
				letter(LETTER, { method: stepMethodName("LettersStepper", "fileOf"), param: "letter" }),
				letter(WRITES_ON_OPENING, { method: stepMethodName("LettersStepper", "openAndCount"), param: "letter" }),
			],
		}),
	};
	opened = 0;
	steps = declareSteps({
		fileOf: {
			description: TEST_STEP,
			gwta: `the file of letter {letter: ${refDomainKey(DOMAIN_LETTER)}}`,
			readsRecordsAt: Access.unrestricted,
			contract: { products: DOMAIN_LETTER_FILE },
			action: ({ letter: { id } }) => actionOKWithProducts(FILES[id] ?? { name: id, file: `data:${MEDIA_TYPE.plain};base64,` }),
		},
		openAndCount: {
			description: TEST_STEP,
			gwta: `open and count letter {letter: ${refDomainKey(DOMAIN_OPENED)}}`,
			contract: { actionType: OUTSIDE_ACTION.control, products: DOMAIN_LETTER_FILE },
			action: () => {
				this.opened++;
				return actionOKWithProducts({ name: "counted", file: `data:${MEDIA_TYPE.plain};base64,` });
			},
		},
	});
}

describe("a record and a source at their addresses", () => {
	let served: TServingInstance;
	let address: (id: string, label?: string) => string;
	const read = (at: string, headers: Record<string, string> = {}, method = "GET") => fetch(at, { method, headers });
	const as = (accept: string) => ({ accept });
	/** The hash that opens the pane of a letter. */
	const opens = (id: string): string => hashWithColumns([columnEntryOf({ paneType: "entity", persistedAs: LETTER, id })]);
	/** The document of the page `at` serves, whose scripts don't run. */
	const pageAt = async (at: string): Promise<Document> => new DOMParser().parseFromString(await (await read(at, as(MEDIA_TYPE.html))).text(), "text/html");
	/** The address each link of `within` reaches from the page at `at`. */
	const linksFrom = (at: string, within: ParentNode | null | undefined): string[] =>
		[...(within?.querySelectorAll("a[href]") ?? [])].map((link) => new URL(String(link.getAttribute("href")), at).href);
	/** Reads `at` as the reader whose proof states a confidential read. */
	const readSigned = async (at: string, headers: Record<string, string> = {}) =>
		fetch(at, { headers: await new FakeInvoker(READER).sign({ method: "GET", url: at, headers }, readAction(Access.confidential), SIGNING_AS_ITSELF) });

	beforeAll(async () => {
		served = await servingInstance({
			steppers: [Haibun, ResourcesStepper, LogicStepper, ShuStepper, MonitorStepper, StorageFS, AuthorityStepper, GraphSourceStepper, FakeAuthorityStepper, LettersStepper],
			options: { [getStepperOptionName(ShuStepper, "PAIRING_PAGE")]: "/pair" },
			lines: ['serve shu app at "/app"', `accept authority from "${READER}" for "${readAction(Access.confidential)}"`],
			holds: async (world) => {
				const store = world.shared.getStore();
				const hold = (id: string, accessLevel: AccessLevel, label = LETTER, stated = {}) =>
					store.merge({ "@type": label, id, name: `letter ${id}`, generatedAtTime: WRITTEN, accessLevel, ...stated });
				await hold(PLAIN, Access.unrestricted, LETTER, { summary: HOSTILE, site: "https://example.org/a?b=1&c=2" });
				for (const id of IDS_WITH_DELIMITERS) await hold(id, Access.unrestricted, LETTER, { [REPLY]: referenceTo(LETTER, PLAIN) });
				for (const id of [PICTURE, SCRIPT]) await hold(id, Access.unrestricted);
				await hold(PRIVATE, Access.confidential);
				for (const level of [Access.confidential, Access.disclosed]) await hold(DISCLOSED, level);
				await hold(PLAIN, Access.unrestricted, WRITES_ON_OPENING);
			},
		});
		address = (id, label = LETTER) => recordAddress(recordsAt(served.origin), label, id);
	}, 60_000);
	afterAll(() => served.stop());

	it("serves the record in the format its request accepts, JSON-LD where the request prefers none, and links its canonical address, its other formats, its type, its file and its shape", async () => {
		const at = address(PLAIN);
		const unstated = await read(at, as("*/*"));
		expect([unstated.status, unstated.headers.get("content-type")]).toEqual([200, MEDIA_TYPE.jsonld]);
		const ns = haibunNsForHost(served.origin);
		expect(unstated.headers.get("link")?.split(", ")).toEqual([
			`<${at}>; rel="${SERVED_REL.canonical}"`,
			`<${at}>; rel="${SERVED_REL.alternate}"; type="${MEDIA_TYPE.html}"`,
			`<${at}>; rel="${SERVED_REL.alternate}"; type="${MEDIA_TYPE.json}"`,
			`<${ns}${LETTER}>; rel="${SERVED_REL.type}"`,
			`<${contentAddressOf(at)}>; rel="${SERVED_REL.enclosure}"`,
			`<${ns}${LETTER}${SHAPE_SUFFIX}>; rel="${SERVED_REL.constrainedBy}"`,
		]);
		expect(unstated.headers.get("vary")?.split(", ")).toEqual(expect.arrayContaining(["Accept", "Accept-Encoding"]));
		const json = await read(at, as(MEDIA_TYPE.json));
		expect(json.headers.get("content-type")).toBe(MEDIA_TYPE.json);
		expect(await json.text()).toBe(await unstated.text());
		expect((await read(at, as("text/html,application/xhtml+xml,*/*;q=0.8"))).headers.get("content-type")).toMatch(MEDIA_TYPE.html);
	});

	it("serves a record of every id at the address its IRI gives, with its content below it", async () => {
		for (const id of IDS_WITH_DELIMITERS) {
			const response = await read(address(id), as(MEDIA_TYPE.jsonld));
			expect(response.status, id).toBe(200);
			const document = (await response.json()) as { "@context": string };
			expect(document["@context"]).toBe(contextDocumentAddress(haibunNsForHost(served.origin)));
			const context = await (await read(new URL(document["@context"], served.origin).href)).json();
			const quads = await quadsOfJsonLd({ ...document, "@context": context["@context"] });
			expect(quads.filter(({ subject }) => subject.value === address(id)).length, `${id} is the subject of what its document states`).toBeGreaterThan(0);
			expect(
				quads.some(({ object }) => object.value === address(PLAIN)),
				`${id} reaches the record it replies to by that record's address`,
			).toBe(true);
			const content = await read(`${address(id)}/content`);
			expect([content.status, content.headers.get("content-disposition")], id).toEqual([200, `inline; filename*=UTF-8''${encodeURIComponent(id)}`]);
		}
	});

	it("responds to a confidential record as to one that was never held, in every format, and serves it to a reader whose proof states the read", async () => {
		const stated = async (id: string, path: string, accept: string) => {
			const response = await read(`${address(id)}${path}`, as(accept));
			const headers = Object.fromEntries([...response.headers].filter(([name]) => name !== "date"));
			const anonymous = (text: string): string => text.replaceAll(encodeURIComponent(id), "ID").replaceAll(id, "ID");
			return JSON.parse(anonymous(JSON.stringify({ status: response.status, headers: { ...headers, "content-length": undefined }, body: await response.text() })));
		};
		for (const [path, accept] of [
			["", MEDIA_TYPE.jsonld],
			["", MEDIA_TYPE.json],
			["", MEDIA_TYPE.html],
			["/content", "*/*"],
		] as const) {
			const held = await stated(PRIVATE, path, accept);
			expect(held.status).toBe(404);
			expect(held, `${path} as ${accept}`).toEqual(await stated(NEVER_HELD, path, accept));
			expect(held.body).toContain(NO_RECORD_SAID);
		}
		const refused = await (await read(address(PRIVATE), as(MEDIA_TYPE.json))).json();
		const pairing = `${served.origin}${pairingAddress("/pair")}`;
		expect(refused).toEqual({ error: NO_RECORD_SAID, verdict: VERDICT.refuted, remedy: { do: "sign-in", at: pairing } });
		const page = await pageAt(address(PRIVATE));
		expect(page.body.textContent).toContain(PHRASE.signIn.said);
		expect(linksFrom(address(PRIVATE), page), "the page links the pairing page and the app from below the records' path").toEqual([
			pairing,
			`${served.origin}/app${opens(PRIVATE)}`,
		]);

		const signed = await readSigned(address(PRIVATE), as(MEDIA_TYPE.jsonld));
		expect([signed.status, signed.headers.get("cache-control")]).toEqual([200, CACHED.unkept]);
		expect(await signed.text()).toContain(`letter ${PRIVATE}`);
		expect((await readSigned(`${address(PRIVATE)}/content`)).status).toBe(200);
	});

	it("responds to an undeclared type and to a type in another case as to a record it doesn't hold", async () => {
		for (const at of [`${served.origin}${RECORDS_PATH}nothing/${PLAIN}`, address(PLAIN).replace("/letter/", "/Letter/")]) {
			const response = await read(at, as(MEDIA_TYPE.json));
			expect([response.status, ((await response.json()) as { error: string }).error], at).toEqual([404, NO_RECORD_SAID]);
		}
	});

	it("refuses a request that accepts no format of the record, naming those it serves, whether the record is held or not", async () => {
		const formats = [MEDIA_TYPE.jsonld, MEDIA_TYPE.html, MEDIA_TYPE.json];
		for (const id of [PLAIN, PRIVATE, NEVER_HELD]) {
			const response = await read(address(id), as("image/png"));
			expect([response.status, await response.json()], id).toEqual([406, notServedAsRefusal("image/png", formats)]);
		}
	});

	it("tags an unrestricted record read without a proof, returns 304 for its present tag, and sends a HEAD request its headers alone", async () => {
		const whole = await read(address(PLAIN), as(MEDIA_TYPE.jsonld));
		expect(whole.headers.get("cache-control")).toBe(CACHED.revalidated);
		expect((await read(address(DISCLOSED), as(MEDIA_TYPE.jsonld))).headers.get("cache-control"), "a disclosed record, which everyone reads").toBe(CACHED.revalidated);
		const etag = String(whole.headers.get("etag"));
		const unchanged = await read(address(PLAIN), { ...as(MEDIA_TYPE.jsonld), "if-none-match": etag });
		expect([unchanged.status, await unchanged.text()]).toEqual([304, ""]);
		const head = await read(address(PLAIN), as(MEDIA_TYPE.jsonld), "HEAD");
		expect([head.status, head.headers.get("etag"), head.headers.get("link"), await head.text()]).toEqual([200, etag, whole.headers.get("link"), ""]);
		const signed = await readSigned(address(PLAIN), as(MEDIA_TYPE.jsonld));
		expect(signed.headers.get("cache-control"), "a signed request's response is its signer's own").toBe(CACHED.unkept);
	});

	it("writes the record into its page as HTML that states each field as text, links the records it reaches, and opens the page at the record", async () => {
		const id = itemAt(IDS_WITH_DELIMITERS, 0);
		const record = (await pageAt(address(id))).getElementById(SERVED_RECORD_ID);
		expect(record?.querySelector("h1")?.textContent).toBe(`letter ${id}`);
		expect(linksFrom(address(id), record?.querySelector("dl"))).toContain(address(PLAIN));
		const stated = (await pageAt(address(PLAIN))).getElementById(SERVED_RECORD_ID);
		expect(stated?.textContent, "the field's text is shown").toContain(HOSTILE);
		expect(stated?.querySelector("script, img"), "and none of it is markup").toBeNull();
		expect(linksFrom(address(PLAIN), stated?.querySelector("dl"))).toContain("https://example.org/a?b=1&c=2");
		const opened = [...(stated?.querySelectorAll("p a") ?? [])].find(({ textContent }) => textContent === FILE_SAID);
		expect(new URL(String(opened?.getAttribute("href")), address(PLAIN)).href, "the page links the file the record holds").toBe(contentAddressOf(address(PLAIN)));
		const opening = HydrationSchema.parse(JSON.parse(String((await pageAt(address(PLAIN))).getElementById(HYDRATION_ID)?.textContent)));
		expect(opening).toMatchObject({ named: { hash: opens(PLAIN) } });
	});

	it("shows a file a browser draws in place, and sends one a browser would run as a file to save", async () => {
		const picture = await read(`${address(PICTURE)}/content`);
		expect([picture.headers.get("content-type"), picture.headers.get("content-disposition"), await picture.text()]).toEqual([
			MEDIA_TYPE.png,
			`inline; filename*=UTF-8''${encodeURIComponent("a “picture”.png")}`,
			"png bytes",
		]);
		const script = await read(`${address(SCRIPT)}/content`);
		expect([script.headers.get("content-disposition"), script.headers.get("x-content-type-options")]).toEqual([`attachment; filename*=UTF-8''${SCRIPT}`, "nosniff"]);
		const etag = String(picture.headers.get("etag"));
		expect((await read(`${address(PICTURE)}/content`, { "if-none-match": etag })).status).toBe(304);
	});

	it("doesn't call a content link whose step isn't a read, and says the server failed without its reason", async () => {
		const response = await read(`${address(PLAIN, WRITES_ON_OPENING)}/content`);
		expect([response.status, await response.json()]).toEqual([500, { error: READ_FAILED_SAID, remedy: READ_LOG, verdict: VERDICT.unknown }]);
		const letters = runSteppers(served.world).find((stepper) => stepper instanceof LettersStepper);
		expect(letters?.opened).toBe(0);
	});

	describe("of a source file", () => {
		const SOURCE = { package: "@haibun/core", path: "modules/core/src/steps/haibun-stepper.ts" };
		const sourceAt = (source = SOURCE) => sourceAddress(recordsAt(served.origin), source);

		it("serves the text of a file a loaded step's declaration links to a reader whose proof states a confidential read", async () => {
			const linked = served.world.runtime.declaredSources?.step(runRegistry(served.world).named(SHOW_SOURCE_METHOD).descriptor);
			const response = await readSigned(String(linked?.href));
			expect([response.status, response.headers.get("content-type"), response.headers.get("cache-control")]).toEqual([200, MEDIA_TYPE.plain, CACHED.unkept]);
			const line = (await response.text()).split("\n")[Number(linked?.line) - 1];
			expect(line, "the line the link names").toContain("showSource: {");
		});

		it("writes the file into its page, each line under the id its fragment names, and opens the page at the file", async () => {
			const page = new DOMParser().parseFromString(await (await readSigned(sourceAt(), as(MEDIA_TYPE.html))).text(), "text/html");
			expect(page.getElementById(SERVED_RECORD_ID)?.querySelector("#L1")?.textContent).toBe((await (await readSigned(sourceAt(), as(MEDIA_TYPE.plain))).text()).split("\n")[0]);
			const opening = HydrationSchema.parse(JSON.parse(String(page.getElementById(HYDRATION_ID)?.textContent)));
			expect(opening.named?.hash).toBe(paneHref({ paneType: "source", ...SOURCE }));
		});

		it("serves a source to a reader without a proof where the instance states that its sources are unrestricted, and no config even then", async () => {
			const open = await servingInstance({
				steppers: [Haibun, ShuStepper],
				options: { [getStepperOptionName(Haibun, SOURCES_LEVEL)]: Access.unrestricted },
				lines: ['serve shu app at "/app"'],
			});
			try {
				const [source, config] = [SOURCE.path, "package.json"].map((path) => read(sourceAddress(recordsAt(open.origin), { ...SOURCE, path }), as(MEDIA_TYPE.plain)));
				expect([(await source)?.status, (await (await source)?.text())?.includes("showSource: {"), (await config)?.status]).toEqual([200, true, 404]);
			} finally {
				await open.stop();
			}
		}, 60_000);

		it("responds to a reader without a proof, and to a file no declaration links, as to no source", async () => {
			const unlinked = ["package.json", ".env", "../sibling/.env", "modules/core/src/steps/../../package.json", "/etc/hostname"].map((path) => sourceAt({ ...SOURCE, path }));
			const responses = [await read(sourceAt(), as(MEDIA_TYPE.plain)), ...(await Promise.all(unlinked.map((at) => readSigned(at, as(MEDIA_TYPE.plain)))))];
			for (const response of responses) {
				expect(response.status, response.url).toBe(404);
				expect(await response.json(), response.url).toMatchObject({ error: NO_SOURCE_SAID });
			}
		});
	});
});
