/** The browser's domains: the ways a step locates an element, what reading a page and a response returns, the HTTP and network records the page's observer keeps, and the options a step takes. */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { MADE_HERE, namedByItself } from "@haibun/core/lib/domains/record-identity.js";
import { AS_APPLICATION, AS_SERVICE, FOAF_DOCUMENT, HTTP_REQUEST, NAMESPACE, PROV_ENTITY, SCHEMA_WEB_PAGE } from "@haibun/core/lib/domains/vocabularies.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { RecordSchema, RecordsSchema } from "@haibun/core/lib/domains/json-text.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { CountedFields } from "@haibun/core/lib/domains/hypermedia.js";
import * as z from "zod";
import { HTTP_SAFE_METHODS } from "@haibun/core/lib/domains/http-method.js";
import {
	DOMAIN_BOOLEAN,
	DOMAIN_LINK,
	DOMAIN_NUMBER,
	DOMAIN_STRING,
	DOMAIN_TEXT,
	createEnumDomainDefinition,
	globSource,
	NameSchema,
	unionDomainKey,
} from "@haibun/core/lib/domains/domains.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import {
	Access,
	ENDPOINT_LABEL,
	HTTP_CLIENT_LABEL,
	HTTP_HOST_LABEL,
	HTTP_REQUEST_LABEL,
	LinkRelations,
	PersistedVertexSchema,
	TDomainDefinition,
	ENDPOINT_CLASS,
	type TSourceProperty,
} from "@haibun/core/lib/domains/resources.js";
import {
	BrowserTabSchema,
	BrowserTabTextSchema,
	BrowserTabsSchema,
	DOMAIN_BROWSER_TAB,
	DOMAIN_BROWSER_TABS,
	DOMAIN_BROWSER_TAB_TEXT,
	DOMAIN_RELAY_ATTACHMENT,
	RelayAttachmentSchema,
} from "./relay.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { writtenTargetOf, type TPropertyOperator } from "@haibun/core/lib/domains/domain-definition.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";

/** Every tab open in the attached browser, as a counted list. */
const BrowserTabsListSchema = BrowserTabsSchema.extend(CountedFields);
/** What the relay holds, with the count of its tabs. */
const RelayAttachmentListSchema = RelayAttachmentSchema.extend(CountedFields);

/** A page the browser opened by navigation. */
export const VISITED_PAGE_LABEL = "VisitedPage";

export const DOMAIN_PAGE_LOCATOR = "page-locator";
export const DOMAIN_PAGE_LABEL = "page-label";
export const DOMAIN_PAGE_PLACEHOLDER = "page-placeholder";
export const DOMAIN_PAGE_ROLE = "page-role";
/** An element by its title, located by `getByTitle`, which a matching target finds by a glob. */
export const DOMAIN_PAGE_TITLE = "page-title";
const DOMAIN_PAGE_ALT_TEXT = "page-alt-text";
/** Text a page shows, located by `getByText` with an exact match. */
export const DOMAIN_PAGE_TEXT = "page-text";
/** An element by the concern its page states as `data-concern`: a CURIE, which a custom element's name states (`shu:actions-bar` is the
 *  element `shu-actions-bar`) or a stepper declares as a page target, followed by its key where the target is keyed
 *  (`shu:graph-node "a@test.com"`). */
export const DOMAIN_PAGE_CONCERN = "page-concern";
/** The ways a step locates an element on a page, in the order a union of locator domains selects one. Each row holds the
 *  locator domain whose values it locates, the way a click by way names it, the Playwright method that locates it, whether a
 *  value of its domain matches the element's whole text, whether a value may state `TARGET_EXACTLY` to match the whole text or
 *  name, whether it may state `TARGET_MATCHING` to match it by a glob (a role target states either before its name), and the
 *  prefix and suffix the method's argument takes. The row of a Playwright
 *  selector doesn't name a way, and the row of a reference an accessibility snapshot names doesn't name a domain. */
/** The Playwright method that locates by a selector: a CSS or Playwright selector, a concern's attribute, or a snapshot's reference. */
const LOCATOR_METHOD = "locator";
/** The method of a concern's row: its target is read against the catalog's page targets, and located by its attributes. */
export const CONCERN_METHOD = "concern";
export const PAGE_LOCATORS = [
	{ domain: DOMAIN_PAGE_TEXT, way: "text", method: "getByText", exact: true, exactly: false, matching: false, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_LABEL, way: "label", method: "getByLabel", exact: false, exactly: true, matching: true, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_PLACEHOLDER, way: "placeholder", method: "getByPlaceholder", exact: false, exactly: true, matching: true, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_ROLE, way: "role", method: "getByRole", exact: false, exactly: true, matching: true, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_TITLE, way: "title", method: "getByTitle", exact: false, exactly: true, matching: true, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_ALT_TEXT, way: "alt text", method: "getByAltText", exact: false, exactly: true, matching: true, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_CONCERN, way: "concern", method: CONCERN_METHOD, exact: false, exactly: false, matching: true, prefix: "", suffix: "" },
	{ domain: DOMAIN_PAGE_LOCATOR, way: undefined, method: LOCATOR_METHOD, exact: false, exactly: false, matching: false, prefix: "", suffix: "" },
	{ domain: undefined, way: "reference", method: LOCATOR_METHOD, exact: false, exactly: false, matching: false, prefix: "aria-ref=", suffix: "" },
] as const;
export type TPageLocator = (typeof PAGE_LOCATORS)[number];
/** A row of `PAGE_LOCATORS` that locates the values of a domain. */
export type TDomainLocator = Extract<TPageLocator, { domain: string }>;
/** A row of `PAGE_LOCATORS` that a click by way names. */
export type TWayLocator = Extract<TPageLocator, { way: string }>;
export type TFindWay = TWayLocator["way"];
export const isDomainLocator = (row: TPageLocator): row is TDomainLocator => row.domain !== undefined;
const isWayLocator = (row: TPageLocator): row is TWayLocator => row.way !== undefined;
const PAGE_LOCATOR_DOMAINS = PAGE_LOCATORS.filter(isDomainLocator).map(({ domain }) => domain);
/** The row of `PAGE_LOCATORS` whose domain the key names. Every locator domain has one. */
export function locateRow(domain: string): TDomainLocator {
	const found = PAGE_LOCATORS.filter(isDomainLocator).find((row) => row.domain === domain);
	if (found === undefined) throw new Error(`web-playwright can't locate an element from a value of ${domain}, because PAGE_LOCATORS has no row for that domain`);
	return found;
}
/** Whether a term a line writes is a concern's target: a CURIE (`shu:actions-bar`), and its key where it states one, after the
 *  position it opens with and `matching` where it states them. */
const isWrittenTarget = (term: string): boolean => {
	const ordinal = [TARGET_ORDINAL.first, TARGET_ORDINAL.last].find((stated) => term.startsWith(stated));
	const nth = NTH_OF.exec(term);
	const rest = term.slice(ordinal !== undefined ? ordinal.length : nth !== null ? nth[0].length : 0);
	return writtenTargetOf(rest.startsWith(TARGET_MATCHING) ? rest.slice(TARGET_MATCHING.length) : rest) !== undefined;
};
/** The row of `PAGE_LOCATORS` a literal target locates by: a concern's target (`shu:actions-bar`, `shu:graph-node "a@test.com"`)
 *  names the element of that concern, and any other literal is text the page shows. */
export const literalLocatorRow = (value: string): TDomainLocator => locateRow(isWrittenTarget(value) ? DOMAIN_PAGE_CONCERN : DOMAIN_PAGE_TEXT);
/** The ways to find what a click presses, each a way to read the page. */
export const WAY_LOCATORS = PAGE_LOCATORS.filter(isWayLocator);
/** An element on a page, identified by a value of any locator domain. A literal is page text. */
export const DOMAIN_PAGE_TARGET = unionDomainKey(PAGE_LOCATOR_DOMAINS);
/** A page of the browser actuality drives, addressed by the number of its tab: `BrowserPage:0.uri`, `BrowserPage:0.cookie.session`. */
export const DOMAIN_BROWSER_PAGE = "browser-page";

/** The most bytes a property read of a page's or an element's text may copy into Node. A larger text is checked at the page. */
const TEXT_MAX_BYTES = 4 * 1024 * 1024;
/** The most bytes an element's attribute value may hold for a read into Node. */
const ATTRIBUTE_MAX_BYTES = 4 * 1024;

/** The way a row of `PAGE_LOCATORS` locates, held structurally so the property readers don't name Playwright to this module. */
export type TLocatorMode = { method: string; prefix: string; suffix: string; exact: boolean; exactly: boolean; matching: boolean };
/** What a text comparison checked in the page returned: whether the expected value holds, and the text's length in bytes. Only these cross to Node. */
export type TTextVerdict = { holds: boolean; byteLength: number };
/** The browser actuality drives, as the property readers of the locator domains and of `browser-page` reach it: located by the
 *  way a row names, within the container `in {container}, {what}` scopes a statement to, and by tab for a page a feature names
 *  with a CURIE. The web stepper publishes it on the world's runtime under `WEB_PAGES` as each feature starts. */
export type TBrowserPages = {
	/** How many elements the target locates, right now, where a step finds elements. */
	matches(mode: TLocatorMode, target: string): Promise<number>;
	/** Whether the first element the target locates shows, right now: false where it is detached, hidden, or not there. */
	isVisible(mode: TLocatorMode, target: string): Promise<boolean>;
	/** Whether the first element the target locates is in `state`, one of `ELEMENT_STATES`, right now: false where it isn't there. */
	holdsState(mode: TLocatorMode, target: string, state: TElementState): Promise<boolean>;
	/** The first element's text as the page composes it, open shadow trees included, or undefined where the element isn't there. */
	textOf(mode: TLocatorMode, target: string): Promise<string | undefined>;
	/** Checks the first element's text against the expected value at the page: `operator` is one of is, contains,
	 *  matches, the pattern given as its glob. Returns undefined where the element isn't there. */
	checkText(mode: TLocatorMode, target: string, operator: TPropertyOperator, expected: string): Promise<TTextVerdict | undefined>;
	/** The first element's form value, or undefined where the element isn't there or its value is absent. */
	valueOf(mode: TLocatorMode, target: string): Promise<string | undefined>;
	/** The first element's attribute named `name`, or undefined where the element isn't there or lacks the attribute. */
	attributeOf(mode: TLocatorMode, target: string, name: string): Promise<string | undefined>;
	/** The address of the page of the tab, or undefined where the tab doesn't hold a page. */
	uri(tab: number): Promise<string | undefined>;
	/** The title of the page of the tab, read at the page. */
	title(tab: number): Promise<string | undefined>;
	/** The value of the feature's context cookie named `name`, or undefined where the context doesn't hold it. */
	cookie(tab: number, name: string): Promise<string | undefined>;
	/** The value of the page's address query parameter named `name`, or undefined where the address lacks it or the tab doesn't hold a page. */
	query(tab: number, name: string): Promise<string | undefined>;
};

/** The runtime key of the browser pages port. */
export const WEB_PAGES = "web-playwright-pages";

/** The browser pages of the actuality that loaded a web stepper. Throws naming what to run where a feature read a page
 *  before the web stepper started it, the way the FilePath readers refuse a feature that didn't load a storage. */
function webPagesOf(world: TWorld, subject: unknown): TBrowserPages {
	const pages = (world.runtime as Record<string, unknown>)[WEB_PAGES] as TBrowserPages | undefined;
	if (pages === undefined) throw new Error(`${String(subject)} can't be read because no browser is available. Run a feature whose steppers include WebPlaywright.`);
	return pages;
}

const tabOf = (subject: unknown): number => Number(subject);

/** The way a property reads the elements of a row of `PAGE_LOCATORS`. */
const modeOf = ({ method, prefix, suffix, exact, exactly, matching }: TDomainLocator): TLocatorMode => ({ method, prefix, suffix, exact, exactly, matching });
/** Returns `value` as a string, or an empty string when absent. */
const emptyOr = (value: string | null | undefined): string => (value === undefined || value === null ? "" : value);

/** Returns the first subpath key, or an empty string when omitted. */
const subkeyOf = (subpath?: readonly unknown[]): string => (subpath?.[0] === undefined || subpath[0] === null ? "" : String(subpath[0]));

const SOURCE_COMPARISON = { exists: "exists", is: "eq", lessThan: "lt", moreThan: "gt", contains: "contains", matches: "matches" } as const satisfies Record<
	string,
	TPropertyOperator
>;

/** The property that reads whether the first element the mode the subject selects locates is in `state`. */
const stateProperty = (modeFor: (subject: unknown) => TLocatorMode, state: TElementState): TSourceProperty => ({
	domain: DOMAIN_BOOLEAN,
	maxBytes: 8,
	read: (subject, world) => webPagesOf(world, subject).holdsState(modeFor(subject), String(subject), state),
});

/** Returns the number an attribute's value states, or undefined where it doesn't state one, which an ordered comparison doesn't hold for. */
const numberIn = (value: string): number | undefined => (value.trim() === "" || Number.isNaN(Number(value)) ? undefined : Number(value));
/** Whether an attribute's value holds against the expected text, by each comparison an attribute takes. An order compares the numbers both
 *  state, as a reading's `data-drawn-height` or `aria-valuenow` states one. */
const ATTRIBUTE_COMPARISONS = new Map<string, (value: string, expected: string) => boolean>([
	[SOURCE_COMPARISON.is, (value, expected) => value === expected],
	[SOURCE_COMPARISON.contains, (value, expected) => value.includes(expected)],
	[SOURCE_COMPARISON.matches, (value, expected) => new RegExp(globSource(expected), "s").test(value)],
	[SOURCE_COMPARISON.lessThan, (value, expected) => ordered(value, expected, (a, b) => a < b)],
	[SOURCE_COMPARISON.moreThan, (value, expected) => ordered(value, expected, (a, b) => a > b)],
]);
/** Whether both texts state numbers and `holds` holds between them. */
function ordered(value: string, expected: string, holds: (a: number, b: number) => boolean): boolean {
	const [a, b] = [numberIn(value), numberIn(expected)];
	return a !== undefined && b !== undefined && holds(a, b);
}

/** The properties of a locator domain, reading the elements located by the mode the subject selects. */
function locatorProperties(modeFor: (subject: unknown) => TLocatorMode): Record<string, TSourceProperty> {
	const text = async (subject: unknown, world: TWorld): Promise<{ text: string; byteLength: number } | undefined> => {
		const value = await webPagesOf(world, subject).textOf(modeFor(subject), String(subject));
		return value === undefined ? undefined : { text: value, byteLength: new TextEncoder().encode(value).length };
	};
	return {
		text: {
			domain: DOMAIN_TEXT,
			maxBytes: TEXT_MAX_BYTES,
			read: async (subject, world) => {
				const read = await text(subject, world);
				if (read === undefined) throw new Error(`the element ${String(subject)} has no text to read`);
				return read.text;
			},
			evaluate: async (subject, operator, expected, world) => {
				if (operator === SOURCE_COMPARISON.exists) return { matches: (await webPagesOf(world, subject).matches(modeFor(subject), String(subject))) > 0, byteLength: 0 };
				const verdict = await webPagesOf(world, subject).checkText(modeFor(subject), String(subject), operator, String(expected));
				// An element that isn't there holds empty text: the comparison fails without waiting out the step's timeout.
				return verdict === undefined ? { matches: false, byteLength: 0 } : { matches: verdict.holds, byteLength: verdict.byteLength };
			},
		},
		value: {
			domain: DOMAIN_STRING,
			maxBytes: TEXT_MAX_BYTES,
			read: async (subject, world) => emptyOr(await webPagesOf(world, subject).valueOf(modeFor(subject), String(subject))),
		},
		...Object.fromEntries(ELEMENT_STATE_NAMES.map((state) => [state, stateProperty(modeFor, state)])),
		visible: {
			domain: DOMAIN_BOOLEAN,
			maxBytes: 8,
			read: (subject, world) => webPagesOf(world, subject).isVisible(modeFor(subject), String(subject)),
			evaluate: async (subject, operator, expected, world) => {
				const count = await webPagesOf(world, subject).matches(modeFor(subject), String(subject));
				if (operator === SOURCE_COMPARISON.exists) return { matches: count > 0, byteLength: 0, read: String(count > 0) };
				if (operator !== SOURCE_COMPARISON.is) return undefined;
				const visible = count > 0 && (await webPagesOf(world, subject).isVisible(modeFor(subject), String(subject)));
				return { matches: visible === (String(expected) === "true"), byteLength: 5, read: String(visible) };
			},
		},
		count: {
			domain: DOMAIN_NUMBER,
			maxBytes: 32,
			read: (subject, world) => webPagesOf(world, subject).matches(modeFor(subject), String(subject)),
			evaluate: async (subject, operator, expected, world) => {
				const count = await webPagesOf(world, subject).matches(modeFor(subject), String(subject));
				const [byteLength, read] = [String(count).length, String(count)];
				if (operator === SOURCE_COMPARISON.exists) return { matches: count > 0, byteLength, read };
				if (operator === SOURCE_COMPARISON.is) return { matches: count === Number(expected), byteLength, read };
				if (operator === SOURCE_COMPARISON.lessThan) return { matches: count < Number(expected), byteLength, read };
				if (operator === SOURCE_COMPARISON.moreThan) return { matches: count > Number(expected), byteLength, read };
				return undefined;
			},
		},
		attribute: {
			domain: DOMAIN_STRING,
			keyed: true,
			maxBytes: ATTRIBUTE_MAX_BYTES,
			read: async (subject, world, subpath) => emptyOr(await webPagesOf(world, subject).attributeOf(modeFor(subject), String(subject), subkeyOf(subpath))),
			evaluate: async (subject, operator, expected, world, subpath) => {
				if (operator !== SOURCE_COMPARISON.exists && !ATTRIBUTE_COMPARISONS.has(operator)) return undefined;
				const pages = webPagesOf(world, subject);
				const mode = modeFor(subject);
				const target = String(subject);
				if ((await pages.matches(mode, target)) === 0) return { matches: false, byteLength: 0 };
				const value = await pages.attributeOf(mode, target, subkeyOf(subpath));
				const byteLength = value === undefined ? 0 : new TextEncoder().encode(value).length;
				if (operator === SOURCE_COMPARISON.exists) return { matches: value !== undefined, byteLength };
				if (value === undefined) return { matches: false, byteLength };
				return { matches: ATTRIBUTE_COMPARISONS.get(operator)?.(value, String(expected)) === true, byteLength, read: value };
			},
		},
	};
}

/** The properties of the values of one locator domain, read by the row of `PAGE_LOCATORS` that locates them. */
const locatorRowProperties = (domain: string) => {
	const mode = modeOf(locateRow(domain));
	return locatorProperties(() => mode);
};

/** The readable properties of the `browser-page` domain: the page of the tab the subject numbers. Comparisons evaluate at
 *  the page, so only the verdict and the byte length cross to Node. */
const browserPageProperties: Record<string, TSourceProperty> = {
	uri: {
		domain: DOMAIN_LINK,
		maxBytes: 8 * 1024,
		read: (subject, world) => webPagesOf(world, subject).uri(tabOf(subject)),
		evaluate: async (subject, operator, expected, world) => {
			const uri = await webPagesOf(world, subject).uri(tabOf(subject));
			const byteLength = uri === undefined ? 0 : new TextEncoder().encode(uri).length;
			if (operator === SOURCE_COMPARISON.exists) return { matches: uri !== undefined, byteLength };
			if (operator === SOURCE_COMPARISON.is) return { matches: uri === String(expected), byteLength };
			if (operator === SOURCE_COMPARISON.matches) return { matches: uri !== undefined && new RegExp(globSource(String(expected)), "s").test(uri), byteLength };
			return undefined;
		},
	},
	title: {
		domain: DOMAIN_TEXT,
		maxBytes: 4 * 1024,
		read: (subject, world) => webPagesOf(world, subject).title(tabOf(subject)),
		evaluate: async (subject, operator, expected, world) => {
			const title = await webPagesOf(world, subject).title(tabOf(subject));
			const byteLength = title === undefined ? 0 : new TextEncoder().encode(title).length;
			if (operator === SOURCE_COMPARISON.exists) return { matches: title !== undefined, byteLength };
			if (operator === SOURCE_COMPARISON.is) return { matches: title === String(expected), byteLength };
			if (operator === SOURCE_COMPARISON.contains) return { matches: title !== undefined && title.includes(String(expected)), byteLength };
			if (operator === SOURCE_COMPARISON.matches) return { matches: title !== undefined && new RegExp(globSource(String(expected)), "s").test(title), byteLength };
			return undefined;
		},
	},
	cookie: {
		domain: DOMAIN_STRING,
		keyed: true,
		maxBytes: 8 * 1024,
		read: (subject, world, subpath) => webPagesOf(world, subject).cookie(tabOf(subject), subkeyOf(subpath)),
		evaluate: async (subject, operator, expected, world, subpath) => {
			const value = await webPagesOf(world, subject).cookie(tabOf(subject), subkeyOf(subpath));
			const byteLength = value === undefined ? 0 : new TextEncoder().encode(value).length;
			if (operator === SOURCE_COMPARISON.exists) return { matches: value !== undefined, byteLength };
			if (operator === SOURCE_COMPARISON.is) return { matches: value === String(expected), byteLength };
			if (operator === SOURCE_COMPARISON.contains) return { matches: value !== undefined && value.includes(String(expected)), byteLength };
			return undefined;
		},
	},
	query: {
		domain: DOMAIN_STRING,
		keyed: true,
		maxBytes: 8 * 1024,
		read: (subject, world, subpath) => webPagesOf(world, subject).query(tabOf(subject), subkeyOf(subpath)),
		evaluate: async (subject, operator, expected, world, subpath) => {
			const value = await webPagesOf(world, subject).query(tabOf(subject), subkeyOf(subpath));
			const byteLength = value === undefined ? 0 : new TextEncoder().encode(value).length;
			if (operator === SOURCE_COMPARISON.exists) return { matches: value !== undefined, byteLength };
			if (operator === SOURCE_COMPARISON.is) return { matches: value === String(expected), byteLength };
			if (operator === SOURCE_COMPARISON.contains) return { matches: value !== undefined && value.includes(String(expected)), byteLength };
			return undefined;
		},
	},
};
/** A key as Playwright names it, such as Enter or Control+A. */
export const DOMAIN_KEYBOARD_KEY = "keyboard-key";
/** A media type, such as application/json. */
export const DOMAIN_MEDIA_TYPE = "media-type";
/** A property of a JSON response's members, by name. */

const locatorSchema = z.string().min(1, "locator cannot be empty");
const AccessibilitySnapshotSchema = z.object({
	url: z.string(),
	title: z.string(),
	snapshot: z.string().describe("The page's aria snapshot, in YAML, each element with its reference, such as [ref=e2]."),
	[HYPERMEDIA.LINKS]: z.record(z.string(), z.object({ method: z.string() }).strict()),
});
/** The members of the last JSON response, as a counted list. */
const JsonResponseListSchema = z.object({ members: RecordsSchema, ...CountedFields });
/** The domains of what reading a page and a JSON response return. */
export const DOMAIN_ACCESSIBILITY_SNAPSHOT = "accessibility-snapshot";
export const DOMAIN_JSON_RESPONSE = "json-response";
/** A response an HTTP step returns as its product. */
export const DOMAIN_HTTP_RESPONSE = "http-response";
/** The domain of an extension loaded into the browser actuality launches: its id and the origin of its pages. */
export const DOMAIN_BROWSER_EXTENSION = "browser-extension";
const BrowserExtensionSchema = z.object({ id: z.string(), origin: z.string() });
/** The domain of an extension the browser runs: its worker, where it declares one, and the side panel its toolbar button
 *  opens, where it declares one. */
export const DOMAIN_RUNNING_BROWSER_EXTENSION = "running-browser-extension";
const RunningBrowserExtensionSchema = BrowserExtensionSchema.extend({
	worker: z.string().optional(),
	sidePanel: z.object({ path: z.string(), opensOnAction: z.boolean() }).optional(),
});

const HTTP_NS = { http: NAMESPACE.http };
const httpRequestSchema = PersistedVertexSchema.extend({
	id: z.string(),
	method: z.string().optional(),
	status: z.number().optional(),
	durationMs: z.number().optional(),
	url: z.string().optional(),
	endpointClass: z.enum([ENDPOINT_CLASS.route, ENDPOINT_CLASS.service, ENDPOINT_CLASS.external]).optional(),
	generatedAtTime: z.string(),
});
const httpClientSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string().optional(), generatedAtTime: z.string() });
const httpHostSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string().optional(), requestCount: z.number().optional(), generatedAtTime: z.string() });
/** A navigation of a page of actuality: the page by its key among actuality's pages, the navigation's ordinal on that page, and the
 *  address it reached as its name. The store derives its id from its keys. */
const visitedPageSchema = PersistedVertexSchema.extend({ id: z.string(), page: z.string(), navigation: z.number(), name: z.string().optional(), generatedAtTime: z.string() });

/** The HTTP methods a request is made with: those that send a body, and those that don't. */
export const HTTP_METHODS_WITH_BODY = ["POST", "PUT", "PATCH"] as const;
/** The methods RFC 9110 §9.2.1 states as safe, whose request reads and doesn't change what it names: a request made with one is a read. */
const HTTP_METHODS_WITHOUT_BODY = [...HTTP_SAFE_METHODS, "DELETE"] as const;
export const DOMAIN_HTTP_METHOD = "http-method";
export const DOMAIN_HTTP_METHOD_WITH_BODY = "http-method-with-body";
export const DOMAIN_HTTP_METHOD_WITHOUT_BODY = "http-method-without-body";
export const DOMAIN_HTTP_SAFE_METHOD = "http-safe-method";
export const DOMAIN_FIND_WAY = "page-find-way";
export const CLICK_MODE = { pointer: "pointer", double: "double", accessibility: "accessibility" } as const;
export type TClickMode = (typeof CLICK_MODE)[keyof typeof CLICK_MODE];
export const DOMAIN_CLICK_MODE = "page-click-mode";
/** What separates a role target's role from the accessible name it reads, as `article named The dough`. */
export const ROLE_NAMED = " named ";
/** The positions a page target states before its value, as `last of claims-made-by`, among the elements its value locates: the
 *  first, the last, or the nth counted from 1 (`2 of`). */
export const ORDINAL_OF = " of ";
export const TARGET_ORDINAL = { first: `first${ORDINAL_OF}`, last: `last${ORDINAL_OF}` } as const;
/** A page target's value that states its position, `<n> of `, counted from 1. */
export const NTH_OF = new RegExp(`^(\\d+)${ORDINAL_OF}`);
/** What a page target states before a name or a text, as `checkbox named exactly Note`, to match the element's whole name or
 *  text, case and all, in place of words it holds. The ways whose rows of `PAGE_LOCATORS` state `exactly` take it. */
export const TARGET_EXACTLY = "exactly ";
/** What a page target states before a name, a text or a concern's keyed target, as `matching shu:column-pane "*a@test.com*"`, to match it by a glob with
 *  `*` wildcards, as haibun's `matches` reads one. The ways whose rows of `PAGE_LOCATORS` state `matching` take it. */
export const TARGET_MATCHING = "matching ";
/** A role target's value: the element of `role` whose accessible name holds `name`, or is it whole where `exactly` holds, at
 *  `position` among those found where one is stated (a `TARGET_ORDINAL`, or `<n>${ORDINAL_OF}`). */
export const roleTarget = (role: string, name: string, how?: { exactly?: true; position?: string }): string =>
	`${how?.position === undefined ? "" : how.position}${role}${ROLE_NAMED}${how?.exactly ? TARGET_EXACTLY : ""}${name}`;
/** The viewport of a context that doesn't emulate a device. */
export const DEFAULT_VIEWPORT = { width: 1280, height: 1024 } as const;
/** The viewports a capture takes a page at: a wide window, a narrow window and a phone held upright, as the design review's
 *  captures state them. A phone's width puts a page under its narrow media queries. */
export const CAPTURE_VIEWPORTS = { wide: { width: 1440, height: 900 }, narrow: { width: 900, height: 900 }, mobile: { width: 390, height: 844 } } as const;
/** The states a located element reads as a boolean property, each the test the page runs on the elements located, which holds while the
 *  first is in it: `focused` while it holds the keyboard's focus, `checked` while a checkbox, a radio or an option is chosen, by its own
 *  state or as `aria-checked` states it, `overflowing` while its content is wider than it is, as a page that scrolls sideways is
 *  (WCAG 2.2, 1.4.10 Reflow), and `inView` while the whole of its box is within the window and within each element around it that clips
 *  what overflows it, so a person sees it without scrolling. An element of the top layer, such as an open popover, clips its own content and isn't clipped by those around it. */
export const ELEMENT_STATES = {
	focused: (located: Element[]): boolean => located[0]?.matches(":focus") === true,
	checked: (located: Element[]): boolean => located[0]?.matches(':checked, [aria-checked="true"]') === true,
	overflowing: (located: Element[]): boolean => located[0] !== undefined && located[0].scrollWidth > located[0].clientWidth,
	inView: ([element]: Element[]): boolean => {
		if (element === undefined) return false;
		const box = element.getBoundingClientRect();
		const within = (top: number, left: number, bottom: number, right: number): boolean =>
			box.top >= top - 1 && box.left >= left - 1 && box.bottom <= bottom + 1 && box.right <= right + 1;
		if (box.height === 0 || !within(0, 0, window.innerHeight, window.innerWidth)) return false;
		for (let at: Element | null = element; at !== null && !at.matches(":popover-open, :modal"); ) {
			const root: Node = at.getRootNode();
			at = at.assignedSlot ?? at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
			if (at === null || getComputedStyle(at).overflow === "visible" || at === document.documentElement || at === document.body) continue;
			const { top, left, bottom, right } = at.getBoundingClientRect();
			if (!within(top, left, bottom, right)) return false;
		}
		return true;
	},
} as const;
export type TElementState = keyof typeof ELEMENT_STATES;
const ELEMENT_STATE_NAMES = Object.keys(ELEMENT_STATES) as TElementState[];
/** Playwright's channel for the whole Chromium build, which a headless launch takes in place of its headless shell where it loads an
 *  extension, since the shell doesn't load one. */
export const WHOLE_CHROMIUM = "chromium";
/** The arguments of a launch of Chromium that renders WebGL on the machine's GPU through ANGLE, by the platform's own graphics API: EGL on
 *  Linux, which follows the GPU driving the display, Metal on macOS and Direct3D 11 on Windows. Vulkan on Linux ranks devices and takes a
 *  discrete GPU before an integrated one, but on a hybrid machine that GPU cannot present to a display driven by the integrated
 *  one: ANGLE reports `BindToCurrentSequence failed`, the context is lost and the GPU process crashes. A platform the table
 *  doesn't name renders in software. */
export const GPU_RENDERING: Partial<Record<NodeJS.Platform, readonly string[]>> = {
	linux: ["--use-gl=angle", "--use-angle=gl-egl"],
	darwin: ["--use-gl=angle", "--use-angle=metal"],
	win32: ["--use-gl=angle", "--use-angle=d3d11"],
};
/** The arguments of a launch that renders WebGL in software, where the browser can't reach the machine's GPU through its platform's arguments. */
export const SOFTWARE_RENDERING: readonly string[] = ["--enable-unsafe-swiftshader"];
/** Chromium's switch for the features it turns off. Chromium takes the last one of its command line alone, so a launch states every feature in one. */
export const DISABLE_FEATURES = "--disable-features=";
/** The features Playwright turns off in each Chromium it launches. A launch that turns off another states them again, or Chromium turns them
 *  back on. `rendering.integration.test.ts` compares them with the command line of a browser Playwright launches. */
export const PLAYWRIGHT_DISABLED_FEATURES: readonly string[] = [
	"AvoidUnnecessaryBeforeUnloadCheckSync",
	"DestroyProfileOnBrowserClose",
	"HttpsUpgrades",
	"HttpsFirstBalancedModeAutoEnable",
	"LensOverlay",
	"MediaRouter",
	"PaintHolding",
	"SuppressFullscreenFromUnfocusedView",
	"ThirdPartyStoragePartitioning",
	"AvoidCorsURLLoaderRestartOnRedirect",
	"TcpPortRandomizationWin",
	"OptimizationHints",
	"NetworkTimeServiceQuerying",
	"AimEnabled",
	"PreconnectToSearch",
	"msForceBrowserSignIn",
	"msEdgeUpdateLaunchServicesPreferredVersion",
];
/** The features each launch of Chromium turns off: Playwright's own, and Chromium's collection of metrics on the machine's WebGPU support, which
 *  its GPU process runs 120 seconds after the launch. On a machine that offers the EGL libraries of both Mesa and NVIDIA, that process then
 *  stops drawing: a page loses its WebGL context, can't open another, and can't be captured. Measured with Playwright's Chromium build 1259: with
 *  the feature, the headless shell stopped in each of ten launches and the whole build in three of twelve, all between 119 and 126 seconds.
 *  Without it, each of twelve launches kept drawing, three of them for seven minutes. */
export const DISABLED_FEATURES: readonly string[] = [...PLAYWRIGHT_DISABLED_FEATURES, "CollectWebGPUSupportMetrics"];
/** The fate of the requests a page makes to a URL: refused, held without a response, or allowed. */
export const REQUEST_STATE = { blocked: "blocked", unanswered: "unanswered", allowed: "allowed" } as const;
export const DOMAIN_REQUEST_STATE = "request-state";
/** Whether a virtual authenticator's user verification passes or fails (WebAuthn Level 3, section 11.2, `isUserVerified`). */
export const USER_VERIFICATION_OUTCOME = { passes: "passes", fails: "fails" } as const;
export const DOMAIN_USER_VERIFICATION_OUTCOME = "user-verification-outcome";
/** The browsers actuality drives. */
const BROWSER_TYPES = ["firefox", "chromium", "webkit"] as const;
export type TBrowserTypes = (typeof BROWSER_TYPES)[number];
export const DOMAIN_BROWSER_TYPE = "browser-type";
/** A URL pattern as a page routes requests by it: `*` within a path segment, `**` across segments. */
export const DOMAIN_URL_GLOB = "url-glob";

/** A JSON response's body: a record, or a list of records. */
export const JsonResponseSchema = z.union([RecordSchema, RecordsSchema]);
export type TJsonResponse = z.infer<typeof JsonResponseSchema>;

/** A response as a step captured it, which actuality keeps as JSON text in a variable. */
export const CapturedResponseSchema = z.object({
	status: z.number(),
	statusText: z.string(),
	headers: z.record(z.string(), z.string()),
	url: z.string(),
	/** The body read as JSON, absent where it isn't JSON. */
	json: JsonResponseSchema.optional(),
	text: z.string(),
	/** Where actuality keeps a binary response's bytes, absent where the body is text. */
	contentUrl: z.string().optional(),
	/** The media type of a binary response's bytes, absent where the body is text. */
	encodingFormat: z.string().optional(),
});
export type TCapturedResponse = z.infer<typeof CapturedResponseSchema>;

/** The schemes an Authorization header sends credentials under: Basic, as user:password (RFC 7617), and Bearer, as a token (RFC 6750). */
export const AUTHORIZATION_SCHEMES = { basic: "Basic", bearer: "Bearer" } as const;
export type TAuthorizationScheme = (typeof AUTHORIZATION_SCHEMES)[keyof typeof AUTHORIZATION_SCHEMES];
export const DOMAIN_AUTHORIZATION_SCHEME = "authorization-scheme";
export const DOMAIN_AUTHORIZATION_CREDENTIALS = "authorization-credentials";

declare module "@haibun/core/lib/domains/domains.js" {
	/** The value each browser domain coerces. A union of locator domains is a page target, whose parameter receives the
	 *  resolved TStepValue. */
	interface DomainTypes {
		[DOMAIN_HTTP_METHOD]: (typeof HTTP_METHODS_WITHOUT_BODY)[number] | (typeof HTTP_METHODS_WITH_BODY)[number];
		[DOMAIN_HTTP_METHOD_WITH_BODY]: (typeof HTTP_METHODS_WITH_BODY)[number];
		[DOMAIN_HTTP_METHOD_WITHOUT_BODY]: (typeof HTTP_METHODS_WITHOUT_BODY)[number];
		[DOMAIN_HTTP_SAFE_METHOD]: (typeof HTTP_SAFE_METHODS)[number];
		[DOMAIN_FIND_WAY]: TFindWay;
		[DOMAIN_CLICK_MODE]: TClickMode;
		[DOMAIN_REQUEST_STATE]: (typeof REQUEST_STATE)[keyof typeof REQUEST_STATE];
		[DOMAIN_USER_VERIFICATION_OUTCOME]: (typeof USER_VERIFICATION_OUTCOME)[keyof typeof USER_VERIFICATION_OUTCOME];
		[DOMAIN_BROWSER_TYPE]: TBrowserTypes;
		[DOMAIN_BROWSER_PAGE]: number;
		[DOMAIN_AUTHORIZATION_SCHEME]: TAuthorizationScheme;
		[DOMAIN_AUTHORIZATION_CREDENTIALS]: z.output<typeof NameSchema>;
		[DOMAIN_URL_GLOB]: z.output<typeof NameSchema>;
		[DOMAIN_KEYBOARD_KEY]: z.output<typeof NameSchema>;
		[DOMAIN_MEDIA_TYPE]: z.output<typeof MediaTypeSchema>;
		[DOMAIN_PAGE_LOCATOR]: z.output<typeof locatorSchema>;
		[DOMAIN_PAGE_TEXT]: z.output<typeof locatorSchema>;
		[DOMAIN_PAGE_LABEL]: z.output<typeof locatorSchema>;
		[DOMAIN_PAGE_PLACEHOLDER]: z.output<typeof locatorSchema>;
		[DOMAIN_PAGE_ROLE]: z.output<typeof locatorSchema>;
		[DOMAIN_PAGE_TITLE]: z.output<typeof locatorSchema>;
		[DOMAIN_PAGE_ALT_TEXT]: z.output<typeof locatorSchema>;
	}
}

/** What a media type matches: a type and a subtype joined by a slash. */
const MediaTypeSchema = z.string().regex(/^[\w.+-]+\/[\w.+*-]+/, "isn't a media type");

export const WebPlaywrightDomains: TDomainDefinition[] = [
	createEnumDomainDefinition({ name: DOMAIN_HTTP_METHOD, values: [...HTTP_METHODS_WITHOUT_BODY, ...HTTP_METHODS_WITH_BODY], description: "An HTTP method a request is made with" }),
	createEnumDomainDefinition({ name: DOMAIN_HTTP_METHOD_WITH_BODY, values: [...HTTP_METHODS_WITH_BODY], description: "An HTTP method whose request sends a body" }),
	createEnumDomainDefinition({ name: DOMAIN_HTTP_METHOD_WITHOUT_BODY, values: [...HTTP_METHODS_WITHOUT_BODY], description: "An HTTP method whose request doesn't send a body" }),
	// A line that writes another method, or a variable's name, falls to the request step that isn't a read.
	{
		...createEnumDomainDefinition({
			name: DOMAIN_HTTP_SAFE_METHOD,
			values: [...HTTP_SAFE_METHODS],
			description: "An HTTP method that RFC 9110 defines as safe: its request only reads",
		}),
		refuses: (term) => (HTTP_SAFE_METHODS.some((method) => method === term) ? undefined : `${term} isn't a safe method (${HTTP_SAFE_METHODS.join(", ")})`),
		completions: (term) => HTTP_SAFE_METHODS.filter((method) => method.startsWith(term)),
	},
	createEnumDomainDefinition({
		name: DOMAIN_FIND_WAY,
		values: WAY_LOCATORS.map(({ way }) => way),
		description: "A way to find the element to click. A reference is an element's reference from an accessibility snapshot, such as e2",
	}),
	createEnumDomainDefinition({
		name: DOMAIN_CLICK_MODE,
		values: Object.values(CLICK_MODE),
		description: "A pointer click, a double click of it, or accessibility activation of an enabled HTML element without moving the pointer or keyboard focus",
	}),
	createEnumDomainDefinition({
		name: DOMAIN_REQUEST_STATE,
		values: Object.values(REQUEST_STATE),
		description: "Whether the requests a page makes are refused, held without a response, or allowed",
	}),
	createEnumDomainDefinition({
		name: DOMAIN_USER_VERIFICATION_OUTCOME,
		values: Object.values(USER_VERIFICATION_OUTCOME),
		description: "Whether a virtual authenticator's check of the person, such as a fingerprint or a PIN, passes or fails",
	}),
	createEnumDomainDefinition({ name: DOMAIN_BROWSER_TYPE, values: [...BROWSER_TYPES], description: "A browser actuality drives" }),
	createEnumDomainDefinition({
		name: DOMAIN_AUTHORIZATION_SCHEME,
		values: Object.values(AUTHORIZATION_SCHEMES),
		description: "The scheme an Authorization header sends credentials under",
	}),
	declareDomain({
		selectors: [DOMAIN_AUTHORIZATION_CREDENTIALS],
		schema: NameSchema,
		description: "The credentials an Authorization header sends: user:password under Basic, and the token under Bearer. Anyone who has them gets the access they give.",
	}),
	declareDomain({
		selectors: [DOMAIN_URL_GLOB],
		schema: NameSchema,
		description: "A URL pattern that a page's request routing matches against: * matches within a path segment, ** matches across segments",
	}),
	declareDomain({
		selectors: [DOMAIN_ACCESSIBILITY_SNAPSHOT],
		schema: AccessibilitySnapshotSchema,
		description: "A page as its accessibility tree describes it, with the steps that act on it",
	}),
	declareDomain({
		selectors: [DOMAIN_JSON_RESPONSE],
		schema: JsonResponseListSchema,
		list: listOf(JsonResponseListSchema, "members"),
		description: "The members of the last JSON response",
	}),
	declareDomain({
		selectors: [DOMAIN_BROWSER_EXTENSION],
		schema: BrowserExtensionSchema,
		description: "An extension loaded into the browser actuality launches, and the origin its pages are at",
	}),
	declareDomain({
		selectors: [DOMAIN_RUNNING_BROWSER_EXTENSION],
		schema: RunningBrowserExtensionSchema,
		description: "An extension the browser runs: its worker, and the side panel its toolbar button opens",
	}),
	declareDomain({
		selectors: [DOMAIN_RELAY_ATTACHMENT],
		schema: RelayAttachmentListSchema,
		list: listOf(RelayAttachmentListSchema, "tabs"),
		description: "The state of the browser relay: whether a person's browser is attached, the key that attached it, and its tabs",
	}),
	declareDomain({ selectors: [DOMAIN_BROWSER_TAB], schema: BrowserTabSchema, description: "A tab open in the attached browser: its id, title and address" }),
	declareDomain({
		selectors: [DOMAIN_BROWSER_TABS],
		schema: BrowserTabsListSchema,
		list: listOf(BrowserTabsListSchema, "tabs"),
		description: "Every tab open in the attached browser",
	}),
	declareDomain({ selectors: [DOMAIN_BROWSER_TAB_TEXT], schema: BrowserTabTextSchema, description: "A tab of the attached browser and the text shown on its page" }),
	declareDomain({
		noun: { singular: "request", plural: "requests" },
		selectors: [HTTP_REQUEST_LABEL],
		schema: httpRequestSchema,
		description: "An HTTP request observed on the network: one record of a client, the site, or an external host exchanging a message.",
		topology: {
			persistedAs: HTTP_REQUEST_LABEL,
			identity: MADE_HERE,
			displayLabel: "url",
			accessLevel: Access.confidential,
			instrumentation: true,
			observesActuality: true,
			type: HTTP_REQUEST,
			id: "id",
			namespaces: HTTP_NS,
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				method: LinkRelations.TAG.rel,
				status: LinkRelations.TAG.rel,
				durationMs: LinkRelations.TAG.rel,
				url: LinkRelations.URL.rel,
				endpointClass: LinkRelations.TAG.rel,
			},
			// The browser performs a request, or the site does where it requests something itself; a request targets the
			// endpoint of this site it reached, or the external host that received it.
			edges: {
				performedBy: { rel: LinkRelations.PERFORMED_BY.rel, range: [HTTP_CLIENT_LABEL, HTTP_HOST_LABEL], maker: MAKER.source },
				target: { rel: LinkRelations.AS_TARGET.rel, range: [ENDPOINT_LABEL, HTTP_HOST_LABEL], reference: true },
			},
			// This type doesn't declare a displayLabel: the id ("GET /path") is the title; status and duration are fields, not a stored summary copy.
		},
	}),
	declareDomain({
		noun: { singular: "client", plural: "clients" },
		selectors: [HTTP_CLIENT_LABEL],
		schema: httpClientSchema,
		description: "The requesting party: the browser (user agent) that calls the site's routes and external resources.",
		topology: {
			persistedAs: HTTP_CLIENT_LABEL,
			identity: namedByItself("id"),
			accessLevel: Access.confidential,
			instrumentation: true,
			observesActuality: true,
			type: AS_APPLICATION,
			id: "id",
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
			displayLabel: "name",
		},
	}),
	declareDomain({
		noun: { singular: "host", plural: "hosts" },
		selectors: [HTTP_HOST_LABEL],
		schema: httpHostSchema,
		description: "A host seen on the network, with how many requests reached it (the http-trace hosts aggregate).",
		topology: {
			persistedAs: HTTP_HOST_LABEL,
			identity: namedByItself("id"),
			accessLevel: Access.confidential,
			instrumentation: true,
			observesActuality: true,
			type: AS_SERVICE,
			id: "id",
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, requestCount: LinkRelations.TAG.rel },
			displayLabel: "name",
		},
	}),
	declareDomain({
		noun: { singular: "visited page", plural: "visited pages" },
		selectors: [VISITED_PAGE_LABEL],
		schema: visitedPageSchema,
		description: "A page the browser navigated to during actuality, identified by its page, its navigation on that page and its time; its name is the page URL.",
		topology: {
			persistedAs: VISITED_PAGE_LABEL,
			accessLevel: Access.confidential,
			instrumentation: true,
			observesActuality: true,
			type: SCHEMA_WEB_PAGE,
			subClassOf: [FOAF_DOCUMENT, PROV_ENTITY],
			id: "id",
			identity: [{ key: ["page", "navigation", "generatedAtTime"] }],
			properties: { id: LinkRelations.IDENTIFIER.rel, page: LinkRelations.TAG.rel, navigation: LinkRelations.TAG.rel, name: LinkRelations.NAME.rel },
			displayLabel: "name",
		},
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_LOCATOR],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_LOCATOR),
		description: "Playwright selector such as css= or text=",
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_CONCERN],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_CONCERN),
		names: isWrittenTarget,
		description:
			"An element by its concern, a CURIE such as shu:actions-bar, which its custom element's name states or a stepper declares as a page target, followed by its key when the target takes one, as shu:graph-node \"a@test.com\". A literal target written in that form is a concern's target",
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_TEXT],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_TEXT),
		description: "Text shown on a page, located by getByText with an exact match",
	}),
	declareDomain({
		selectors: [...PAGE_LOCATOR_DOMAINS],
		schema: locatorSchema,
		// A value of the union is a literal, as a step's literal target is: a concern's CURIE or text the page shows; every other way
		// is named by its own domain.
		properties: locatorProperties((subject) => modeOf(literalLocatorRow(String(subject)))),
		names: isWrittenTarget,
		description:
			"An element on a page, identified by a value of any locator domain. A literal is a concern's CURIE or text shown on the page, and every other kind of locator has its own domain",
	}),
	declareDomain({ selectors: [DOMAIN_KEYBOARD_KEY], schema: NameSchema, description: "A key as Playwright names it, such as Enter or Control+A" }),
	declareDomain({ selectors: [DOMAIN_MEDIA_TYPE], schema: MediaTypeSchema, description: "A media type, such as application/json" }),
	declareDomain({
		selectors: [DOMAIN_PAGE_LABEL],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_LABEL),
		description: "Playwright getByLabel selector (label text)",
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_PLACEHOLDER],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_PLACEHOLDER),
		description: "Playwright getByPlaceholder selector (placeholder text)",
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_ROLE],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_ROLE),
		description: "An ARIA role, optionally followed by ` named ` and the element's accessible name, as `article named The dough` (Playwright getByRole)",
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_TITLE],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_TITLE),
		description: "Playwright getByTitle selector (title attribute)",
	}),
	declareDomain({
		selectors: [DOMAIN_PAGE_ALT_TEXT],
		schema: locatorSchema,
		properties: locatorRowProperties(DOMAIN_PAGE_ALT_TEXT),
		description: "Playwright getByAltText selector (alt attribute)",
	}),
	declareDomain({
		selectors: [DOMAIN_BROWSER_PAGE],
		schema: z.coerce.number().int().nonnegative(),
		description: "A page of the browser actuality controls, identified by its tab number: its address, title, cookies, and query",
		properties: browserPageProperties,
	}),
	declareDomain({
		selectors: [DOMAIN_HTTP_RESPONSE],
		schema: CapturedResponseSchema,
		description: "A response an HTTP step received, as the step's product: its status, headers, text and json, and the link to the artifact holding a binary body's bytes",
	}),
];
