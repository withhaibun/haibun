/** The drafts' composition root: what a page's session of one text calls beside the instance's records, the device's store of unsent words, the page's clock and the names of what it writes. */
import { databaseNamed, deviceReport } from "../client-cache/root.js";
import type { TClock } from "../ports.js";
import { pageAuthorityPort, pageClock } from "../root.js";
import { KEPT_DATABASE, KEPT_LAYOUT, KeptWords } from "./adapters/kept-words.js";
import { newName } from "./adapters/random-name.js";
import type { TDraftedText } from "./domains/draft-session.js";
import type { TKeptWordsPort } from "./ports.js";

/** Returns the page's clock, the maker of new names, and the device's store of the words of `text` that the instance doesn't hold. */
export const draftPorts = (text: TDraftedText): { readonly kept: TKeptWordsPort; readonly clock: TClock; readonly newName: () => string } => ({
	kept: new KeptWords({ database: databaseNamed(KEPT_DATABASE, KEPT_LAYOUT), locks: navigator.locks, report: deviceReport }, text, pageAuthorityPort().writer()),
	clock: pageClock(),
	newName,
});
