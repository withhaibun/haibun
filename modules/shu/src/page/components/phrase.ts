/** A phrase of the guide as the page shows it: a link to the paragraph that explains it. The guide opens in a pane where the page reads its instance's unrestricted records, and as a page beside this
 *  one where it doesn't. A saved page has no instance to serve the guide, so it shows the words. */
import { html, type TemplateResult } from "lit";
import { termParts } from "@haibun/core/lib/domains/glossary.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { elementFragment } from "@haibun/core/lib/domains/media-fragments.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { GUIDE_ID, GUIDE_PRESENTS } from "../../domains/guide-record.js";
import { guideAddress, guideAnchor, PHRASE, type TPhraseKey } from "../../domains/guide.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { pageMay } from "../controllers/authority-controller.js";
import { catalog, hasCatalog } from "../controllers/catalog-controller.js";
import { servedAt } from "../domains/view-script.js";
import { externalLinkTpl, linkTpl, refHref, type TLinkAttributes } from "./ref-navigation.js";

/** What the link to a phrase's paragraph says where the phrase itself names a control beside it, whose press does something else. */
export const MEANING_SAID = "What does this mean?";

const attributesOf = (key: TPhraseKey): TLinkAttributes => ({ concern: pageConcern("guide-phrase", key), title: PHRASE[key].means, linkClass: "term" });
/** The type of the guide's record, where the page reads the record. */
const guideType = (): string | undefined => (hasCatalog() && pageMay(readAction(Access.unrestricted)) ? catalog().uiPresenting(GUIDE_PRESENTS)?.type : undefined);

/** Returns the phrase of `key` as a link to its paragraph of the guide. `said` is its words where the sentence it is in needs another form of them. */
export function phraseTpl(key: TPhraseKey, said: string = PHRASE[key].said): TemplateResult | string {
	const under = servedAt();
	if (under === undefined) return said;
	const persistedAs = guideType();
	if (persistedAs === undefined) return phraseLinkTpl(under, key, said);
	const paragraph = { persistedAs, id: GUIDE_ID, selector: elementFragment(guideAnchor(key)) };
	return linkTpl(refHref({ kind: REF_DENOTES.individual, target: paragraph }), said, attributesOf(key));
}

/** Returns the link to the paragraph that explains the phrase of `key`, of the guide served under `under`: a page of its own, such as a sign-in page, states where its site serves it. */
export const phraseLinkTpl = (under: string, key: TPhraseKey, said: string = PHRASE[key].said): TemplateResult =>
	externalLinkTpl(guideAddress(under, key), said, attributesOf(key));

/** Returns `text` with the first use of each term of the glossary linked to the paragraph that explains it. */
export const saidTpl = (text: string): TemplateResult => html`${termParts(text).map(({ text: said, key }) => (key === undefined ? said : phraseTpl(key, said)))}`;
