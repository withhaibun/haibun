/** A step and a typed link's target as the editor completes them: a step its pattern and a waypoint its outcome, inserted as a snippet whose placeholders are tab stops. */
import { CompletionItemKind, InsertTextFormat, type CompletionItem, type Position } from "vscode-languageserver/node.js";
import { completedLink, type TLinkDraft, type TLinkHit } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { waypointMark, type TStepDescriptor } from "@haibun/core/lib/step-discovery.js";
import { phraseSnippet } from "@haibun/core/lib/steps/derivations/named-vars.js";

/** A phrase as a completion item. The label is the phrase and the insert text is the phrase as a snippet. */
function completionItem(phrase: string, detail: string, documentation: string): CompletionItem {
	return { label: phrase, kind: CompletionItemKind.Snippet, insertText: phraseSnippet(phrase), insertTextFormat: InsertTextFormat.Snippet, detail, documentation };
}

/**
 * The completion item of an entry of the registry. A waypoint completes as its outcome, marked with its description as a waypoint with
 * the library that states it, as the actions bar's step input marks it. A step completes as its pattern, and its detail names its
 * stepper. The documentation names the entry.
 */
export function completionItemOf(descriptor: TStepDescriptor): CompletionItem {
	const detail = descriptor.kind === ENTRY_KIND.waypoint ? waypointMark(descriptor) : `From ${descriptor.stepperName}`;
	return completionItem(descriptor.pattern, detail, `Internal Name: ${descriptor.stepName}`);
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
