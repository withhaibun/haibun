/**
 * A step whose products domain declares `ui.component` returns a response whose markers the page's parser reads as an
 * open-component action, and a step sent over a transport keeps its contract, which states those products.
 */
import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { describe, it, expect } from "vitest";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { buildFeatureStepForTransport } from "@haibun/core/lib/call-step.js";
import { type StepTool } from "@haibun/core/lib/step-registry.js";
import { parseAffordanceProduct } from "./page/derivations/affordances.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { contractProducts } from "@haibun/core/lib/contract.js";
import { SHU_TAG } from "./domains/elements.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

describe("a view's product markers → parser", () => {
	it("a markers-only product (the shape augmentViewHypermedia produces for a view-only domain) parses to open-component", () => {
		const wireResponse = {
			[HYPERMEDIA.TYPE]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.COMPONENT]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.SUMMARY]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN,
		};
		const action = parseAffordanceProduct(wireResponse);
		expect(action.kind).toBe("open-component");
		if (action.kind === "open-component") {
			expect(action.component).toBe(SHU_TAG.MONITOR_COLUMN);
		}
	});

	it("buildFeatureStepForTransport carries the real stepDef through (regression: RPC dispatch dropped the step's contract, augment never fired)", () => {
		const stepDef = { description: TEST_STEP, gwta: "show the view", contract: { products: SHU_TAG.MONITOR_COLUMN }, action: () => ({ ok: true as const }) };
		const tool: StepTool = {
			descriptor: {
				kind: ENTRY_KIND.step,
				method: stepMethodName("ViewStepper", "showTheView"),
				stepperName: "ViewStepper",
				stepperDescription: "Shows a view.",
				stepName: "showTheView",
				pattern: "show the view",
				description: TEST_STEP,
				paramDomains: {},
				contract: { read: true, products: DomainKeySchema.parse(SHU_TAG.MONITOR_COLUMN) },
				capability: ActionSchema.parse(`Read:${Access.unrestricted}`),
				kaname: false,
				fallback: false,
				answersTheTurn: false,
				inputSchema: { type: "object", properties: {}, required: [] },
			},
			paramDomainKeys: new Map(),
			stepDef,
			transport: "local",
			isAsync: false,
			handler: () => Promise.resolve({ ok: true as const }),
		};
		const fs = buildFeatureStepForTransport(tool, {}, [0, 1, 1]);
		expect(contractProducts(fs.action.step).domain).toBe(SHU_TAG.MONITOR_COLUMN);
		expect(fs.action.step).toBe(stepDef);
	});
});
