/**
 * The control that opens why a step holds or was refused: a press requests the axioms pane beside the pane that holds the
 * control, through the event a view of any bundle opens a pane with, and the pane reads the derivation actuality recorded for
 * the step and shows its records as frames.
 */
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, nothing, type TemplateResult } from "lit";
import { formatRecordName } from "@haibun/core/lib/seq-path.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { LOGIC_VIEW, logicViewLabel } from "../../domains/elements.js";
import { openAxiomsPane } from "./axioms-pane.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";

/** Opens the derivation of the step whose record is `step` in the axioms pane, beside the pane that holds the control `e` pressed. */
export const openStepDerivation = (e: Event, step: string): void => {
	if (e.target !== null) openAxiomsPane(e.target, logicViewLabel(step), { step });
};

/** A control that opens why the step whose record is `step` holds or was refused: the axioms pane reads the derivation actuality
 *  recorded for the step and shows its records as frames, beside the pane that holds the control. */
export function whyTpl(step: string): TemplateResult {
	const open = (e: Event) => openStepDerivation(e, step);
	const title = `${LOGIC_VIEW.explain} the proof actuality recorded for ${step}, in the ${LOGIC_VIEW.name}`;
	return html`<button type="button" data-concern=${SHU_CONCERNS["why"]} title=${title} @click=${open}>${LOGIC_VIEW.explain}</button>`;
}

/** A control that opens why the test requirement `requirement` holds its verdict: the axioms pane reads the derivation of its verdict, the
 *  facts its proof read and the gaps beneath it, beside the pane that holds the control. */
export function requirementWhyTpl(requirement: TIndividualAddress): TemplateResult {
	const subject = `the requirement ${requirement.id}`;
	const open = (e: Event) => e.target !== null && openAxiomsPane(e.target, logicViewLabel(subject), { requirement });
	const title = `${LOGIC_VIEW.explain} the verdict of ${subject}, in the ${LOGIC_VIEW.name}`;
	return html`<button type="button" data-concern=${SHU_CONCERNS["requirement-why"]} data-concern-key=${requirement.id} title=${title} @click=${open}>${LOGIC_VIEW.explain}</button>`;
}

/** The control that opens why the step at `path` within the actuality feature the page reads holds or was refused. Before the page
 *  reads an actuality feature a step's path doesn't name a record, and the control isn't shown. */
export function whyOfPathTpl(path: readonly number[]): TemplateResult | typeof nothing {
	const actuality = readingActualityFeature();
	return actuality === undefined ? nothing : whyTpl(formatRecordName({ actuality, path: [...path] }));
}
