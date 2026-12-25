// @vitest-environment jsdom
/** A badge offers its Discuss control only where actuality offers the step that sends a turn, and a view that drew the badge before the page
 *  read actuality's steps draws the control once they arrive. */
import { render } from "lit";
import { REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { SHU_EVENT } from "../../domains/elements.js";
import type { TStepChoice } from "../../domains/schemas.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BADGE_STATE, stepDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { declaringSteps, setupShuTest, stepsShown, type TShuTestHandle, mounted } from "../../test/setup.js";
import { ASKING } from "../ask/components/chat-pane.test-fake.js";
import { endPage } from "../adapters/page-held.js";
import { getAvailableSteps } from "../controllers/registry-controller.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { stateBadgeTpl } from "./state-badge.js";

const CONCERN = { concern: SHU_CONCERNS["entity-claim-status"] };
const DISCUSS = targetSelector(SHU_TARGETS["state-badge-discuss"](CONCERN.concern));

class ABadgeHolder extends ShuElement<typeof EmptyStateSchema> {
	constructor() {
		super(EmptyStateSchema);
	}
	summarizeForContext(): TLinkedData | null {
		return null;
	}
	render() {
		return stateBadgeTpl({ badge: { state: BADGE_STATE.proved, derivation: stepDerivation("seq-1") }, concern: CONCERN, sentence: "the claim holds", about: null });
	}
}
customElements.define("a-badge-holder", ABadgeHolder);

describe("a state badge's Discuss control", () => {
	let handle: TShuTestHandle;
	let offering: boolean;
	beforeEach(() => {
		endPage();
		handle = setupShuTest({ dispatch: declaringSteps(() => (offering ? stepsShown(ASKING.steps, ASKING.domains, ASKING.concerns) : stepsShown([]))) });
	});
	afterEach(() => handle.teardown());

	const holder = (): Promise<ABadgeHolder> => mounted(new ABadgeHolder());

	it("isn't shown where actuality offers no ask step", async () => {
		offering = false;
		await getAvailableSteps();
		const el = await holder();
		expect(el.shadowRoot?.querySelector(DISCUSS)).toBeNull();
		expect(el.shadowRoot?.querySelector(".badge")).not.toBeNull();
	});

	it("is shown where actuality offers one", async () => {
		offering = true;
		await getAvailableSteps();
		expect((await holder()).shadowRoot?.querySelector(DISCUSS)).not.toBeNull();
	});

	it("is shown on a badge drawn before the page read the steps, once it reads them", async () => {
		offering = true;
		const el = await holder();
		expect(el.shadowRoot?.querySelector(DISCUSS), "before the first read").toBeNull();
		await getAvailableSteps();
		await el.updateComplete;
		expect(el.shadowRoot?.querySelector(DISCUSS)).not.toBeNull();
	});
});

it("opens the form of the call a badge derives from with the values the call states", () => {
	const data = { id: "door" };
	const chosen: TStepChoice[] = [];
	const at = document.body.appendChild(document.createElement("div"));
	at.addEventListener(SHU_EVENT.STEP_CHOOSE, (e) => chosen.push((e as CustomEvent<TStepChoice>).detail));
	const derivation = { do: REMEDY.call, step: "GraphStepper-upsert", params: { label: "Note", data } } as const;
	render(stateBadgeTpl({ badge: { state: BADGE_STATE.unknown, derivation }, concern: CONCERN, sentence: "the claim is unknown", about: null }), at);
	at.querySelector<HTMLElement>(".badge")?.click();
	expect(chosen).toEqual([{ method: derivation.step, args: { label: "Note" }, values: { data: JSON.stringify(data) } }]);
	at.remove();
});
