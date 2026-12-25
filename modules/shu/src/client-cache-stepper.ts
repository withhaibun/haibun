/**
 * ClientCacheStepper: the client cache's stepper: declares the client cache view (so the views picker lists it) and opens it
 * (`show client cache`). The cache itself is the library beside this file (index.ts), read by the view; facts about it
 * are read from the view's page targets with the generic steps (`save text from … to …`, `variable … is …`, `matches`),
 * so the steps here don't repeat what the view shows.
 */
import * as z from "zod";
import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { SHU_TAG, SHU_VIEW_INSPECTS, SHU_VIEW_TITLE } from "./domains/elements.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

export default class ClientCacheStepper extends AStepper implements IHasCycles {
	description = "Opens the client cache view, which shows what a page caches of actuality.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: { showClientCache: "show client cache" },
			domains: [
				declareDomain({
					selectors: [SHU_TAG.CLIENT_CACHE_COLUMN],
					schema: z.object({}),
					description: "What this page caches of actuality: each run source's extent, cached spans and cursor row, the live stream by level, and what the device stores",
					ui: { component: SHU_TAG.CLIENT_CACHE_COLUMN, summary: SHU_VIEW_TITLE.clientCache, inspects: SHU_VIEW_INSPECTS.clientCache },
				}),
			],
		}),
	};

	steps = declareSteps({
		showClientCache: {
			capability: READS_NOTHING_ITSELF,
			gwta: "show client cache",
			description: "Open the client cache view: what the page caches of actuality, every value under its own page target.",
			// The view's own domain: the dispatcher mounts it from the declaration, and the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.view, products: SHU_TAG.CLIENT_CACHE_COLUMN },
			action: () => actionOKWithProducts({}),
		},
	});
}
