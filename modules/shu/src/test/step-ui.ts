import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { withAction, type TKirejiStep } from "@haibun/core/kireji/derivations/withAction.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import type WebPlaywright from "@haibun/web-playwright";
import { DOMAIN_PAGE_CONCERN, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_ROLE, TARGET_ORDINAL, type TElementState } from "@haibun/web-playwright/domains.js";
import { CONCERN_ATTRIBUTE, targetSelector, writtenTargetOf } from "@haibun/core/lib/domains/domain-definition.js";
import { BASIC_AUTH_OPTION, basicAuthUsers } from "@haibun/core/lib/domains/basic-auth.js";
import { requiredModuleOption } from "@haibun/core/lib/held-module-options.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { literalTerm } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { PANES, SHU_TARGETS, stepCallKey } from "../domains/concern-targets.js";
import { FORM_CONTROLS, FORM_PARTS, VIEW_FORMS, type ViewType } from "../page/graph/domains/views.js";
import { CALL_OUTCOME, CHAT_MESSAGE_MATCH, SHU_ATTR, SHU_TAG, type TClientCacheSection, type TTapAction } from "../domains/elements.js";

const { given } = withAction(new VariablesStepper());

/** The feature's own web server's origin, which the shu test library offers beside its other helpers. */
export { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";

/** `address` as a person who signed in reaches it: the first person the group's basic auth admits, in the address's user
 *  part. A browser keeps that sign-in for the site's other requests. Throws where the group's config doesn't state basic auth. */
export function signedInAddress(address: string): string {
	const { username, password } = itemAt(basicAuthUsers(requiredModuleOption(BASIC_AUTH_OPTION)), 0);
	return address.replace("://", `://${encodeURIComponent(username)}:${encodeURIComponent(password)}@`);
}

/** Wrap steps as a wayfare: they run as hidden substeps, surfaced as the single line `as` (a lowercase declarative outcome like "the recipe is created", unique per feature, shown after the steps run). Spread `setup` before the scenarios, `call` at the point of use. */
export function wayfare(as: string, ...steps: TKirejiStep[]): { setup: TKirejiStep[]; call: TKirejiStep[] } {
	return { setup: [wayfareHeading(as), ...steps, `waypoint ${as}`], call: [as] };
}

const T = SHU_TARGETS;

/** How a locator compares a key: `=` the whole key, `*=` a part of it, `^=` its start and `$=` its end. */
export type TKeyComparison = "=" | "*=" | "^=" | "$=";
/** Returns the locator, in single quotes, of the elements of `concern`, and of those, the elements whose key compares with `key` by
 *  `op` where a key is stated. A locator in single quotes is a waypoint's quoted argument as it is. */
export const concernLocator = (concern: string, key?: { text: string; op: TKeyComparison }): string => {
	if (key?.text.includes("'")) throw new Error(`the key ${key.text} holds a single quote, which ends its locator's value`);
	return `[${CONCERN_ATTRIBUTE.concern}='${concern}']${key === undefined ? "" : `[${CONCERN_ATTRIBUTE.key}${key.op}'${key.text}']`}`;
};
/** The term a statement reads `target` by: a page target named in place, or a variable's name as it is. A keyed target's key is a
 *  JSON string, so a keyed target is named in place by its locator, whose single quotes a waypoint's argument holds as they are. A key
 *  that holds a quote is read through the variable `namedTarget` sets. */
export function readTerm(target: string): string {
	const written = writtenTargetOf(target);
	if (written === undefined) return target;
	if (written.key === undefined) return typedTerm(DOMAIN_PAGE_CONCERN, target);
	return typedTerm(DOMAIN_PAGE_LOCATOR, concernLocator(written.concern, { text: written.key, op: "=" }));
}
/** The outcome of shu's "Shu views" waypoint that the page follows actuality: its stream of actuality's events is open, so a view a step
 *  shows reaches it. A feature waits for it after it opens or reloads a page and before a step drives the view. */
export const pageFollowsActuality = (): string => "the page follows actuality";
/** Sets the variable `what` to the page target `target`, so a statement reads a keyed target by the variable's name. */
export const namedTarget = (what: string, target: string): TKirejiStep => given({ what, value: target });

/** Waits until `statement` holds, within `container` where one is named, for as long as a page takes to settle. */
const settles = (statement: string, container?: string): string => `until ${container === undefined ? "" : `in ${container}, `}${statement} within ${SETTLES_WITHIN}`;
/** The statements the waits below prove, each of which reads the page at once. A waypoint's proof states them, so a negation of
 *  the waypoint reads the page without waiting. */
export const readAtOnce = {
	/** Holds where the element `target` names holds `expected`, a quoted text or a variable, among its words. */
	holdsText: (target: string, expected: string): string => `variable ${readTerm(target)}.text contains ${expected}`,
	/** Holds where the element `target` names reads `expected` whole, a quoted text or a variable. */
	readsText: (target: string, expected: string): string => `variable ${readTerm(target)}.text is ${expected}`,
	/** Holds where `target` names at least one element. */
	present: (target: string): string => `variable ${readTerm(target)}.count is more than "0"`,
	/** Holds where the element `target` names states `value` for `attribute`. */
	stateIs: (target: string, attribute: string, value: string): string => `variable ${readTerm(target)}.attribute.${attribute} is "${value}"`,
	/** Holds where the element `target` names states a number above `least` for `attribute`, as a graph's reading states the height it draws a node at. */
	exceeds: (target: string, attribute: string, least: string): string => `variable ${readTerm(target)}.attribute.${attribute} is more than "${least}"`,
	/** Holds where the element `target` names is in `state`, one of web-playwright's `ELEMENT_STATES`, where `holds`, or out of it. */
	inState: (target: string, state: TElementState, holds: boolean): string => `variable ${readTerm(target)}.${state} is "${holds}"`,
	/** Holds where the element `target` names is shown, where `holds`, or is hidden or absent. */
	shown: (target: string, holds: boolean): string => `variable ${readTerm(target)}.visible is "${holds}"`,
};
/** Waits until the waypoint whose outcome is `outcome` doesn't hold, for as long as a page takes to settle. A negation reads the
 *  waypoint's proof alone, so each attempt reads the page at once and doesn't run the waypoint's wayfare. */
export const untilNotThat = (outcome: string): string => settles(`not that ${outcome}`);
/** Waits until the element `target` names holds `expected`, a quoted text or a variable, among its words, within `container`
 *  where one is named. */
export const holdsTextOf = (target: string, expected: string, container?: string): string => settles(readAtOnce.holdsText(target, expected), container);
/** Waits until the element `target` names holds `text` among its words, within `container` where one is named. */
export const holdsText = (target: string, text: string, container?: string): string => holdsTextOf(target, literalTerm(text, undefined), container);
/** Waits until the element `target` names doesn't hold `expected`, a quoted text or a variable, within `container` where one is named. */
export const lacksTextOf = (target: string, expected: string, container?: string): string => settles(`not that ${readAtOnce.holdsText(target, expected)}`, container);
/** Waits until the element `target` names doesn't hold `text` among its words, within `container` where one is named. */
export const lacksText = (target: string, text: string, container?: string): string => lacksTextOf(target, literalTerm(text, undefined), container);
/** Waits until the element `target` names reads `expected` whole, a quoted text or a variable, within `container` where one is named. */
export const readsTextOf = (target: string, expected: string, container?: string): string => settles(readAtOnce.readsText(target, expected), container);
/** Waits until the form value of the element `target` names is `expected`, a quoted text or a variable. */
export const valueIs = (target: string, expected: string): string => settles(`variable ${readTerm(target)}.value is ${expected}`);
/** Waits until `target` names at least `count` elements. */
export const countsAtLeast = (target: string, count: string): string => settles(`not that variable ${readTerm(target)}.count is less than "${count}"`);
/** Waits until the element `target` names carries the state `attribute` names, such as `SHU_ATTR.DOCKED` or `aria-current`. */
export const carries = (target: string, attribute: string): string => settles(`variable ${readTerm(target)}.attribute.${attribute} exists`);
/** Waits until the element `target` names leaves the state `attribute` names. */
export const lacks = (target: string, attribute: string): string => settles(`not that variable ${readTerm(target)}.attribute.${attribute} exists`);
/** Waits until the element `target` names states `value` for `attribute`, within `container` where one is named, as a toggle
 *  states `aria-pressed`. */
export const stateIs = (target: string, attribute: string, value: string, container?: string): string => settles(readAtOnce.stateIs(target, attribute, value), container);
/** Waits until the element `target` names states a number above `least` for `attribute`. */
export const exceeds = (target: string, attribute: string, least: string): string => settles(readAtOnce.exceeds(target, attribute, least));
/** Waits until the element `target` names states a value for `attribute` that matches `glob`, with `*` wildcards. */
export const attributeMatches = (target: string, attribute: string, glob: string): string => settles(`matches ${readTerm(target)}.attribute.${attribute} with "${glob}"`);
/** Waits until the element `target` names is in `state`, one of web-playwright's `ELEMENT_STATES`, where `holds`, or out of it. */
export const inState = (target: string, state: TElementState, holds: boolean): string => settles(readAtOnce.inState(target, state, holds));
/** Waits until the element `target` names holds the keyboard's focus. */
export const focusedOn = (target: string): string => inState(target, "focused", true);
/** Waits until the element `target` names is shown, which a hidden element that is present isn't. */
export const shown = (target: string): string => settles(readAtOnce.shown(target, true));
/** Waits until the element `target` names is not shown, being hidden or absent. */
export const hidden = (target: string): string => settles(readAtOnce.shown(target, false));

/** Primes the tap action `action`, a tap action's page target: the strip's drawer of tap actions, then the action's control in it,
 *  which closes the drawer. `condition` opens both lines, such as `if not that … then `, or is empty. */
export const tapAction = (action: string, condition = ""): string[] => [`${condition}click ${T["tap-actions-drawer"]}`, `${condition}click ${action}`];

/** Applies the tap action `action`, a tap action's page target, to the active `pane`, one of `PANES`: its title bar's Column
 *  actions, then the action. */
export const columnAction = (action: string, pane: string): TKirejiStep[] => [`in ${pane}, click ${T["pane-actions"]}`, `click ${action}`];

/** Opens the active column's Column actions, which its title bar alone holds, for a column the feature doesn't name, as a record's
 *  column opened from a list is. */
export const activeColumnActions = (): TKirejiStep[] => [`in ${T["active-pane-controls"]}, click ${T["pane-actions"]}`];

/** Reverses the tap action `action` the active `pane` holds, by its title bar's Undo. */
export const undoColumnAction = (action: TTapAction, pane: string): TKirejiStep[] => [`in ${pane}, click ${T["tap-undo"](action)}`];

/** Taps `pane`, one of `PANES`, with the tap action `action`, a tap action's page target: primes the action, then presses the pane. */
export const tapPane = (action: string, pane: string): string[] => [...tapAction(action), `click ${pane}`];

/** Makes `pane`, one of `PANES`, the active pane, whose view alone shows its controls: a press on its title, which leaves the pane as it stands. */
export const activatePane = (pane: string): TKirejiStep[] => [`in ${pane}, click ${T["pane-label"]}`];

/** Names the summary of the client cache view's `section` as a variable, where `open` states whether it names that section only while it is open. */
const cacheSectionSummary = (section: TClientCacheSection, open: boolean): { what: string; step: TKirejiStep } => {
	const what = `cache-section-${section}-${open ? "open" : "closed"}`;
	const selector = `${targetSelector(T["client-cache-section"](section))}${open ? "[open]" : ":not([open])"} > summary`;
	return { what, step: given({ what, value: typedTerm(DOMAIN_PAGE_LOCATOR, selector) }) };
};

/** Waits until the client cache view's `section` is open, which it stays for the address it was opened at, across reloads and actualities. */
export const cacheSectionOpen = (section: TClientCacheSection): TKirejiStep[] => {
	const { what, step } = cacheSectionSummary(section, true);
	return [step, `wait for ${what}`];
};

/** Opens the client cache view's `section` where it is closed, by its summary, and waits until it is open. */
export const openCacheSection = (section: TClientCacheSection): TKirejiStep[] => {
	const { what, step } = cacheSectionSummary(section, false);
	return [step, `click ${what}`, ...cacheSectionOpen(section)];
};

/** The transcript's message that is the nth of those matching `match` (a `CHAT_MESSAGE_MATCH`), counted from the first. */
const nthChatMessage = (match: string, n: number): string => `${SHU_TAG.CHAT_MESSAGE}:nth-child(${n} of ${match})`;
/** The transcript's last message matching `match`. */
const lastChatMessage = (match: string): string => `${SHU_TAG.CHAT_MESSAGE}:nth-last-child(1 of ${match})`;

/** The links of the record a reader opened last, whose column stands last on the page, the first of those links, and the links
 *  its details hold, such as its provenance: each a variable `recordLinksNamed` sets. */
export const RECORD_LINKS = { SECTION: "the open record's links", FIRST: "its first link", PROVENANCE: "the open record's provenance" } as const;
export const recordLinksNamed: TKirejiStep[] = [
	given({ what: RECORD_LINKS.SECTION, value: `${TARGET_ORDINAL.last}${T["ref-section"]}` }),
	given({ what: RECORD_LINKS.FIRST, value: `${DOMAIN_PAGE_ROLE}:"${TARGET_ORDINAL.first}link"` }),
	given({ what: RECORD_LINKS.PROVENANCE, value: `${TARGET_ORDINAL.last}${T["entity-provenance"]}` }),
];

/** Follows the first link of the record a reader opened last. */
export const followFirstLink: TKirejiStep[] = [...recordLinksNamed, `in ${RECORD_LINKS.SECTION}, click ${RECORD_LINKS.FIRST}`];

/** The messages of the transcript a feature names, each a variable `chatMessagesNamed` sets, which a feature reads with `in`,
 *  `holdsText` and `carries`: the first and the last completed reply, and the first and the last question, of those the transcript shows. */
export const CHAT_MESSAGES = { FIRST_REPLY: "first reply", LAST_REPLY: "last reply", FIRST_QUESTION: "first question", LAST_QUESTION: "last question" } as const;
/** Sets the variables `CHAT_MESSAGES` names. */
export const chatMessagesNamed: TKirejiStep[] = [
	given({ what: CHAT_MESSAGES.FIRST_REPLY, value: `${DOMAIN_PAGE_LOCATOR}:"${nthChatMessage(CHAT_MESSAGE_MATCH.SHOWN_REPLY, 1)}"` }),
	given({ what: CHAT_MESSAGES.LAST_REPLY, value: `${DOMAIN_PAGE_LOCATOR}:"${lastChatMessage(CHAT_MESSAGE_MATCH.SHOWN_REPLY)}"` }),
	given({ what: CHAT_MESSAGES.FIRST_QUESTION, value: `${DOMAIN_PAGE_LOCATOR}:"${nthChatMessage(CHAT_MESSAGE_MATCH.SHOWN_QUESTION, 1)}"` }),
	given({ what: CHAT_MESSAGES.LAST_QUESTION, value: `${DOMAIN_PAGE_LOCATOR}:"${lastChatMessage(CHAT_MESSAGE_MATCH.SHOWN_QUESTION)}"` }),
];
/** A value of each parameter of a step's form, by the parameter's test name. */
type TByParam = Record<string, string>;
/** A record a form relates its record to: its title, which the form offers it by, and its type where the relation reaches records of several types. */
type TRelated = { readonly title: string; readonly type?: string };
/** What a reader picks in a step's form before the texts they enter: the option of each choice and the title of each record, by its parameter, and, by
 *  the parameter that takes a record's data, each relation they add to the record. */
type TPicked = { readonly chosen?: TByParam; readonly picked?: TByParam; readonly related?: Readonly<Record<string, Readonly<Record<string, TRelated>>>> };

import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { normalizeStepKey } from "../page/derivations/steps.js";
export { normalizeStepKey };
/** The key the parts of the `callIndex`th form of `method` state, counted from 0. */
export const callKey = (method: string, callIndex: number | string): string => stepCallKey(normalizeStepKey(method), callIndex);
export const stepRun = (method: string, callIndex: number | string) => T["step-run"](callKey(method, callIndex));
/** The target of the `callIndex`th form of `method`, counted from 0, which states its call's outcome and which a feature names as a container. */
export const stepCall = (method: string, callIndex: number | string) => T["step-call"](callKey(method, callIndex));
export const stepInput = (method: string, callIndex: number | string, param: string) => T["step-input"](`${callKey(method, callIndex)}-${param}`);
/** An entry of a row of a list input, `<list>-<row>-<field>`, as the form keys each input of a row. */
const ROW_ENTRY = /^(.+)-(\d+)-[^-]+$/;

/** A list of scalars, which the step form enters as a lines input, one item a line, as its `inputKindOf` states. */
const isLines = (value: unknown): value is unknown[] => Array.isArray(value) && value.length > 0 && value.every((item) => item === null || typeof item !== "object");

/**
 * Encode a JS-literal composite sub-field value for the gwta form-input
 * argument. Always emits a literal, never a variable reference, because
 * callers pass JS scalars/arrays/objects, not haibun variable names. Plain
 * strings without embedded `"` use the quoted-arg form (haibun strips the
 * outer quotes); any value with inner `"` (JSON objects/arrays, strings
 * containing `"`) is emitted as bare-literal text that matches the gwta
 * placeholder's `(?:[^"]|"[^"]*")+?` branch and reaches `setValue.fill()`
 * byte-for-byte.
 *
 * Variable references, e.g. `id: "recordId"`, must be passed at the
 * top level of `params`, not nested inside a composite, since composite
 * sub-fields here are always literal.
 */
function encodeCompositeFieldLiteral(value: unknown): string {
	const text = typeof value === "string" ? value : JSON.stringify(value);
	if (text.includes('"')) return text;
	return JSON.stringify(text);
}

/** How long a step waits for the page to settle into a state, as `until {statement} within ${SETTLES_WITHIN}`. */
export const SETTLES_WITHIN = '"30s"';
/** How long a step waits for a model's reply. A turn makes several requests of its model and calls steps between them, so it takes longer than the page takes to settle. */
const REPLIES_WITHIN = '"120s"';

export function createStepUI(wp: WebPlaywright) {
	const { waitFor, click, setValue, selectionOption, press, type } = withAction(wp);

	/** Chooses `view` in the layout settings of a graph, one part of its form after another, as a person does: the diagram, then its type and its direction where it has them. */
	const chooseView = (view: ViewType): TKirejiStep[] =>
		FORM_PARTS.flatMap((part) => {
			const name = VIEW_FORMS[view][part];
			return name === undefined ? [] : [setValue({ what: `"${name}"`, field: T[FORM_CONTROLS[part].target] })];
		});

	/** Wait for the bar's pane to attach. The bar opens its pane from the address as the pane attaches, so once the pane's
	 *  header is on the page, whether the bar is open is settled, and a check of it doesn't race the address. */
	const actionsPaneAttached: TKirejiStep[] = [`in ${PANES.ACTIONS}, wait for ${T["browser-column"]}`];

	/** Ensure the actions bar is open: its pane's title opens a pane standing at its strip, and a click
	 *  on an open pane leaves the pane as it stands. Uses MODE_SELECT (always present when the bar is open, regardless of Ask
	 *  availability) so this works without an LLM provider. */
	const expandActionsBar: TKirejiStep[] = [...actionsPaneAttached, `in ${PANES.ACTIONS}, click ${T["pane-label"]}`, waitFor({ target: T["mode-select"] })];

	/** Close the actions bar: the minimize tap action, primed at the toolbar and applied by a press on the bar's own
	 *  output area. The press lands while the page swallows it (the tap-action capture), so the messages under it stay
	 *  untaken; the bar's view doesn't take minimize, so the pane does, and a docked pane's minimize closes it to its
	 *  strip. The gone-wait on MODE_SELECT is the proof of closing: the collapsed bar doesn't render the mode picker or
	 *  any other expanded child. Idempotent like expandActionsBar's mirror: each press is taken only where the bar stands
	 *  open. The open docked bar floats over lower content (e.g. a graph), so close it before interacting with the content
	 *  beneath it. */
	const ifExpanded = `if ${readAtOnce.present(T["mode-select"])} then `;
	const collapseActionsBar: TKirejiStep[] = [
		...actionsPaneAttached,
		...tapAction(T["tap-action-minimize"], ifExpanded),
		`${ifExpanded}click ${T["chat-output"]}`,
		`wait until ${T["mode-select"]} is gone`,
	];

	const enterStepMode: TKirejiStep[] = [...expandActionsBar, selectionOption({ option: '"Step"', field: T["mode-select"] }), waitFor({ target: T["step-select"] })];

	/** Open the actions bar and switch to Search mode, which holds the text the search reads. The page strip shows the type
	 *  the search reads, and its filters are settings the pane's control shows. Search is the default mode, so a fresh bar
	 *  is already here. */
	const enterSearchMode: TKirejiStep[] = [...expandActionsBar, selectionOption({ option: '"Search"', field: T["mode-select"] }), waitFor({ target: T["text-search"] })];

	/** Show the Index settings, which hold the type, its sub-searches, the class expression, the layout and the order. Column actions
	 *  stand on the active pane alone, so a press on the index's title activates and opens it first. Each later press is skipped where the
	 *  settings already show. */
	const ifSettingsHidden = `if not that ${readAtOnce.present(T["index-settings"])} then `;
	const showIndexSettings: TKirejiStep[] = [
		...activatePane(PANES.QUERY),
		`${ifSettingsHidden}in ${PANES.QUERY}, click ${T["pane-actions"]}`,
		`${ifSettingsHidden}click ${T["tap-action-settings"]}`,
		waitFor({ target: T["index-settings"] }),
	];

	/** Hide the Index settings through the index's Undo Settings, where they show, and wait until they are gone. */
	const hideIndexSettings: TKirejiStep[] = [
		`if ${readAtOnce.present(T["index-settings"])} then in ${PANES.QUERY}, click ${T["tap-undo"]("settings")}`,
		`wait until ${T["index-settings"]} is gone`,
	];

	/** Show the search's filters, which the Index settings hold: the values each field holds, and the class expression a reader
	 *  writes. */
	const showSearchFilters: TKirejiStep[] = [...showIndexSettings, waitFor({ target: T.expression })];

	/** Expand the actions-bar and switch to Ask mode. Symmetric to enterStepMode. */
	const enterAskMode: TKirejiStep[] = [...expandActionsBar, selectionOption({ option: '"Ask"', field: T["mode-select"] }), waitFor({ target: T["chat-input"] })];

	/** Open the question's settings directly, retaining an already open drawer. */
	const showChatSettings: TKirejiStep[] = [
		...enterAskMode,
		`if not that ${readAtOnce.present(T["session-select"])} then click ${T["question-settings"]}`,
		waitFor({ target: T["session-select"] }),
	];

	/** Open the agent questions go to: its model, the context it takes and its limits, retaining an already open drawer. */
	const showAgentSettings: TKirejiStep[] = [
		...enterAskMode,
		`if not that ${readAtOnce.present(T["context-limit"])} then click ${T["agent-settings"]}`,
		waitFor({ target: T["context-limit"] }),
	];

	/** Waits until the question sent has its reply: the ask pane isn't busy sending it, and the last message the transcript shows is
	 *  a completed response. It doesn't count replies, so a feature's questions can be reordered, added or removed. The busy state is
	 *  read again and again, since a turn can act on the reader's page, which a single wait on the page would hold until it ended. */
	const askReplied: TKirejiStep[] = [
		`until not that ${readAtOnce.present(typedTerm(DOMAIN_PAGE_LOCATOR, `${SHU_TAG.ASK}[${SHU_ATTR.ARIA_BUSY}]`))} within ${REPLIES_WITHIN}`,
		waitFor({ target: typedTerm(DOMAIN_PAGE_LOCATOR, `${lastChatMessage(`${SHU_TAG.CHAT_MESSAGE}:not([hidden])`)}:is(${CHAT_MESSAGE_MATCH.COMPLETED_REPLY})`) }),
	];

	/** Enter a prompt into the Ask area's chat-input whole, as one input, submit it, and wait for its reply. Keep curly braces out of
	 *  the prompt when the reply feeds `matches`: its `{var}` interpolation breaks on a model echoing braces back. */
	function askExchange(prompt: string): TKirejiStep[] {
		return [setValue({ what: `"${prompt}"`, field: T["chat-input"] }), click({ target: T["chat-submit"] }), ...askReplied];
	}

	/** Asks `question`, whose turn needs its reader's permission for a step, and waits until the page asks for it. The turn waits for the decision, so it has no reply yet. */
	const askNeedsPermission = (question: string): TKirejiStep[] => [
		setValue({ what: `"${question}"`, field: T["chat-input"] }),
		click({ target: T["chat-submit"] }),
		waitFor({ target: T["turn-allow"] }),
	];

	/** Allows the agent the steps the page asks for, in the conversation. The turn goes on with them, and the lines wait for its reply. */
	const stepAllowed: TKirejiStep[] = [click({ target: T["turn-allow"] }), ...askReplied];

	/** Allows what the page asks for, after which the turn needs another permission, which the page asks for in turn. */
	const stepAllowedNeedsAnother: TKirejiStep[] = [click({ target: T["turn-allow"] }), waitFor({ target: T["turn-allow"] })];

	/** Asks `question`, whose call needs an action no grant allows the agent, and allows the call's step, with which the turn goes on. */
	const askAllowed = (question: string): TKirejiStep[] => [...askNeedsPermission(question), ...stepAllowed];

	/** Wait until the transcript shows exactly `count` turns, the branch the conversation is on: the question that is
	 *  the nth shown is also the last one shown. */
	function askShowsTurns(count: number): TKirejiStep[] {
		const shown = CHAT_MESSAGE_MATCH.SHOWN_QUESTION;
		return [waitFor({ target: typedTerm(DOMAIN_PAGE_LOCATOR, `${nthChatMessage(shown, count)}:nth-last-child(1 of ${shown})`) })];
	}

	/** Wait until a turn states `statement` among the context it sent and the conversation it continued. The
	 *  statement is embedded in a single-quoted selector, so it may not hold a single quote. */
	function askStates(statement: string): TKirejiStep[] {
		if (statement.includes("'")) throw new Error(`askStates: "${statement}" holds a single quote, which ends the selector it is embedded in`);
		return [waitFor({ target: typedTerm(DOMAIN_PAGE_LOCATOR, `${targetSelector(T["chat-context"])}:has-text('${statement}')`) })];
	}

	/** Click the first row of the current shu-query result table; waits for the column-browser pane to appear. */
	const selectQueryFirstRow: TKirejiStep[] = [waitFor({ target: T["query-row-first"] }), click({ target: T["query-row-first"] }), waitFor({ target: T["browser-column"] })];

	// Per-method invocation counter. Each runStep call increments the next index
	// for that method so repeated invocations produce unique keys.
	const callIndexByMethod = new Map<string, number>();
	const nextCallIndex = (method: string): number => {
		const next = callIndexByMethod.get(method) ?? 0;
		callIndexByMethod.set(method, next + 1);
		return next;
	};

	/** Take the newest call of `method` out of the actions bar's history. The next call of the method takes its number, as the bar numbers it. */
	function dismissStepCall(method: string): TKirejiStep[] {
		const newest = (callIndexByMethod.get(method) ?? 0) - 1;
		if (newest < 0) throw new Error(`dismissStepCall: the feature calls ${method} from no form before this line. Run its form first`);
		callIndexByMethod.set(method, newest);
		return [click({ target: T["step-dismiss"](callKey(method, newest)) }), `wait until ${stepCall(method, newest)} is gone`];
	}

	/** The lines that run `method` from its form and read its outcome: its result where `refusedAs` is undefined, or else its refusal, whose
	 *  cause holds `refusedAs`. */
	function buildStepBody(
		method: string,
		refusedAs: string | undefined,
		params: Record<string, unknown> = {},
		{ chosen = {}, picked = {}, related = {} }: TPicked = {},
	): TKirejiStep[] {
		const callIndex = nextCallIndex(method);
		// An entry holds the text set into its input, or the lines of a list of scalars, which the form enters as a lines input.
		const expandedEntries: Array<[string, string | string[]]> = [];
		for (const [name, rawValue] of Object.entries(params)) {
			// Composite params (plain objects) decompose into one entry per
			// sub-field. Scalars in the composite are JSON-quoted (haibun
			// strips quotes, setValue.fill types the value). Arrays/objects
			// are passed as bare JSON text: the bare-literal branch of the
			// gwta placeholder accepts non-`"` chars and `"…"` pairs, so
			// `["A","B"]` captures cleanly.
			const isComposite = rawValue !== null && typeof rawValue === "object" && !Array.isArray(rawValue);
			if (isComposite) {
				for (const [subName, subValue] of Object.entries(rawValue as Record<string, unknown>)) {
					expandedEntries.push([`${name}-${subName}`, isLines(subValue) ? subValue.map(encodeCompositeFieldLiteral) : encodeCompositeFieldLiteral(subValue)]);
				}
			} else if (typeof rawValue === "string") {
				expandedEntries.push([name, rawValue]);
			} else {
				expandedEntries.push([name, encodeCompositeFieldLiteral(rawValue)]);
			}
		}
		// A list's form shows one row, so an entry of a later row, `<list>-<row>-<field>`, first adds rows with the list's add control, as a
		// person does, until the list holds that row.
		const rowsHeld = new Map<string, number>();
		const rowsFor = (name: string): TKirejiStep[] => {
			const [, list, row] = ROW_ENTRY.exec(name) ?? [];
			if (list === undefined || row === undefined) return [];
			const held = rowsHeld.get(list) ?? 1;
			rowsHeld.set(list, Math.max(held, Number(row) + 1));
			return Array.from({ length: Math.max(0, Number(row) + 1 - held) }, () => click({ target: T["step-row"](`${callKey(method, callIndex)}-${list}`) }));
		};
		// Lines are entered as a person types them: the first set into the input, each further one after a new line.
		const enterLine =
			(field: string) =>
			(line: string, at: number): TKirejiStep[] =>
				at === 0 ? [setValue({ what: line, field })] : [press({ key: '"Enter"' }), type({ text: line })];
		const enter = (field: string, value: string | string[]): TKirejiStep[] => (typeof value === "string" ? [setValue({ what: value, field })] : value.flatMap(enterLine(field)));
		const runTarget = stepRun(method, callIndex);
		const callTarget = stepCall(method, callIndex);
		// The call's outcome is read through a variable, since the call's target is keyed.
		const callNamed = `${method} call ${callIndex}`;
		// The form states its call's outcome once the call ends, whichever it is, so the wait returns as soon as the outcome lands,
		// and the read of which outcome it is fails at once where the other shows.
		const body: TKirejiStep[] = [
			namedTarget(callNamed, callTarget),
			click({ target: T["step-select"] }),
			setValue({ what: `"${method}"`, field: T["step-select"] }),
			press({ key: '"Enter"' }),
			// A choice comes first: the form then requests what follows from it, such as the fields of the record's type.
			...Object.entries(chosen).flatMap(([name, option]) => [
				waitFor({ target: stepInput(method, callIndex, name) }),
				selectionOption({ option: `"${option}"`, field: stepInput(method, callIndex, name) }),
			]),
			// A record a parameter takes is picked by its title from the records the form offers.
			...Object.entries(picked).flatMap(([name, title]) => pickFromCombobox(stepInput(method, callIndex, name), title)),
			...Object.entries(related).flatMap(([param, relations]) => Object.entries(relations).flatMap(([relation, record]) => relate(method, callIndex, param, relation, record))),
			...(expandedEntries.length > 0
				? [
						waitFor({ target: stepInput(method, callIndex, itemAt(expandedEntries, 0)[0]) }),
						...expandedEntries.flatMap(([name, value]) => [...rowsFor(name), ...enter(stepInput(method, callIndex, name), value)]),
					]
				: [waitFor({ target: runTarget })]),
			click({ target: runTarget }),
			carries(callNamed, SHU_ATTR.CALL_OUTCOME),
			`variable ${callNamed}.attribute.${SHU_ATTR.CALL_OUTCOME} is "${refusedAs === undefined ? CALL_OUTCOME.result : CALL_OUTCOME.error}"`,
			...(refusedAs === undefined ? [] : [holdsText(T["refusal-cause"], refusedAs, callNamed)]),
		];
		return body;
	}

	/** The lines that add `relation` to the record whose data the parameter `param` takes, and pick the record it reaches. */
	function relate(method: string, callIndex: number, param: string, relation: string, { type, title }: TRelated): TKirejiStep[] {
		const offer = T["step-relation"](`${callKey(method, callIndex)}-${param}`);
		const row = `${param}-${relation}-0`;
		const typed = type === undefined ? [] : [selectionOption({ option: `"${type}"`, field: stepInput(method, callIndex, `${row}-persistedAs`) })];
		return [
			waitFor({ target: offer }),
			setValue({ what: `"${relation}"`, field: offer }),
			...typed,
			...pickFromCombobox(stepInput(method, callIndex, type === undefined ? row : `${row}-id`), title),
		];
	}

	/** Run a step from its form, with what a reader picks in it, and see it pass. */
	function passesStepForm(method: string, params: Record<string, unknown> = {}, picks: TPicked = {}): TKirejiStep[] {
		return buildStepBody(method, undefined, params, picks);
	}

	/** Run a step from its form, with what a reader picks in it, and see it refused, with a cause that holds `cause`. */
	function failsStepForm(method: string, cause: string, params: Record<string, unknown> = {}, picks: TPicked = {}): TKirejiStep[] {
		return buildStepBody(method, cause, params, picks);
	}

	/** Wayfare form: switching to step mode + the step-caller mechanics run as hidden substeps, so the document shows one declarative line per call (e.g. "the root recipe is created"), shown after the steps run. Entering step mode is idempotent, so callers never add it themselves. */
	function willPassStepForm(as: string, method: string, params: Record<string, unknown> = {}): { setup: TKirejiStep[]; call: TKirejiStep[] } {
		return wayfare(as, ...enterStepMode, ...buildStepBody(method, undefined, params));
	}

	/**
	 * Pick a value from a <shu-combobox> by the page target its input states. Assumes the control is on screen, compose with
	 * `expandActionsBar` when starting from a collapsed actions bar. Waits for the control to advertise that its
	 * options have loaded (`shu:combobox-ready`, keyed by the input's target), focuses it, types the value to filter, then
	 * Enter to pick.
	 *
	 * Waiting on the readiness marker rather than a rendered option is what keeps this reliable: the marker is
	 * attachment-checked and survives every render, whereas the dropdown list is a transient element the control
	 * tears down and rebuilds on each focus/blur/repaint. Enter picks from the control's filtered options in state, so
	 * the choice never depends on the ephemeral list being on screen; a blind Enter before the catalog loads would
	 * silently no-op, which the readiness wait rules out.
	 */
	function pickFromCombobox(target: string, value: string): TKirejiStep[] {
		return [waitFor({ target: T["combobox-ready"](target) }), click({ target }), setValue({ what: `"${value}"`, field: target }), press({ key: '"Enter"' })];
	}

	/** Pick the type the index reads from the type control of its settings, which close again after the pick. */
	function selectGraphLabel(label: string): TKirejiStep[] {
		return [...showIndexSettings, ...pickFromCombobox(T["type-select"], label), ...hideIndexSettings];
	}

	/** Pick the type the page searches, which the Index settings hold, and open the bar in Search mode, where the text to search that
	 *  type for stands. */
	function chooseGraphLabel(label: string): TKirejiStep[] {
		return [...selectGraphLabel(label), ...enterSearchMode];
	}

	return {
		enterStepMode,
		enterSearchMode,
		showSearchFilters,
		showIndexSettings,
		hideIndexSettings,
		enterAskMode,
		showChatSettings,
		showAgentSettings,
		expandActionsBar,
		collapseActionsBar,
		askExchange,
		askReplied,
		stepAllowed,
		stepAllowedNeedsAnother,
		askNeedsPermission,
		askAllowed,
		askShowsTurns,
		askStates,
		selectQueryFirstRow,
		passesStepForm,
		failsStepForm,
		dismissStepCall,
		willPassStepForm,
		chooseView,
		chooseGraphLabel,
		selectGraphLabel,
		pickFromCombobox,
	};
}
