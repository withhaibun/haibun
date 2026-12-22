/** The haibun namespace read over HTTP from an instance that serves, by a reader without a proof: each term that a served document names is at its address,
 *  as Turtle to a processor and as a page to a browser. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Parser } from "n3";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { CAVEAT_CONTEXT } from "@haibun/core/lib/domains/caveats.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { HAIBUN_NS_PATH, haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { RDF, RDFS, SH } from "@haibun/core/lib/domains/vocabularies.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { NAMESPACE_INDEX_TITLE } from "@haibun/core/lib/records/derivations/namespace-html.js";
import { SHAPE_SUFFIX } from "@haibun/core/lib/records/derivations/shapes.js";
import { ONTOLOGY_NAME } from "@haibun/core/lib/records/domains/namespace.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import { servingInstance, type TServingInstance } from "@haibun/web-server-hono/test/serving-instance.js";
import MonitorStepper from "../monitor-stepper.js";
import ShuStepper from "../shu-stepper.js";
import { CAVEAT_CONTEXT_ROUTE, NO_TERM_SAID } from "./namespace-routes.js";

describe("the haibun namespace of a served instance", () => {
	let served: TServingInstance;
	const read = (name: string, accept: string = "*/*") => fetch(`${served.origin}${HAIBUN_NS_PATH}${name}`, { headers: { accept } });
	const statementsOf = async (response: Response) => new Parser({ format: MEDIA_TYPE.turtle }).parse(await response.text());
	beforeAll(async () => {
		served = await servingInstance({ steppers: [Haibun, ResourcesStepper, LogicStepper, ShuStepper, MonitorStepper, StorageFS], lines: ['serve shu app at "/app"'] });
	}, 60_000);
	afterAll(() => served.stop());

	it("serves a class at its address as Turtle, and as a page to a request that prefers one", async () => {
		const turtle = await read(SEQ_PATH_LABEL);
		expect([turtle.status, turtle.headers.get("content-type")]).toEqual([200, MEDIA_TYPE.turtle]);
		expect(turtle.headers.get("vary")?.split(", ")).toContain("Accept");
		const iri = `${haibunNsForHost(served.origin)}${SEQ_PATH_LABEL}`;
		const stated = await statementsOf(turtle);
		expect(stated.some(({ subject, predicate, object }) => subject.value === iri && predicate.value === RDF.type && object.value === RDFS.Class)).toBe(true);
		const page = await read(SEQ_PATH_LABEL, "text/html,*/*;q=0.8");
		expect(page.headers.get("content-type")).toMatch(MEDIA_TYPE.html);
		expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
		expect(await page.text()).toContain(iri);
	});

	it("serves each term of its namespace that the ontology names, so a processor that follows any of them reads a document", async () => {
		const ns = haibunNsForHost(served.origin);
		const ontology = await statementsOf(await read(ONTOLOGY_NAME));
		const named = new Set(
			ontology
				.flatMap(({ subject, predicate, object }) => [subject, predicate, object])
				.flatMap(({ termType, value }) => (termType === "NamedNode" && value.startsWith(ns) ? [value] : [])),
		);
		expect(named.size).toBeGreaterThan(100);
		const missing = (await Promise.all([...named].map(async (iri) => ((await fetch(iri)).status === 200 ? [] : [iri])))).flat();
		expect(missing).toEqual([]);
	});

	it("serves a type's shape, the index and the context that signed delegations name", async () => {
		const shape = await statementsOf(await read(`${SEQ_PATH_LABEL}${SHAPE_SUFFIX}`));
		expect(shape.some(({ predicate, object }) => predicate.value === RDF.type && object.value === SH.NodeShape)).toBe(true);
		expect(await (await read("", MEDIA_TYPE.html)).text()).toContain(NAMESPACE_INDEX_TITLE);
		const caveats = await fetch(`${served.origin}${CAVEAT_CONTEXT_ROUTE}`);
		expect([caveats.headers.get("content-type"), await caveats.json()]).toEqual([MEDIA_TYPE.jsonld, CAVEAT_CONTEXT]);
	});

	it("refuses a name that isn't a term, and a format it doesn't serve", async () => {
		const absent = await read("Elephant");
		expect([absent.status, await absent.json()]).toEqual([404, { error: NO_TERM_SAID, verdict: VERDICT.refuted }]);
		expect((await read(SEQ_PATH_LABEL, MEDIA_TYPE.calendar)).status).toBe(406);
	});
});
