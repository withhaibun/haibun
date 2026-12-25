/** What a view states of a goal's resolution, which the goal's row and its path state in the same words. */
import { html, nothing, type TemplateResult } from "lit";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { PROGRAM_SYMBOL } from "@haibun/core/lib/domains/logic-symbols.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { safeHTML } from "../derivations/safe-html.js";
import { domainRef, factIdRef } from "./shu-ref.js";

/** The count of the plans that reach a goal, in words. */
export const waysToReach = (count: number): string => (count === 1 ? "1 way to reach this" : `${count} ways to reach this`);

/** The line that opens a proved goal's plans: the plans' count, then what the reader does to produce the goal again. */
export const RUN_AGAIN_SAID = "Run again to produce another.";

/** What a reader does with the plans of a goal that isn't proved. */
export const PICK_ONE_SAID = "Pick one to start; the first step opens in the actions bar so you can supply any inputs.";

/** The facts that prove a goal; or what it lacks, with the domains it comes from; then how many plans reach it. */
export function resolutionTpl({ domain, resolution }: TUnification["goals"][number]): TemplateResult {
	const { unmet, unmetChain, verdict, factIds, plans } = resolution;
	if (unmet !== undefined) return html`<span>${unmetChain?.map((d, i) => html`${i > 0 ? ` ${SYMBOLS.comesFrom.glyph} ` : ""}${domainRef(d)}`)}: ${unmet}</span>`;
	const proved = verdict === VERDICT.proved;
	const facts = proved
		? html`<div data-concern=${SHU_CONCERNS["goal-facts"]} data-concern-key=${domain}>${factIds.map((id, i) => html`${i > 0 ? ", " : ""}${safeHTML(factIdRef(id))}`)} ${PROGRAM_SYMBOL.derives} ${domain}</div>`
		: nothing;
	return html`${facts}${plans.length === 0 ? nothing : html`<div>${waysToReach(plans.length)}. ${proved ? RUN_AGAIN_SAID : PICK_ONE_SAID}</div>`}`;
}
