/** A step and a typed link's target as the editor completes them: a step its pattern, or the outcome of each waypoint rule it holds, inserted as a snippet whose placeholders are tab stops. */
import { CompletionItemKind, InsertTextFormat, type CompletionItem, type Position } from "vscode-languageserver/node.js";
import { completedLink, type TLinkDraft, type TLinkHit } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { ruleStatedAt, type TStepperStep } from "@haibun/core/lib/astepper.js";
import { waypointMark, type TStepDescriptor } from "@haibun/core/lib/step-discovery.js";
import { renderStepLine } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { phraseParts } from "@haibun/core/lib/steps/domains/phrase.js";

/** Converts a step's pattern to a snippet: its line with each part a numbered tab stop, so `{name}` and `{name: number}` become
 *  `${1:name}`. */
export const patternToSnippet = (pattern: string): string =>
	renderStepLine(pattern, Object.fromEntries(phraseParts(pattern).flatMap(({ name, optional }, at) => (optional ? [] : [[name, `\${${at + 1}:${name}}`]]))), []);

/** A phrase as a completion item. The label is the phrase and the insert text is the phrase as a snippet. */
function completionItem(phrase: string, detail: string, documentation: string): CompletionItem {
	return { label: phrase, kind: CompletionItemKind.Snippet, insertText: patternToSnippet(phrase), insertTextFormat: InsertTextFormat.Snippet, detail, documentation };
}

/**
 * The completion items of a step. A step that holds rules completes as the outcome of each rule, read from the rules the resolver
 * unifies a line with, marked with its description as a waypoint with the library that states it, as the actions bar's step input marks it, and its
 * documentation names where the waypoint is stated. Any other step completes as its pattern, its detail names its stepper and
 * its documentation names the step.
 */
export function completionItems(descriptor: TStepDescriptor, stepDef: TStepperStep | undefined): CompletionItem[] {
	if (stepDef?.rules === undefined) return [completionItem(descriptor.pattern, `From ${descriptor.stepperName}`, `Internal Name: ${descriptor.stepName}`)];
	return stepDef.rules().map((rule) => completionItem(rule.outcome, waypointMark(rule.description, rule.library), `Waypoint stated at ${ruleStatedAt(rule)}`));
}

/** A record a typed link's draft can name, as a completion item: labelled by its title, it replaces the draft, from its `[` to `cursor`,
 *  with the completed link to `href`, by default the record's `#Type:id`. The editor filters items by the text the edit replaces, `typed`,
 *  which the search already read. */
export const linkCompletionItem = (draft: TLinkDraft, hit: TLinkHit, cursor: Position, typed: string, href?: string): CompletionItem => ({
	label: hit.typed === undefined ? hit.title : hit.id,
	kind: CompletionItemKind.Reference,
	detail: `${hit.persistedAs}:${hit.id}`,
	filterText: typed,
	textEdit: { range: { start: { line: cursor.line, character: draft.from }, end: cursor }, newText: completedLink(draft, hit, href) },
});
