// @vitest-environment jsdom
/**
 * The models the ask pane offers follow actuality: a pane opened before actuality had models reports it doesn't have one, and offers
 * the ones actuality records after, as discovery writes them.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { CONVERSATION_MODEL_CLASS } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { buildConcernCatalog, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { CHAT_STEP, CONVERSE_LINKS, captureViewDrawer, chatDispatch } from "./chat-pane.test-fake.js";
import type { TDriven } from "../../../test/driven-ask.js";
import { mounted, persistedTypeDefinition, refusalsIn, setupShuTest, type TShuTestHandle, movedPageClock, type TManualClock } from "../../../test/setup.js";
import { endPage } from "../../adapters/page-held.js";
import "../../components/shu-combobox.js";
import { DISCOVERY_NO_RESPONSE, NO_MODELS_SAID, ShuAsk } from "./shu-ask.js";
import { SHU_ATTR, SHU_TAG } from "../../../domains/elements.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

/** The models actuality holds, which a read of the catalog lists. */
let models: Array<{ id: string; displayName: string }> = [];
/** What actuality refuses a read of the catalog with, where a case has it refuse one. */
let refusedRead: string | undefined;
/** The type actuality's models are grouped under, and the records of it discovery wrote. */
const PROVIDER = "ModelProvider";
let providers: Array<{ id: string; answered: boolean; models: number; why?: string }> = [];
/** The type whose records are actuality's models, each grouped under the provider that serves it. */
const MODELS = "AskingModel";
const GROUPED = LinkRelations.CONTEXT.rel;
const MODELS_BY_PROVIDER = buildConcernCatalog(
	mapDefinitionsToDomains(
		[
			persistedTypeDefinition(MODELS, { edges: { provider: { range: PROVIDER, rel: GROUPED } }, subClassOf: CONVERSATION_MODEL_CLASS, links: CONVERSE_LINKS }),
			persistedTypeDefinition(PROVIDER),
		],
		resolveOrigin,
	),
	[],
);

let t: TShuTestHandle;
let drawer: ReturnType<typeof captureViewDrawer>;
let time: TManualClock;
beforeEach(() => {
	refusedRead = undefined;
	endPage();
	time = movedPageClock();
	drawer = captureViewDrawer();
	const listing = (vertices: unknown[]) => ({ vertices, ...counted(vertices.length) });
	// The read of a type returns the records of the type its query names: the models, or their providers.
	const ofType = (params: Record<string, unknown>) => ((params.query as { label?: string } | undefined)?.label === MODELS ? models : providers);
	const respond = (step: string, params: Record<string, unknown>) => {
		if (step === CHAT_STEP.catalog && refusedRead !== undefined) throw new Error(refusedRead);
		return step === CHAT_STEP.catalog ? listing(ofType(params)) : step === CHAT_STEP.sessions ? { sessions: [], ...counted(0) } : {};
	};
	t = setupShuTest({ dispatch: chatDispatch(respond, { concerns: MODELS_BY_PROVIDER }) });
});
afterEach(() => {
	drawer.dispose();
	t.teardown();
});

const MODEL = { id: "openai:a-model", displayName: "a model" };

describe("the models the ask pane offers", () => {
	it("show why they weren't read where actuality refuses the read", async () => {
		refusedRead = "the store is unreachable";
		const pane = new ShuAsk() as unknown as TDriven;
		pane.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		await mounted(pane);
		await time.idle();
		await pane.updateComplete;
		expect(refusalsIn(drawer.root)).toMatchObject([{ error: expect.stringContaining(refusedRead) }]);
		expect(drawer.root.querySelector(targetSelector(SHU_TARGETS["no-models"])), "a refused read doesn't state that actuality has no model").toBeNull();
	});

	it("don't include a model where actuality doesn't have one, and are the ones actuality records after the pane opened", async () => {
		const pane = new ShuAsk() as unknown as TDriven;
		pane.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		document.body.appendChild(pane);
		await time.idle();
		await pane.updateComplete;
		expect(drawer.root.querySelector(targetSelector(SHU_TARGETS["no-models"]))?.textContent).toBe(NO_MODELS_SAID);
		expect(drawer.root.querySelector(".model-select")).toBeNull();

		models = [MODEL];
		t.emit(
			quadObservation(`${MODEL.id}.q`, 1, [{ accessLevel: Access.private, subject: MODEL.id, predicate: "name", object: MODEL.displayName, namedGraph: MODELS, timestamp: 1 }]),
		);
		await time.idle();
		await pane.updateComplete;
		expect(drawer.root.querySelector(targetSelector(SHU_TARGETS["no-models"]))).toBeNull();
		expect(drawer.root.querySelector(".model-select"), "the model actuality recorded is offered").not.toBeNull();
	});
});

describe("the providers the ask pane lists", () => {
	it("names each provider that doesn't have a model registered in actuality, linked to its record, with why", async () => {
		models = [MODEL];
		providers = [
			{ id: "openai", answered: true, models: 1 },
			{ id: "gemini", answered: false, models: 0, why: "it refused the key" },
		];
		const pane = new ShuAsk() as unknown as TDriven;
		pane.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		document.body.appendChild(pane);
		await time.idle();
		await pane.updateComplete;
		const listed = drawer.root.querySelector(targetSelector(SHU_TARGETS["providers-without"]));
		expect(listed?.textContent).toContain(`${DISCOVERY_NO_RESPONSE}: it refused the key`);
		expect(JSON.parse(listed?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "{}")).toEqual({ persistedAs: PROVIDER, id: "gemini" });
	});
});
