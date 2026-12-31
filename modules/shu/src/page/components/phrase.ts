/** A phrase of the guide as the page shows it: a link to the paragraph that explains it, which opens beside the page. A saved page has no instance to serve the guide, so it shows the words. */
import type { TemplateResult } from "lit";
import { guideAddress, PHRASE, type TPhraseKey } from "../../domains/guide.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { servedAt } from "../domains/view-script.js";
import { externalLinkTpl } from "./ref-navigation.js";

/** What the link to a phrase's paragraph says where the phrase itself names a control beside it, whose press does something else. */
export const MEANING_SAID = "What does this mean?";

/** Returns the phrase of `key` as a link to its paragraph of the guide. `said` is its words where the sentence it is in needs another form of them. */
export function phraseTpl(key: TPhraseKey, said: string = PHRASE[key].said): TemplateResult | string {
	const under = servedAt();
	return under === undefined ? said : phraseLinkTpl(under, key, said);
}

/** Returns the link to the paragraph that explains the phrase of `key`, of the guide served under `under`: a page of its own, such as a sign-in page, states where its site serves it. */
export const phraseLinkTpl = (under: string, key: TPhraseKey, said: string = PHRASE[key].said): TemplateResult =>
	externalLinkTpl(guideAddress(under, key), said, { concern: pageConcern("guide-phrase", key), title: PHRASE[key].means, linkClass: "term" });
