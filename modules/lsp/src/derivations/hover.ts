/** What a hover shows: over a placed step, its stepper, its pattern and its arguments; over a markdown link, what it denotes. */
import type { Hover } from "vscode-languageserver/node.js";
import type { TStepperStep } from "@haibun/core/lib/astepper.js";
import type { TPlacedStep } from "../domains/lsp.js";
import { LINK_TARGET, partDirectiveFor, type TResolvedLink } from "@haibun/core/lib/mdld/domains/typed-links.js";

/** The pattern a step is written by: the outcome of the waypoint rule it holds, its words or its exact text. */
function patternOf({ rule, gwta, exact }: TStepperStep): string {
	if (rule !== undefined) return rule.outcome;
	if (gwta !== undefined) return gwta;
	if (exact !== undefined) return exact;
	throw new Error("a step is written by a waypoint's outcome, its words or its exact text, and this step lacks all three");
}

/** The first step placed at a line (numbered from zero) and a character: one with a column range holds the character within it, and one without spans its line. */
export function stepAt(placed: readonly TPlacedStep[], line: number, character: number): TPlacedStep | undefined {
	return placed.find(({ step, startOffset, length }) => {
		if (step.source?.lineNumber !== line + 1) return false;
		return startOffset === undefined || length === undefined || (character >= startOffset && character <= startOffset + length);
	});
}

/** A hover's markdown for a placed step: its stepper, its pattern, and each argument's term. */
export function hoverOf({ step }: TPlacedStep): Hover {
	const { stepperName, stepValuesMap } = step.action;
	const values = stepValuesMap === undefined ? [] : Object.entries(stepValuesMap);
	const parameters = values.length === 0 ? "None" : values.map(([name, value]) => `- **${name}**: \`${value.term}\``).join("\n");
	return { contents: { kind: "markdown", value: `### ${stepperName}\n\`${patternOf(step.action.step)}\`\n\n**Parameters:**\n${parameters}` } };
}

/** A hover's markdown for a link: what its href denotes, as the mdld area resolves it, a record by its type and id, a type, an element
 *  of the text, an address outside the store, or why it denotes nothing a reader follows. */
export function linkHoverOf(resolved: TResolvedLink): Hover {
	const said =
		resolved.kind === LINK_TARGET.record
			? `Opens the ${resolved.address.persistedAs} \`${resolved.address.id}\`${resolved.anchor === undefined ? "" : `, at ${partDirectiveFor(resolved.anchor)}`}`
			: resolved.kind === LINK_TARGET.type
				? `Opens the type ${resolved.persistedAs}`
				: resolved.kind === LINK_TARGET.element
					? `Opens the element \`${resolved.id}\` of this text`
					: resolved.kind === LINK_TARGET.external
						? `Opens ${resolved.href} outside the store`
						: `Doesn't open: ${resolved.reason}`;
	return { contents: { kind: "markdown", value: said } };
}
