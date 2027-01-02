/**
 * The figure of the data a read waits for (`derivations/read-shape.ts`): a mark for each type of record, as the graph marks it, by its initials and its colour, with a line for each relation declared between two of them. A type that is
 * read has an outline until its records are here and is filled from then on, and one that the records link to is dashed. Each mark links to its type. A wait in a line of text draws the marks in that line alone.
 */
import { html, svg, type TemplateResult } from "lit";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { pageConcern } from "../../domains/concern-targets.js";
import type { TReadShape, TReadType } from "../derivations/read-shape.js";
import { STAGE_SAID } from "../domains/stage.js";
import { colorForType } from "../graph/derivations/type-colors.js";
import { typeAvatar } from "../graph/derivations/type-avatar.js";
import { decorative } from "./accessible-attributes.js";
import { linkTpl, refHref } from "./ref-navigation.js";

/** The width of a mark, in the figure's own text size, by which every length of the figure is drawn, so it scales with its text. */
const MARK_EM = 2.2;
const em = (marks: number): string => (marks * MARK_EM).toFixed(2);

/** The mark of a type that the records read link to. */
const LINKED = "linked";

export const READ_FIGURE_CSS = `
	.read { display: inline-flex; flex: none; gap: var(--shu-space-1); font-size: var(--shu-font-sm); vertical-align: middle; max-width: 100%; flex-wrap: wrap; }
	.read > svg { display: none; }
	:host([whole]) .read { position: relative; display: block; font-size: min(var(--shu-font-sm), 80cqmin / var(--size)); width: calc(var(--size) * 1em); height: calc(var(--size) * 1em); }
	:host([whole]) .read > svg { position: absolute; inset: 0; display: block; width: 100%; height: 100%; stroke: var(--shu-border); }
	:host([whole]) .read > span { position: absolute; left: calc(var(--x) * 1em); top: calc(var(--y) * 1em); translate: -50% -50%; }
	.read a { display: grid; place-items: center; box-sizing: border-box; min-width: ${MARK_EM * 0.75}em; padding: 0 0.25em; line-height: 1.5; border: 1.5px solid var(--type-color); border-radius: var(--shu-radius); background: var(--shu-bg); color: var(--shu-fg); text-decoration: none; }
	.read [data-status="completed"] a { background: color-mix(in srgb, var(--type-color) 45%, var(--shu-bg)); }
	.read [data-status="failed"] a { border-color: var(--shu-error); }
	.read [data-status="${LINKED}"] a { border-style: dashed; color: var(--shu-fg-muted); }
`;

/** What a mark says of its type: where its read is, or how the records read link to it. */
export const readTypeSaid = (type: TReadType): string => ("status" in type ? `${type.label}: ${STAGE_SAID[type.status]}` : `${type.label}: linked by ${type.linkedBy.join(", ")}`);

/** The figure of `shape`. */
export const readFigureTpl = ({ types, relations, radius }: TReadShape): TemplateResult => {
	const box = `${-radius} ${-radius} ${2 * radius} ${2 * radius}`;
	return html`<span class="read" style=${`--size:${em(2 * radius)}`}><svg viewBox=${box} ${decorative()} stroke-width="0.04">${relations.map(([from, to]) => svg`<line x1=${from.x} y1=${from.y} x2=${to.x} y2=${to.y}></line>`)}</svg>${types.map(
		(type) => {
			const title = readTypeSaid(type);
			const link = linkTpl(refHref({ kind: REF_DENOTES.type, target: { domain: type.label } }), typeAvatar(type.label), {
				concern: pageConcern("wait-type", type.label),
				title,
				label: title,
			});
			return html`<span data-status=${"status" in type ? type.status : LINKED} style=${`--x:${em(radius + type.x)};--y:${em(radius + type.y)};--type-color:${colorForType(type.label)}`}>${link}</span>`;
		},
	)}</span>`;
};
