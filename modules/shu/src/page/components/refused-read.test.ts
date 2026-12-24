// @vitest-environment jsdom
/**
 * A view that reads records hands a refused read to `<shu-refusal>`: the site's cause and its remedy. Where a read doesn't reach the
 * site, the remedy is a read again (CA4F4) that names the call that failed. `load-controller.test.ts` states that the remedy reads again.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { RefusedCall, ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { refusalsIn, setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { READ_AGAIN_DO } from "../domains/refusal.js";
import "./shu-filter-column.js";
import "./shu-type-column.js";
import "./shu-thread-column.js";
import type { ShuFilterColumn } from "./shu-filter-column.js";
import type { ShuTypeColumn } from "./shu-type-column.js";
import type { ShuThreadColumn } from "./shu-thread-column.js";
import type { ShuUnification } from "./shu-unification.js";
import "./shu-unification.js";
import { SHU_TAG } from "../../domains/elements.js";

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

/** The call that failed, which a view's read again names. */
let failed = "";

/** A page whose site declares the views' steps, and fails every read as `fail` does. The page reads its registry before
 *  a view opens. */
function pageFailingReads(fails: (method: string) => never): TShuTestHandle {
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

type TView = Element & { updateComplete: Promise<unknown> };

/** Each view, opened at a read its page fails, and whether the view reads the records the page holds where the site
 *  doesn't respond. */
const VIEWS: Array<[string, () => Promise<TView>, boolean]> = [
	[
		"the filter column",
		async () => {
			const view = document.body.appendChild(document.createElement(SHU_TAG.FILTER_COLUMN)) as ShuFilterColumn;
			await view.openFiltered("folder", "INBOX", EMAIL);
			return view;
		},
		true,
	],
	[
		"the type column",
		async () => {
			const view = document.body.appendChild(document.createElement(SHU_TAG.TYPE_COLUMN)) as ShuTypeColumn;
			await view.open(EMAIL);
			return view;
		},
		true,
	],
	[
		"the thread column",
		async () => {
			const view = document.body.appendChild(document.createElement(SHU_TAG.THREAD_COLUMN)) as ShuThreadColumn;
			await view.open(EMAIL, MESSAGE);
			return view;
		},
		false,
	],
	["the Unification view", async () => document.body.appendChild(document.createElement(SHU_TAG.UNIFICATION)) as ShuUnification, false],
];

describe("a refused read", () => {
	let handle: TShuTestHandle | undefined;
	afterEach(() => {
		handle?.teardown();
	});

	beforeEach(() => {
		failed = "";
	});

	for (const [name, opened, readsHeld] of VIEWS) {
		it(`renders the site's refusal and its remedy in ${name}`, async () => {
			handle = pageFailingReads(refusing);
			expect(refusalsIn(await rendered(await opened()))).toMatchObject([{ error: expect.stringContaining("the site refuses"), remedy: SIGN_IN }]);
		});

		// A view that reads a type the catalog declares reads the records the page holds where the site doesn't respond, as
		// graph-data-controller.test.ts shows; jsdom doesn't lay out the result table that lists them.
		if (!readsHeld) {
			it(`offers a read again in ${name} where the read doesn't reach the site`, async () => {
				handle = pageFailingReads(unreachable);
				const [refusal] = refusalsIn(await rendered(await opened()));
				expect(refusal?.remedy, "the read again names the call that failed").toMatchObject({ do: READ_AGAIN_DO, reads: { ref: { target: { method: failed } } } });
			});
		}
	}
});
