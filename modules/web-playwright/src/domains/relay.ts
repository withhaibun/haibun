/** What the browser relay holds and reads, as the steps that reach a person's attached browser return it: its tabs, a tab's text, and the attachment. */
import * as z from "zod";

/** A Chrome tab returned by `chrome.tabs.*` calls. */
export const TabSchema = z.looseObject({
	id: z.number().optional(),
	index: z.number(),
	windowId: z.number(),
	openerTabId: z.number().optional(),
	url: z.string().optional(),
	title: z.string().optional(),
	active: z.boolean(),
	pinned: z.boolean(),
	discarded: z.boolean().optional(),
});

/** A tab open in the attached browser, as the extension lists it. */
export const BrowserTabSchema = z.object({ id: z.number(), title: z.string().optional(), url: z.string().optional() });
export type TBrowserTab = z.infer<typeof BrowserTabSchema>;

export const DOMAIN_BROWSER_TAB = "browser-tab";
export const DOMAIN_BROWSER_TABS = "browser-tabs";
/** Every tab open in the attached browser. */
export const BrowserTabsSchema = z.object({ tabs: z.array(BrowserTabSchema) });

export const DOMAIN_BROWSER_TAB_TEXT = "browser-tab-text";
/** The most characters of a page's text that a read of a tab returns. */
// C-DECISION: 50,000, as a recorded visit holds of a page. A log or a data file open in a tab can hold many megabytes, and the limit is applied in the page, so the rest never leaves it.
export const TAB_TEXT_LIMIT = 50_000;
/** A tab's title, its address and the text its page shows, or why the browser doesn't let the page be read. A failed call is a failure of the step, and never `unread`. */
export const BrowserTabTextSchema = BrowserTabSchema.extend({
	text: z.string().max(TAB_TEXT_LIMIT).optional().describe(`The first ${TAB_TEXT_LIMIT} characters of the text that the page shows.`),
	textLength: z.number().int().optional().describe("How many characters the whole text has."),
	unread: z.string().optional().describe("Why the browser doesn't let the page be read. The tab then has no text here."),
});
export type TBrowserTabText = z.infer<typeof BrowserTabTextSchema>;

/** The domain of what the relay holds. */
export const DOMAIN_RELAY_ATTACHMENT = "relay-attachment";
/** What the relay holds: whether a person's browser is attached, the key that attached it, and its tabs. */
export const RelayAttachmentSchema = z.object({
	attached: z.boolean().describe("Whether a browser is attached."),
	holder: z.string().optional().describe("The key that attached the browser, when the caller proved one."),
	tabs: z
		.array(z.object({ id: z.number(), title: z.string().optional(), url: z.string().optional(), attached: z.boolean().describe("Whether actuality controls the tab.") }))
		.describe("The tabs the extension reported."),
});
export type TRelayAttachment = z.infer<typeof RelayAttachmentSchema>;
