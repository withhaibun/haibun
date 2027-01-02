/** A phrase of the guide as the page shows it: a link that opens the guide in a pane at the paragraph that explains it, as a link to any other record does. A saved page has no instance that holds
 *  the guide, so it shows the words. */
import { html, type TemplateResult } from "lit";
import { termParts } from "@haibun/core/lib/domains/glossary.js";
import { elementFragment } from "@haibun/core/lib/domains/media-fragments.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { GUIDE_RECORD } from "../../domains/guide-record.js";
import { guideAnchor, PHRASE, type TPhraseKey } from "../../domains/guide.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { servedAt } from "../domains/view-script.js";
import { externalLinkTpl, linkTpl, refHref, type TLinkAttributes } from "./ref-navigation.js";

const attributesOf = (key: TPhraseKey): TLinkAttributes => ({ concern: pageConcern("guide-phrase", key), title: PHRASE[key].means, linkClass: "term" });
/** The address of the pane that shows the guide at the paragraph on `key`. */
const guideHref = (key: TPhraseKey): string | undefined => refHref({ kind: REF_DENOTES.individual, target: { ...GUIDE_RECORD, selector: elementFragment(guideAnchor(key)) } });

/** Returns the phrase of `key` as a link to its paragraph of the guide. `said` is its words where the sentence it is in needs another form of them. */
export const phraseTpl = (key: TPhraseKey, said: string = PHRASE[key].said): TemplateResult | string =>
	servedAt() === undefined ? said : linkTpl(guideHref(key), said, attributesOf(key));

/** What the link to the paragraph of `key` says where the phrase itself names a control or a list beside it, whose press does something else. It names the phrase, so each such link of a view has a name of its own. */
export const meaningSaid = (key: TPhraseKey): string => `What does “${PHRASE[key].said}” mean?`;
/** Returns the link that says it. */
export const meaningTpl = (key: TPhraseKey): TemplateResult | string => phraseTpl(key, meaningSaid(key));

/** Returns the link from a page that has no panes, such as a sign-in page, to the paragraph on `key`, which the app served at `app` opens in a pane. */
export const phraseLinkTpl = (app: string, key: TPhraseKey, said: string): TemplateResult => externalLinkTpl(`${app}${guideHref(key)}`, said, attributesOf(key));

/** Returns `text` with the first use of each term of the glossary linked to the paragraph that explains it. */
export const saidTpl = (text: string): TemplateResult => html`${termParts(text).map(({ text: said, key }) => (key === undefined ? said : phraseTpl(key, said)))}`;
