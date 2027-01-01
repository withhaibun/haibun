/**
 * Reads the page's hydration: what the site served the page with, or the record of actuality the page carries. The page
 * parses its hydration element by `HydrationSchema` once, at its start, and the element is emptied, so the page doesn't
 * hold the record twice.
 */
import { jsonCarried } from "@haibun/core/lib/domains/json-text.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TActualityId } from "@haibun/core/lib/rpc-wire.js";
import { HydrationSchema, type TDeploymentSettings, type THydration } from "../../domains/hydration.js";
import type { THydrationElement, THydrationRead } from "../ports.js";

/** The statement that the page's hydration doesn't match its schema, which precedes the detail of each field it refuses. */
export const HYDRATION_MISMATCH_SAID = "the page's hydration doesn't match its schema";

/** The refusal of a page that a site didn't serve with its deployment's settings, which names what writes them. */
export const SETTINGS_NOT_SERVED_REFUSAL = "this page wasn't served with its deployment's settings: a site's ShuStepper writes them into the page it serves";

/** Returns the page's hydration as `element` holds it. Throws where the element holds text that isn't JSON, or JSON that
 *  `HydrationSchema` refuses, and names each refused field. */
export function readHydration(element: THydrationElement): THydrationRead {
	const text = element.take();
	let hydration: THydration | undefined;
	if (text !== undefined) {
		const parsed = HydrationSchema.safeParse(jsonCarried(text));
		if (!parsed.success) throw new Error(`${HYDRATION_MISMATCH_SAID}: ${errorDetail(parsed.error)}`);
		hydration = parsed.data;
	}
	const served = (): TDeploymentSettings => {
		const settings = hydration?.settings;
		if (settings === undefined) throw new Error(SETTINGS_NOT_SERVED_REFUSAL);
		return settings;
	};
	return {
		actualityId: (): TActualityId => {
			if (hydration === undefined) throw new Error("this page wasn't served with the actualityId of the records it reads, so it doesn't make a call");
			return hydration.actualityId;
		},
		carried: () => hydration?.cache,
		opensAt: () => hydration?.viewHash,
		named: () => hydration?.named,
		carriedProducts: (method) => hydration?.viewProducts?.[method],
		labelFont: () => hydration?.labelFont,
		servedSettings: () => hydration?.settings,
		settings: served,
	};
}
