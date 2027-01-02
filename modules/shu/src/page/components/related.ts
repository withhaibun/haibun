/** What an entry of the unification relates to, as the link to its view: an entry's column, a step, a record, a type, a file, or the step that asserted a fact. */
import { html, type TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { entryHref } from "../derivations/node-links.js";
import { safeHTML } from "../derivations/safe-html.js";
import type { TRelated } from "../derivations/unification-entries.js";
import { linkTpl } from "./ref-navigation.js";
import { factIdRef, recordRef, sourceRef, stepRef, typeRef } from "./shu-ref.js";

/** Returns the link to `related`, which `concern` targets. */
export function relatedTpl(related: TRelated, concern?: TPageConcern): TemplateResult {
	if ("entry" in related) return linkTpl(entryHref(related.entry), related.name, { concern });
	if ("step" in related) return stepRef(related.step, related.name, concern);
	if ("record" in related) return recordRef(related.record, related.name, concern);
	if ("source" in related) return sourceRef(related.source, concern, related.name);
	return "type" in related ? typeRef(related.type, concern, related.name) : html`${safeHTML(factIdRef(related.fact))}`;
}
