// @vitest-environment jsdom
/** The one control a view draws for a step: what it says, its lock, and its press, as a button and as a form's submit button. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { html, render } from "lit";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import type { TColumnPane } from "../controllers/column-pane-context.js";
import { OfferedStep } from "../controllers/pane-access-controller.js";
import { lockedStepTitle, stepControl } from "./step-control.js";

const WRITES = ActionSchema.parse("Notes:write");
const [TITLE, NAME] = ["Writes the note", "write note 1"];

describe("the control of a step", () => {
	const [open, act] = [vi.fn(), vi.fn()];
	const pane = { access: { open } } as unknown as TColumnPane;
	const offered = (lacks?: typeof WRITES) => new OfferedStep("Notes-write", true, lacks, () => pane);
	const root = document.body.appendChild(document.createElement("div"));
	const drawn = (step: OfferedStep | undefined) => {
		render(html`<button type="button" ${stepControl(step, { title: TITLE, name: NAME }, act)}>write</button>`, root);
		return root.querySelector("button") as HTMLButtonElement;
	};
	const said = (button: HTMLButtonElement) => [button.title, button.getAttribute("aria-label"), button.querySelector(".lock-mark") !== null];
	beforeEach(() => vi.clearAllMocks());

	it("says what a press does, and shows the lock and the action in its title and its name while the page lacks one", () => {
		expect(said(drawn(offered()))).toEqual([TITLE, NAME, false]);
		expect(said(drawn(offered(WRITES)))).toEqual([lockedStepTitle(TITLE, WRITES), lockedStepTitle(NAME, WRITES), true]);
		expect(said(drawn(offered()))).toEqual([TITLE, NAME, false]);
	});

	it("performs the press, or opens the pane's access where the page lacks an action, by what it was last drawn with", () => {
		drawn(undefined).click();
		drawn(offered()).click();
		expect([act.mock.calls.length, open.mock.calls.length]).toEqual([2, 0]);
		drawn(offered(WRITES)).click();
		expect([act.mock.calls.length, open.mock.calls.length]).toEqual([2, 1]);
	});

	it("takes the press of a submit button from its form, which Enter in an input sends too, and keeps the page", () => {
		const place = document.body.appendChild(document.createElement("div"));
		render(html`<form><input name="text" /><button type="submit" ${stepControl(offered(), { title: TITLE }, act)}>write</button></form>`, place);
		const submitted = new Event("submit", { cancelable: true });
		place.querySelector("form")?.dispatchEvent(submitted);
		expect([act.mock.calls.length, submitted.defaultPrevented]).toEqual([1, true]);
	});
});
