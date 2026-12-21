/**
 * The UI extensions a consumer declares for slots of the page's chrome, loaded from where each is served. A missing or
 * unserved extension is reported by itself, and the others load. A page carried without its site, as a report read from a file,
 * loads none: the site serves each extension, and the slots that hold them act through it.
 */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { viewScriptAt } from "../domains/view-script.js";
import { slotExtensions } from "../controllers/catalog-controller.js";
import { scriptLoaded } from "../controllers/element-controller.js";
import { getAvailableSteps } from "../controllers/registry-controller.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { isOffline } from "../controllers/hydration-controller.js";
import type { THaibunLogLevel } from "@haibun/core/lib/domains/protocol.js";

/** What a carried page states of its slot extensions, which it doesn't load. */
export const CARRIED_PAGE_EXTENSIONS = "the page is carried without the site that serves its slot extensions, so it loads none";

/** Load each extension declared for one of the slots, notifying the component after each loads, and throw naming every one
 *  that didn't load. */
export async function loadSlotExtensions(source: string, slots: ReadonlyArray<string>, onLoaded: () => void): Promise<void> {
	const report = (level: THaibunLogLevel, message: string, attributes: Record<string, unknown> = {}): void =>
		reportToRun(level, source, message, {
			"haibun.shu.slot-extension.event": "ui-extension",
			...attributes,
			...(level === "error"
				? { "haibun.autonomic.event": "step.failure", "exception.type": "SlotUiExtension", "exception.message": typeof attributes.error === "string" ? attributes.error : message }
				: {}),
		});
	if (isOffline()) {
		report("debug", CARRIED_PAGE_EXTENSIONS);
		return;
	}
	// The concern catalog arrives with actuality's steps, after a component connects, so the slots are read once it has.
	await getAvailableSteps();
	const slotted = slotExtensions(slots);
	report("debug", `${slotted.length} slot extensions found`, { count: slotted.length });
	const errors: string[] = [];
	for (const [label, ui] of slotted) {
		// The extension's script, imported as the concern names it: a path relative to the page's own bundle (which resolves under
		// whatever prefix serves the page), or an absolute one where the concern declares one, on the page's own origin.
		const js = String(ui.js);
		try {
			const jsUrl = viewScriptAt(js, location.href);
			await scriptLoaded(jsUrl);
			onLoaded();
			report("debug", `loaded slot extension for ${label}`, { label, jsUrl });
		} catch (e) {
			const message = `Failed to load UI extension for ${label} from ${js}: ${errorDetail(e)}`;
			report("error", message, { label, js, error: errorDetail(e) });
			errors.push(message);
		}
	}
	if (errors.length > 0) throw new Error(errors.join("\n"));
}
