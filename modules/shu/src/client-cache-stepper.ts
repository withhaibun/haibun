/**
 * ClientCacheStepper: the client cache's stepper: declares the client cache view (so the views picker lists it) and opens it
 * (`show client cache`). The cache itself is the library beside this file (index.ts), read by the view; facts about it
 * are read from the view's page targets with the generic steps (`save text from … to …`, `variable … is …`, `matches`),
 * so the steps here don't repeat what the view shows.
 */
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { SHU_TAG, SHU_VIEW_INSPECTS, SHU_VIEW_TITLE } from "./domains/elements.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

export default class ClientCacheStepper extends AStepper implements IHasCycles {
	/** Its one step opens the client cache view and doesn't change anything. */
	effectsStayInStore = true;
	description = "Opens the client cache view, which shows what a page caches of actuality.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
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
			readsAt: Access.private,
			gwta: "show client cache",
			description: "Open the client cache view: what the page caches of actuality, every value under its own page target.",
			// The view's own domain, opened as a read at the level of what the page caches, as `show monitor` is.
			contract: { read: true, products: SHU_TAG.CLIENT_CACHE_COLUMN },
			action: () => actionOKWithProducts({}),
		},
	});
}
