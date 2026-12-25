// @vitest-environment jsdom
/** An individual that other records point at links to them, with how many there are: "or more" where the site's count
 *  stopped at its ceiling, since a stopped count is a floor. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildConcernCatalog, countedTo } from "@haibun/core/lib/domains/hypermedia.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { setupShuTest, makeEntityDispatch, persistedTypeDefinition, refusalsIn, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { SEQ_PATH_EDGE } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { WRITER_DEFINITIONS } from "@haibun/core/lib/test/declared-types.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { LinkRelations, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { edgePathKey, SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { recordOf } from "../controllers/record-controller.js";
import "./shu-column-pane.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";

const CEILING = 3;
/** The types the site declares: the record's, and the step that wrote it with the principal who performed the step. */
const CONCERNS = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Task"), ...WRITER_DEFINITIONS], resolveOrigin), []);

describe("shu-entity-column what links here", () => {
	let handle: TShuTestHandle;
	/** The edges the site returns with the record. */
	let written: { type: string; direction: string; target: Record<string, unknown> }[];
	beforeEach(() => {
		written = [];
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		handle = setupShuTest({
			dispatch: makeEntityDispatch({
				concerns: CONCERNS,
				entity: () => ({
					vertex: { "@id": recordIri("Task", "t1"), title: "a task" },
					edges: written,
					incomingCount: countedTo(CEILING, CEILING),
					stale: { invalidation: null },
					corrected: { correction: null },
					modelDerived: { verdict: VERDICT.refuted },
					taskStates: { tasks: [] },
				}),
			}),
		});
	});
	afterEach(() => handle.teardown());

	it("links to the records pointing at an individual, stating a count that stopped at its ceiling as a floor", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		await el.updateComplete;
		expect(el.shadowRoot?.querySelector(".links-here-link")?.textContent).toBe(`What links here (${CEILING} or more)`);
		expect(el.shadowRoot?.querySelector(".thread-link"), "a type that doesn't thread its records doesn't offer replies for its incoming links").toBeNull();
	});

	it("links each step that wrote the record in its details, with the principal that performed the step", async () => {
		const wroteIt = (step: string, performer: string) => ({ "@id": recordIri(SEQ_PATH_LABEL, step), "@type": SEQ_PATH_LABEL, [SEQ_PATH_EDGE.performedBy]: performer });
		written = [
			{ type: LinkRelations.WAS_GENERATED_BY.rel, direction: "out", target: wroteIt("1-1.0.1", "did:example:maker") },
			{ type: LinkRelations.WAS_REVISED_BY.rel, direction: "out", target: wroteIt("1-1.0.2", "did:example:editor") },
		];
		const el = document.body.appendChild(new ShuEntityColumn());
		el.toggleAttribute(SHU_ATTR.SHOW_DETAILS, true);
		await el.open("t1", "Task");
		await el.updateComplete;
		expect(refusalsIn(el)).toEqual([]);
		const linked = (edge: string) =>
			[...(el.shadowRoot?.querySelectorAll(`${targetSelector(SHU_TARGETS["entity-provenance"])} ${targetSelector(SHU_TARGETS.edge(edge))}`) ?? [])].map(
				({ textContent }) => textContent,
			);
		expect(linked(LinkRelations.WAS_GENERATED_BY.rel)).toEqual(["1-1.0.1"]);
		expect(linked(LinkRelations.WAS_REVISED_BY.rel)).toEqual(["1-1.0.2"]);
		expect(linked(edgePathKey(LinkRelations.WAS_GENERATED_BY.rel, SEQ_PATH_EDGE.performedBy))).toEqual(["did:example:maker"]);
		expect(linked(edgePathKey(LinkRelations.WAS_REVISED_BY.rel, SEQ_PATH_EDGE.performedBy))).toEqual(["did:example:editor"]);
	});

	it("titles the pane that holds it by its record's title once the record is read", async () => {
		const pane = document.createElement(SHU_TAG.COLUMN_PANE);
		pane.dataset.columnKey = "e:Task:t1";
		const titles: unknown[] = [];
		pane.addEventListener(SHU_EVENT.PANE_RELABEL, (e) => titles.push((e as CustomEvent).detail));
		const el = new ShuEntityColumn();
		pane.appendChild(el);
		document.body.appendChild(pane);
		await el.open("t1", "Task");
		await el.updateComplete;
		expect(titles.at(-1)).toEqual({ label: recordOf({ "@id": recordIri("Task", "t1"), title: "a task" }).titled() });
	});
});
