// @vitest-environment jsdom
/**
 * A proof's assumption that states a value of a record links to the passage of the record's source that quotes the value, named
 * by where the passage is and the step that extracted it, which opens the source with the passage selected.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FRAME_KIND } from "@haibun/core/lib/records/domains/axioms.js";
import { EVIDENCE_EDGE, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../../test/setup.js";
import { catalogOf } from "../../../test/catalog-fixture.js";
import { LITERAL_SHOWN_MAX } from "../derivations/source-lines.js";
import { EXTRACTING_STEP, QUOTE, QUOTED_TASK_SPEC, quotedTaskEntity } from "../../../test/quoted-task.js";
import { endPage } from "../../adapters/page-held.js";
import { getPropertyDefinition, relationOfPredicate } from "../../controllers/catalog-controller.js";
import { getAvailableSteps } from "../../controllers/registry-controller.js";
import { RPC_METHOD, SHU_TAG } from "../../../domains/elements.js";
import { NO_AXIOMS_SHOWN } from "./shu-graph-source.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import type { TRefusal } from "@haibun/logic/domains/readings.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

/** The action the refused reading names. */
const TASK_READ = "Task:read";

/** The step whose proof the pane reads. */
const PROVED_STEP = "1795000000000-1.0.2";
/** The proof's one assumption: the Task t1's title, as the step's check read it. */
const ASSUMPTION = "assumption 1";
const ASSUMED_TITLE = `t1 title "${QUOTE.exact}"`;
const DERIVATION = {
	text: ASSUMED_TITLE,
	summary: { classes: 0, properties: 0, individuals: 1 },
	frames: [
		{
			name: ASSUMPTION,
			kind: FRAME_KIND.individual,
			manchester: `Individual: t1 Facts: title "${QUOTE.exact}"`,
			dl: ASSUMED_TITLE,
			statement: `assumption: ${ASSUMED_TITLE}`,
			assertedBy: { persistedAs: SEQ_PATH_LABEL, id: PROVED_STEP },
			fact: { of: { persistedAs: "Task", id: "t1" }, value: QUOTE.exact },
			nodes: ["t1"],
			edges: [],
		},
	],
};

/** Why the assumption's claim doesn't hold, as `not that` returns it: the caller doesn't hold the read of the Task it names. */
const REFUSED: TRefusal = { cause: REFUSAL_CAUSE.lacksAction, action: TASK_READ, remedy: requestRemedy(TASK_READ), seqPath: "0.1" };

describe("shu-graph-source passages", () => {
	let handle: TShuTestHandle;
	const concerns = catalogOf({ ...QUOTED_TASK_SPEC, rels: { Task: { [EVIDENCE_EDGE.rel]: EVIDENCE_EDGE.rel } }, ui: { [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } } });
	const evaluated = { verdict: VERDICT.refuted, refused: REFUSED };
	beforeEach(() => {
		endPage();
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: quotedTaskEntity, derivation: () => DERIVATION, evaluated, concerns }) });
	});
	afterEach(() => handle.teardown());

	it("links an assumption that states a record's value to the passage that quotes it, named by where it is quoted and the step that extracted it", async () => {
		// A why opens the pane once the page has read actuality's steps.
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = { step: PROVED_STEP };
		const link = await vi.waitFor(() => {
			const found = pane.shadowRoot?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["graph-source-passage"]));
			if (found === null || found === undefined) throw new Error("the assumption's passage isn't linked yet");
			return found;
		});
		expect(link.closest("li")?.getAttribute("data-name"), "the link is on the assumption's line").toBe(ASSUMPTION);
		expect(link.closest("li")?.dataset.concernKey, "and the line carries its frame's page target").toBe(ASSUMPTION);
		expect(link.getAttribute("aria-label")).toBe(`the value ${ASSUMPTION} states as Body b1 quotes it, which step ${EXTRACTING_STEP} extracted`);
		expect(decodeURIComponent(decodeURIComponent(link.getAttribute("href") ?? "")), "the link opens the Body at the passage, as a text fragment states it").toContain(
			`e:Body:b1:~:text=${QUOTE.prefix}-,${QUOTE.exact},-${QUOTE.suffix}`,
		);
		pane.remove();
	});

	it("reads the derivation of a test requirement's verdict it is given, and shows its frames", async () => {
		const requirement = { persistedAs: "Action", id: "hang" };
		const read = vi.fn(() => DERIVATION);
		handle.teardown();
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: quotedTaskEntity, derivation: read, evaluated, concerns }) });
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = { requirement };
		await vi.waitFor(() => expect(pane.shadowRoot?.querySelector(`li[data-name="${ASSUMPTION}"]`)).not.toBeNull());
		expect(read).toHaveBeenCalledWith({ requirement });
		pane.remove();
	});

	it("links the chosen graph edge to its vocabulary relation and declaring type", async () => {
		await getAvailableSteps();
		const relation = relationOfPredicate(EVIDENCE_EDGE.rel, "Task");
		const definition = getPropertyDefinition(relation);
		if (definition === undefined) throw new Error(`the test catalog doesn't declare ${relation}`);
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = { ...DERIVATION, selection: { key: "t1-evidence-sr1", predicate: EVIDENCE_EDGE.rel, declaredBy: "Task" } };
		const declaration = await vi.waitFor(() => {
			const found = pane.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["graph-source-edge-declaration"]));
			if (found === null || found === undefined) throw new Error("the selected edge's declaration isn't shown yet");
			return found;
		});
		expect(declaration.querySelector(targetSelector(SHU_TARGETS["graph-source-edge-relation"]))?.getAttribute("href")).toBe(definition.iri);
		expect(JSON.parse(declaration.querySelector(targetSelector(SHU_TARGETS["graph-source-edge-type"]))?.getAttribute("linkTarget") ?? "{}")).toEqual({ domain: "Task" });
		pane.remove();
	});

	it("declares its lines as column items, chooses a line the keys reach, and lets a chosen line go by Escape before the strip takes it", async () => {
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown>; items(): readonly HTMLElement[] };
		pane.products = DERIVATION;
		const line = await vi.waitFor(() => {
			const [found] = pane.items();
			if (found === undefined) throw new Error("the line isn't drawn yet");
			return found;
		});
		expect(line.tabIndex, "a line is reached through the column's one tab stop").toBe(-1);
		line.focus();
		await vi.waitFor(() => expect(pane.items()[0]?.getAttribute("aria-current")).toBe("true"));
		const escapeKey = () => new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true });
		const letGo = escapeKey();
		pane.items()[0]?.dispatchEvent(letGo);
		expect(letGo.defaultPrevented, "Escape lets the chosen line go").toBe(true);
		await vi.waitFor(() => expect(pane.items()[0]?.getAttribute("aria-current")).toBe("false"));
		const passed = escapeKey();
		pane.items()[0]?.dispatchEvent(passed);
		expect(passed.defaultPrevented, "where a line isn't chosen, Escape stays with the strip").toBe(false);
		pane.remove();
	});

	it("keeps a refuted claim's reason open through evaluating it again", async () => {
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = DERIVATION;
		const find = (id: string) => pane.shadowRoot?.querySelector<HTMLElement>(targetSelector(id)) ?? undefined;
		const shown = (id: string) =>
			vi.waitFor(() => {
				const found = find(id);
				if (found === undefined) throw new Error(`${id} isn't shown yet`);
				return found;
			});
		(await shown(SHU_TARGETS["graph-source-evaluate"])).click();
		const reason = (await shown(SHU_TARGETS["graph-source-reason"])) as HTMLDetailsElement;
		expect(reason.open, "the reason starts closed").toBe(false);
		reason.querySelector("summary")?.click();
		await vi.waitFor(() => expect(find(SHU_TARGETS["graph-source-reason"])?.hasAttribute("open")).toBe(true));
		// The same axioms given again clear each verdict, and evaluating the claim again shows its reason as the reader left it.
		pane.products = DERIVATION;
		(await shown(SHU_TARGETS["graph-source-evaluate"])).click();
		expect(((await shown(SHU_TARGETS["graph-source-reason"])) as HTMLDetailsElement).open).toBe(true);
		pane.remove();
	});

	it("leaves a line without a verdict where the evaluation under way was of another derivation's line of the same name", async () => {
		handle.teardown();
		endPage();
		const held = Promise.withResolvers<void>();
		const answer = makeEntityDispatch({ entity: quotedTaskEntity, derivation: () => DERIVATION, evaluated, concerns });
		const ended = vi.fn();
		handle = setupShuTest({
			dispatch: async (method, params, link) => {
				if (method !== RPC_METHOD.NOT_THAT) return answer(method, params, link);
				await held.promise;
				setTimeout(ended);
				return answer(method, params, link);
			},
		});
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		const evaluate = () => pane.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["graph-source-evaluate"]));
		pane.products = DERIVATION;
		await vi.waitFor(() => expect(evaluate()).toBeTruthy());
		evaluate()?.click();
		await vi.waitFor(() => expect(evaluate()).toBeNull());
		pane.products = { ...DERIVATION, text: "another derivation" };
		held.resolve();
		await vi.waitFor(() => expect(ended).toHaveBeenCalled());
		await vi.waitFor(() => expect(evaluate()).toBeTruthy());
		expect(pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-source-verdict"]))).toBeNull();
		pane.remove();
	});

	it("offers evaluate only where actuality holds the steps that evaluate a claim", async () => {
		handle.teardown();
		endPage();
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: quotedTaskEntity, derivation: () => DERIVATION, concerns }) });
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = DERIVATION;
		await vi.waitFor(() => expect(pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-source-line"](ASSUMPTION)))).not.toBeNull());
		expect(pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-source-evaluate"]))).toBeNull();
		pane.remove();
	});

	it("states a literal longer than a line shows as a reference to the record that holds it", async () => {
		await getAvailableSteps();
		const long = "x".repeat(LITERAL_SHOWN_MAX + 1);
		const [frame] = DERIVATION.frames;
		if (frame === undefined) throw new Error("the derivation holds a frame");
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = { ...DERIVATION, frames: [{ ...frame, manchester: `${frame.manchester}, stepText ${JSON.stringify(long)}` }] };
		const ref = await vi.waitFor(() => {
			const found = pane.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["graph-source-long-literal"]));
			if (found === null || found === undefined) throw new Error("the long literal isn't shown yet");
			return found;
		});
		expect(JSON.parse(ref.getAttribute("linkTarget") ?? "{}")).toEqual(frame.assertedBy);
		expect(ref.getAttribute("text")).toBe(`${long.slice(0, LITERAL_SHOWN_MAX)}…`);
		pane.remove();
	});

	it("states that an empty pane doesn't hold axioms and links the step that reads a view's axioms into it", async () => {
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement;
		const step = await vi.waitFor(() => {
			const found = pane.shadowRoot?.querySelector<HTMLElement>(`${SHU_TAG.REF}[kind='step']`);
			if (found === null || found === undefined) throw new Error("the empty pane doesn't link a step yet");
			return found;
		});
		expect(JSON.parse(step.getAttribute("linkTarget") ?? "{}")).toEqual({ method: RPC_METHOD.SHOW_AXIOMS });
		expect(pane.shadowRoot?.textContent).toContain(NO_AXIOMS_SHOWN);
		pane.remove();
	});
});
