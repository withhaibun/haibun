/**
 * The figure of a wait, as a small graph in a line of text: what the view waits for in its centre, what every read of the page needs before it on one side, and what is read for it on the other. Each stage
 * is a node with a line to the one that waited for it. A mark's shape states where its stage is, so colour isn't its only signal: a ring waits, a half-filled ring is under way, a disc is done and a cross
 * failed. A stage that isn't done states its name, which links to the step it calls, and one that is done keeps its mark alone, so the figure stays as small as what is still awaited. Nothing in it moves by
 * itself: it changes as a stage does.
 */
import { html, nothing, svg, type SVGTemplateResult, type TemplateResult } from "lit";
import { stepOfMethod, StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { stageSaid, stageTree, type TStageNode } from "../derivations/stages.js";
import { STAGE_STATUS, type TStage, type TStageStatus } from "../domains/stage.js";
import { roleOf } from "./accessible-attributes.js";
import { linkTpl, refHref } from "./ref-navigation.js";

/** The size of a mark and the length of the line to it, in pixels. */
const MARK = { r: 5, stroke: 1.5, line: 14 } as const;
const BOX = 2 * MARK.r + MARK.stroke;

/** What the ring of a mark holds, by its stage's status. */
const WITHIN: Readonly<Record<TStageStatus, SVGTemplateResult | typeof nothing>> = {
	[STAGE_STATUS.pending]: nothing,
	[STAGE_STATUS.running]: svg`<path class="fill" d="M0 ${-MARK.r} A${MARK.r} ${MARK.r} 0 0 0 0 ${MARK.r} Z"></path>`,
	[STAGE_STATUS.completed]: svg`<circle class="fill" r=${MARK.r}></circle>`,
	[STAGE_STATUS.failed]: svg`<path d="M-3 -3 L3 3 M-3 3 L3 -3"></path>`,
};

/** The colour token of a mark, by its stage's status. */
const TOKEN: Readonly<Record<TStageStatus, string>> = {
	[STAGE_STATUS.pending]: "--shu-fg-faded",
	[STAGE_STATUS.running]: "--shu-info",
	[STAGE_STATUS.completed]: "--shu-success",
	[STAGE_STATUS.failed]: "--shu-error",
};

/** The styles of a mark, for a view that draws one alone. */
export const STAGE_MARK_CSS = `
	.stage-mark { flex: none; vertical-align: middle; fill: none; stroke: currentColor; stroke-width: ${MARK.stroke}; }
	.stage-mark .fill { fill: currentColor; }
	${Object.entries(TOKEN)
		.map(([status, token]) => `.stage-mark[data-status="${status}"] { color: var(${token}); }`)
		.join("\n\t")}
`;

/** The styles of the figure. Each line is a border of the node it leads to, so the lines follow the nodes as their names wrap. */
export const STAGES_FIGURE_CSS = `
	${STAGE_MARK_CSS}
	.figure, .needs, .stage { display: inline-flex; align-items: center; min-width: 0; }
	.figure { max-width: 100%; vertical-align: middle; }
	.needs { flex: none; }
	.needs .stage::after { content: ""; width: ${MARK.line}px; border-top: 1px solid var(--shu-border-strong); }
	.focus { border: 1px solid var(--shu-info); border-radius: var(--shu-radius); padding: var(--shu-space-1) var(--shu-space-2); min-width: 0; }
	.branch { display: inline-flex; flex-direction: column; min-width: 0; }
	.branch > .stage { position: relative; padding-inline-start: ${MARK.line}px; }
	.branch > .stage::before { content: ""; position: absolute; inset-inline-start: 0; top: 50%; width: ${MARK.line}px; border-top: 1px solid var(--shu-border-strong); }
	.branch > .stage:not(:only-child)::after { content: ""; position: absolute; inset-inline-start: 0; top: 0; bottom: 0; border-inline-start: 1px solid var(--shu-border-strong); }
	.branch > .stage:first-child::after { top: 50%; }
	.branch > .stage:last-child::after { bottom: 50%; }
	.stage-name { margin-inline: var(--shu-space-1); overflow-wrap: anywhere; color: var(--shu-fg-muted); }
`;

/** The mark of `stage`, which states what the stage does and where it is. */
export const stageMarkTpl = (stage: TStage): TemplateResult =>
	html`<svg class="stage-mark" data-status=${stage.status} width=${BOX} height=${BOX} viewBox="${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}" ${roleOf("img", stageSaid(stage))}><title>${stageSaid(stage)}</title><circle r=${MARK.r}></circle>${WITHIN[stage.status]}</svg>`;

/** The name of a stage that isn't done, as a link to its step where it calls one, which the link's title states with why it is called. */
// C-DECISION: the link is written by the link function and not by the reference element, whose module draws waits itself, so this module's styles would be read before they are set.
const nameTpl = (stage: TStage): TemplateResult | typeof nothing => {
	const { what, said, status } = stage;
	if (status === STAGE_STATUS.completed) return nothing;
	const method = StepMethodSchema.safeParse(what);
	if (!method.success) return html`<span class="stage-name">${said ?? what}</span>`;
	const title = `${stageSaid(stage)} (${what})`;
	return html`<span class="stage-name">${linkTpl(refHref({ kind: "step", target: { method: method.data } }), said ?? stepOfMethod(what).stepName, { concern: pageConcern("wait-stage", what), title, label: title })}</span>`;
};

const stageTpl = (stage: TStage, then: TemplateResult | typeof nothing = nothing): TemplateResult =>
	html`<span class="stage">${stageMarkTpl(stage)}${nameTpl(stage)}${then}</span>`;

const branchTpl = (nodes: readonly TStageNode[]): TemplateResult | typeof nothing =>
	nodes.length === 0 ? nothing : html`<span class="branch">${nodes.map(({ stage, then }) => stageTpl(stage, branchTpl(then)))}</span>`;

/** The figure of a wait for `focus`: the stages `needed` before any read, in turn, and those `made` for it, each under the one it waited for. */
export const stagesFigureTpl = (focus: TemplateResult, { needed, made }: { needed: readonly TStage[]; made: readonly TStage[] }): TemplateResult =>
	html`<span class="figure">${needed.length === 0 ? nothing : html`<span class="needs">${needed.map((stage) => stageTpl(stage))}</span>`}<span class="focus">${focus}</span>${branchTpl(stageTree(made))}</span>`;
