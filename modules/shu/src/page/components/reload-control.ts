/** The control that reloads the page, which each text that asks a person to reload shows. */
import { html, type TemplateResult } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { reloadFor } from "../controllers/remedy-controller.js";

/** What a reload reads again, as its control states it. */
export const RELOAD_SAID = { client: "Reload the page", actuality: "Read actuality again", authority: "Read the authority again" } as const;

/** Returns the control that reloads the page to read `what` again. */
export const reloadTpl = (what: keyof typeof RELOAD_SAID = "client"): TemplateResult =>
	html`<button type="button" data-concern=${SHU_CONCERNS["refusal-remedy"]} @click=${() => reloadFor(what)}>${RELOAD_SAID[what]}</button>`;
