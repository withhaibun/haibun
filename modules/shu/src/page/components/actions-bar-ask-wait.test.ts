// @vitest-environment jsdom
/** The actions bar states what it waits for as soon as a reader chooses the ask mode, while the code of the Ask view is still under way. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { nextTask, serveThePage, setupShuTest } from "../../test/setup.js";
import { CHAT_STEP, chatDispatch } from "../ask/components/chat-pane.test-fake.js";
import { ShuActionsBar } from "./shu-actions-bar.js";
import { ShuColumnPane } from "./shu-column-pane.js";

vi.mock("../ask/components/shu-ask.js", () => new Promise(() => undefined));

let teardown: () => void;
beforeEach(() => {
	teardown = setupShuTest({ dispatch: chatDispatch(() => ({}), { steps: [CHAT_STEP.ask] }) }).teardown;
	serveThePage();
});
afterEach(() => teardown());

it("states the wait for the Ask view at once, and keeps the mode control beside it", async () => {
	const pane = new ShuColumnPane();
	pane.dataset.columnKey = SHU_TAG.ACTIONS_BAR;
	pane.setDocked(true);
	document.body.append(pane);
	const bar = new ShuActionsBar();
	pane.append(bar);
	await pane.updateComplete;
	pane.open();
	await nextTask();
	await bar.updateComplete;
	const select = () => bar.renderRoot.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["mode-select"]));
	expect(bar.renderRoot.querySelector(SHU_TAG.WAITING)).toBeNull();
	const mode = select();
	if (mode === null) throw new Error("the open bar shows no mode control");
	mode.value = "ask";
	mode.dispatchEvent(new Event("change"));
	await bar.updateComplete;
	expect(bar.renderRoot.querySelector(SHU_TAG.WAITING)?.textContent).toContain("Ask view");
	expect(select()?.value).toBe("ask");
});
