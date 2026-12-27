// @vitest-environment jsdom
/**
 * A record's view states the source of a party that a source states beside the party's name, and none beside a party that the record's writer or a signature states, by the maker its type declares.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { MAKER, PROPERTY_HOLDS } from "@haibun/core/lib/domains/domain-topology.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { buildConcernCatalog, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { rpcAnswer } from "@haibun/core/lib/test/rpc-answer.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { mounted, persistedTypeDefinition, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { ShuEntityColumn } from "./shu-entity-column.js";

const [LETTER, PARTY, ARCHIVE] = ["Letter", "Party", "Archive"];
const [SENDER, SIGNER, DERIVED] = [LinkRelations.AUTHOR.rel, LinkRelations.AGENT.rel, LinkRelations.WAS_DERIVED_FROM.rel];
const HOST = "host";
const types = [
	persistedTypeDefinition(LETTER, {
		properties: { [HOST]: { rel: LinkRelations.ORGANIZER.rel, holds: PROPERTY_HOLDS.address, maker: MAKER.source } },
		edges: {
			[SENDER]: { rel: SENDER, range: PARTY, reference: true, maker: MAKER.source },
			[SIGNER]: { rel: SIGNER, range: PARTY, reference: true, maker: MAKER.writer },
			[DERIVED]: { rel: DERIVED, range: ARCHIVE, reference: true },
		},
	}),
	persistedTypeDefinition(PARTY),
	persistedTypeDefinition(ARCHIVE),
];
const STEPS = stepsShown([{ ...stepNames("GraphStepper", RECORD_READ), pattern: "get {label} {id}" }], {}, buildConcernCatalog(mapDefinitionsToDomains(types, resolveOrigin), []));
const target = (label: string, id: string) => ({ "@id": recordIri(label, id), "@type": label, id, name: id });
const PARTIES = [
	{ type: SENDER, direction: "out", target: target(PARTY, "ana") },
	{ type: SIGNER, direction: "out", target: target(PARTY, "ben") },
];
const read = (edges: object[]) => ({
	vertex: { ...target(LETTER, "letter-1"), [HOST]: "mailto:host@example.com" },
	edges,
	incomingCount: counted(0),
	stale: { invalidation: null },
	corrected: { correction: null },
	modelDerived: { verdict: VERDICT.refuted },
	taskStates: { tasks: [] },
});

describe("the source of a party, in a record's view", () => {
	let page: TShuTestHandle;
	let edges: object[] = [];
	beforeEach(() => {
		page = setupShuTest({
			site: (method) => rpcAnswer(method === SHOW_STEP_DEFINITIONS_METHOD ? STEPS : method.endsWith(`-${RECORD_READ}`) ? read(edges) : { verdict: VERDICT.proved }, 200),
		});
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
	});
	afterEach(() => {
		endPage();
		page.teardown();
	});
	/** Returns what the view shows beside each party that shows a source, as text. */
	const sourcesShown = async (): Promise<string[]> => {
		const column = await mounted(new ShuEntityColumn());
		await column.open("letter-1", LETTER);
		await column.updateComplete;
		const marks = [...column.renderRoot.querySelectorAll(concernSelector(pageConcern("party-source")))];
		return marks.map((mark) => (mark.parentElement?.textContent ?? "").replace(/\s+/g, " ").trim());
	};

	it("is shown beside each party that a source states, and not beside one that the writer states", async () => {
		edges = [...PARTIES, { type: DERIVED, direction: "out", target: target(ARCHIVE, "box-7") }];
		expect((await sourcesShown()).sort()).toEqual(["ana stated in box-7", "mailto:host@example.com stated in box-7"]);
	});

	it("isn't shown where the record names nothing it was derived from", async () => {
		edges = PARTIES;
		expect(await sourcesShown()).toEqual([]);
	});
});
