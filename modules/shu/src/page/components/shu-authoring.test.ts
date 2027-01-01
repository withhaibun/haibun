// @vitest-environment jsdom
/**
 * The authoring view offers the form of each authoring step the instance declares, in the order a person uses them, and lists the saved
 * declarations as links to their records, read again as the store announces one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { SAVED_DECLARATION_DOMAIN, SAVED_DECLARATION_LABEL } from "@haibun/core/lib/domains/saved-declaration.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { AUTHORING_CALL, RPC_METHOD, SHU_TAG } from "../../domains/elements.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { installMemoryDeviceStore } from "../client-cache/root.js";
import type { TEvent } from "../ports.js";
import { AUTHORING_FORMS, NONE_SAVED, ShuAuthoring } from "./shu-authoring.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** The step that lists a type's records. */
const GRAPH_QUERY = stepMethodName("GraphStepper", "graphQuery");
/** A step the view calls, as the instance lists it: each form but the preview's returns the declaration it saves. */
const declared = (method: string) => {
	const [stepperName = "", stepName = ""] = method.split("-");
	const saves = method !== RPC_METHOD.INDIVIDUALS_OF && method !== GRAPH_QUERY;
	return {
		method,
		stepperName,
		stepName,
		pattern: `${stepName} {term}`,
		...(saves ? { contract: { read: false, products: SAVED_DECLARATION_DOMAIN } } : { contract: { read: true }, readsRecordsAt: Access.unrestricted }),
	};
};

describe("the authoring view", () => {
	let handle: TShuTestHandle;
	let saved: string[];
	const serve = (methods: readonly string[]): void => {
		handle = setupShuTest({
			dispatch: (method) =>
				method === SHOW_STEP_DEFINITIONS_METHOD
					? stepsShown(
							[...methods, GRAPH_QUERY].map(declared),
							{ [SAVED_DECLARATION_DOMAIN]: { persistedAs: SAVED_DECLARATION_LABEL } },
							catalogOf({ types: [SAVED_DECLARATION_LABEL] }),
						)
					: { vertices: saved.map((id) => ({ id, "@type": SAVED_DECLARATION_LABEL, accessLevel: Access.confidential })), total: saved.length, saturated: false },
		});
	};
	const shown = (): Promise<ShadowRoot> => {
		const view = document.body.appendChild(new ShuAuthoring());
		return vi.waitFor(() => {
			const root = view.shadowRoot;
			if (!root?.querySelector(SHU_TAG.STEP_CALLER)) throw new Error("the forms aren't shown yet");
			return root;
		});
	};
	beforeEach(() => {
		endPage();
		installMemoryDeviceStore();
		saved = [];
	});
	afterEach(() => {
		handle.teardown();
	});

	it("shows the form of each authoring step in order, under its own number", async () => {
		serve(AUTHORING_FORMS.map(({ method }) => method));
		const forms = [...(await shown()).querySelectorAll(SHU_TAG.STEP_CALLER)];
		expect(forms.map((form) => form.getAttribute("step"))).toEqual(AUTHORING_FORMS.map(({ method }) => method));
		expect(new Set(forms.map((form) => form.getAttribute("call-index")))).toEqual(new Set([AUTHORING_CALL]));
	});

	it("leaves out the form of a step the instance doesn't declare, as one without a reasoner doesn't declare the preview", async () => {
		const [preview, ...declaring] = AUTHORING_FORMS.map(({ method }) => method);
		serve(declaring);
		const forms = [...(await shown()).querySelectorAll(SHU_TAG.STEP_CALLER)].map((form) => form.getAttribute("step"));
		expect(forms).toEqual(declaring);
		expect(forms).not.toContain(preview);
	});

	it("lists a declaration once the store announces it", async () => {
		serve(AUTHORING_FORMS.map(({ method }) => method));
		const root = await shown();
		await vi.waitFor(() => expect(root.querySelector(`${targetSelector(SHU_TARGETS["authoring-saved"])} .empty`)?.textContent).toContain(NONE_SAVED));
		saved = ["colour"];
		const quad = { accessLevel: Access.confidential, subject: "colour", predicate: "id", object: "colour", namedGraph: SAVED_DECLARATION_LABEL, timestamp: 1 };
		handle.emit(quadObservation("colour.q", 1, [quad]) as unknown as TEvent);
		await vi.waitFor(() => expect(root.querySelector(targetSelector(SHU_TARGETS["authoring-saved-row"]("colour")))).not.toBeNull());
	});
});
