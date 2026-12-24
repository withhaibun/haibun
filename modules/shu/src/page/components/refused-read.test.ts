// @vitest-environment jsdom
/**
 * A view that reads records shows a refused read through `<shu-refusal>`: the site's cause, and its remedy as a control.
 * Where a read doesn't reach the site, the remedy is a read again (CA4F4) that names the call it re-calls, and pressing it
 * makes the view show what that call returns; the read is the page's own, performed by the load that made it.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { RefusedCall, ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { offeredStep, offeredSteps, unknownGoal } from "../../test/unification-fixture.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { callAgainSaid } from "./shu-refusal.js";
import "./shu-filter-column.js";
import "./shu-type-column.js";
import "./shu-thread-column.js";
import type { ShuFilterColumn } from "./shu-filter-column.js";
import type { ShuTypeColumn } from "./shu-type-column.js";
import type { ShuThreadColumn } from "./shu-thread-column.js";
import type { ShuUnification } from "./shu-unification.js";
import "./shu-unification.js";

/** A read's step, as the show steps step describes it. */
const read = (stepperName: string, stepName: string) => ({
	method: `${stepperName}-${stepName}`,
	stepperName,
	stepName,
	pattern: stepName,
	contract: { read: true as const },
	readsAt: Access.public,
});

/** The steps the views read through, and a catalog that declares the type they read. */
const SHOWN = stepsShown(
	[read("GraphSourceStepper", "graphQuery"), read("GraphStepper", "getRelated"), read("LogicStepper", "showUnification")],
	{},
	catalogOf({ types: ["Email"], rels: { Email: { folder: LinkRelations.CONTEXT.rel } } }),
);
const SIGN_IN = { do: "sign-in", at: "https://example.org/sign-in" } as const;
const [EMAIL, MESSAGE] = ["Email", "m-1"];
/** The actuality the Unification view reads the unification of, and the unification its reader's press reads in. */
const ACTUALITY = "1790000000000-1";
const UNIFICATION = offeredSteps(ACTUALITY, { forward: [offeredStep("S", "s", ["vc"])], goals: [unknownGoal("vc")] });

/** Where a case serves the failed call again, `served` holds that call and what it returns; `failed` holds the call that
 *  failed, which a view's read again re-calls; `answered` counts the calls served. */
let answering = false;
let served: { method: string; answer: unknown } = { method: "", answer: undefined };
let failed = "";
let answered = 0;

/** A page whose site declares the views' steps and stops serving every read until the case serves the failed call alone.
 *  The page reads its registry before a view opens. */
function pageUntilTheReaderAsksAgain(): TShuTestHandle {
	provideLayout();
	const handle = setupShuTest({
		dispatch: (method) => {
			if (method === SHOW_STEP_DEFINITIONS_METHOD) return SHOWN;
			if (!answering) {
				failed = method;
				throw new ServerUnreachable(`/rpc/${method}`, new TypeError("Failed to fetch"));
			}
			if (method !== served.method) throw new Error(`the reader re-called ${method}, and the test serves ${served.method} alone`);
			answered++;
			return served.answer;
		},
	});
	declareRegistry(SHOWN);
	return handle;
}

/** A page whose site declares the views' steps, and fails every read as `fail` does. The page reads its registry before
 *  a view opens. */
function pageFailingReads(fails: (method: string) => never): TShuTestHandle {
	provideLayout();
	const handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? SHOWN : fails(method)) });
	declareRegistry(SHOWN);
	return handle;
}
const refusing = (method: string): never => {
	throw new RefusedCall({ error: `the site refuses ${method}`, remedy: SIGN_IN, verdict: VERDICT.refuted });
};
const unreachable = (method: string): never => {
	failed = method;
	throw new ServerUnreachable(`/rpc/${method}`, new TypeError("Failed to fetch"));
};

/** Waits until `view` shows what its read returned. */
async function rendered(view: TView): Promise<TView> {
	await new Promise((resolve) => setTimeout(resolve, 0));
	await view.updateComplete;
	return view;
}

/** The shadow root of the refusal `view` renders. */
async function refusalIn(view: TView): Promise<ShadowRoot> {
	const refusal = view.shadowRoot?.querySelector("shu-refusal") as (Element & { updateComplete: Promise<unknown> }) | null;
	if (refusal === null) throw new Error(`<${view.tagName.toLowerCase()}> doesn't render a refusal`);
	await refusal.updateComplete;
	if (refusal.shadowRoot === null) throw new Error("the refusal doesn't render");
	return refusal.shadowRoot;
}

/** The shadow root's control that a refusal states as its remedy. */
function remedyIn(refusal: ShadowRoot): HTMLElement {
	const control = refusal.querySelector(targetSelector(SHU_TARGETS["refusal-remedy"])) as HTMLElement | null;
	if (control === null) throw new Error("the refusal states no control of its own");
	return control;
}

type TView = Element & { updateComplete: Promise<unknown> };

/** Each view, opened at a read its page fails, and whether the view reads the records the page holds where the site
 *  doesn't respond. */
const VIEWS: Array<[string, () => Promise<TView>, boolean]> = [
	[
		"the filter column",
		async () => {
			const view = document.body.appendChild(document.createElement("shu-filter-column")) as ShuFilterColumn;
			await view.openFiltered("folder", "INBOX", EMAIL);
			return view;
		},
		true,
	],
	[
		"the type column",
		async () => {
			const view = document.body.appendChild(document.createElement("shu-type-column")) as ShuTypeColumn;
			await view.open(EMAIL);
			return view;
		},
		true,
	],
	[
		"the thread column",
		async () => {
			const view = document.body.appendChild(document.createElement("shu-thread-column")) as ShuThreadColumn;
			await view.open(EMAIL, MESSAGE);
			return view;
		},
		false,
	],
	["the Unification view", async () => document.body.appendChild(document.createElement("shu-unification")) as ShuUnification, false],
];

describe("a refused read", () => {
	let handle: TShuTestHandle | undefined;
	afterEach(() => {
		handle?.teardown();
		document.body.innerHTML = "";
	});

	beforeEach(() => {
		answering = false;
		served = { method: "", answer: undefined };
		failed = "";
		answered = 0;
	});

	for (const [name, opened, readsHeld] of VIEWS) {
		it(`renders the site's refusal and its remedy in ${name}`, async () => {
			handle = pageFailingReads(refusing);
			const refusal = await refusalIn(await rendered(await opened()));
			expect(refusal.textContent).toContain("the site refuses");
			expect(refusal.querySelector(`a[href="${SIGN_IN.at}"]`)?.textContent).toBe("Sign in");
		});

		// A view that reads a type the catalog declares reads the records the page holds where the site doesn't respond, as
		// graph-data-controller.test.ts shows; jsdom doesn't lay out the result table that lists them.
		if (!readsHeld) {
			it(`offers a read again in ${name} where the read doesn't reach the site`, async () => {
				handle = pageFailingReads(unreachable);
				const refusal = await refusalIn(await rendered(await opened()));
				expect(remedyIn(refusal).textContent, "the read again names the call the reader re-calls").toBe(callAgainSaid(failed));
			});
		}
	}

	// U-DECISION: the read again is the page's own re-read of the call that failed, performed by the load that made it, so
	// pressing it can't be a link that only names a pane: the refused view shows what the call returns. A view that pages
	// its records through a windowed source states its read again by name in the loop above.
	it("reads the failed call again when the Unification view's reader presses its remedy, and shows what the call returns", async () => {
		handle = pageUntilTheReaderAsksAgain();
		const view = document.body.appendChild(document.createElement("shu-unification")) as ShuUnification;
		const refusal = await refusalIn(await rendered(view));
		const control = remedyIn(refusal);
		expect(control.textContent, "the read again names the call the reader re-calls").toBe(callAgainSaid(failed));
		answering = true;
		served = { method: failed, answer: UNIFICATION };
		control.click();
		await vi.waitFor(() => {
			if (view.shadowRoot?.querySelector("shu-refusal") !== null) throw new Error("the refused view still shows its refusal");
		});
		expect(answered, "pressing the read again makes the failed call again").toBe(1);
		expect(view.shadowRoot?.textContent, "the view shows what its read returned").toContain("vc");
	});
});
