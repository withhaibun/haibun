/** The browser facilities a standalone control and the page share, held once across their bundles. */
import { pagePinned } from "../adapters/page-held.js";
import { cookiePreferences } from "../adapters/prefs-cookie.js";
import { browserClipboard } from "../adapters/clipboard.js";
import type { TClipboard, TPreferences } from "../ports.js";
export { readAsDataUrl } from "../adapters/data-url.js";

const PREFERENCES_KEY = "__SHU_PREFERENCES__";
const CLIPBOARD_KEY = "__SHU_CLIPBOARD__";

declare global {
	interface TShuPageValues {
		[PREFERENCES_KEY]: TPreferences;
		[CLIPBOARD_KEY]: TClipboard;
	}
}

/** Returns the page's preferences, stored in the page's cookies. */
export const pagePreferences = (): TPreferences => pagePinned(PREFERENCES_KEY, () => cookiePreferences(window));

/** Returns the page's clipboard. */
export const pageClipboard = (): TClipboard => pagePinned(CLIPBOARD_KEY, () => browserClipboard(window));
