/** The page's shared state, without its store, registry or transport composition. */
import { Machine, machine, type TMove } from "@haibun/core/lib/machines/machine.js";
import type { TDelegation } from "@haibun/core/lib/domains/actions.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { SharedCell } from "../adapters/shared-cell.js";
import { pagePinned } from "../adapters/page-held.js";
import { INITIAL_SUBJECT, transition as subjectTransition, type TSubjectEvent, type TSubjectState } from "../machines/current-subject.js";
import { INITIAL_TAP_ACTION, tapActionTransition, type TTapActionEvent, type TTapActionState } from "../machines/tap-action.js";
import type { TDockedPane, TPointedRecord, TStripPane } from "../domains/page-state.js";
import { NO_PLACES, type TPlaces } from "../domains/entry-places.js";
import { INITIAL_ROUTE, type TRouteState } from "../domains/route.js";
import type { TPageContext } from "../../domains/schemas.js";
import type { TEmbeddedPageView } from "../../domains/embedding.js";
import type { TPageDrawer } from "../domains/settings.js";
import type { TTitleHeld } from "../domains/page-state.js";
import { NOTHING_SELECTED_LABEL } from "../../domains/elements.js";
import type { TSelectOption } from "../derivations/catalog.js";

const TAP_ACTION_KEY = "__SHU_TAP_ACTION__";
const SUBJECT_STATE_KEY = "currentSubject";
const SUBJECT_MOVES_KEY = `${SUBJECT_STATE_KEY}:moves`;

declare global {
	interface TShuPageValues {
		[TAP_ACTION_KEY]: Machine<TTapActionState, TTapActionEvent>;
	}
	interface TShuPageCells {
		route: TRouteState;
		currentSubject: TSubjectState;
		"currentSubject:moves": TMove<TSubjectState, TSubjectEvent> | null;
		timeCursor: number | null;
		activePane: string | null;
		returnedPlaces: TPlaces;
		pageContext: TPageContext | null;
		pageDrawer: TPageDrawer | null;
		columnActionsPane: string | null;
		shownLinks: Readonly<Record<string, string>>;
		liveCallsIn: string | null;
		dockedPane: TDockedPane | null;
		pageTrail: string;
		pageStatus: string;
		selectValues: Readonly<Record<string, Record<string, TSelectOption[]>>>;
		stripPanes: ReadonlyArray<TStripPane>;
		embeddedPageView: TEmbeddedPageView | null;
		givenDelegation: TDelegation | null;
		conversationTarget: TIndividualAddress | null;
		pointedRecord: TPointedRecord | null;
		contextLimit: number | null;
		recordTitles: Readonly<Record<string, TTitleHeld>>;
	}
}

/** The current-subject machine, whose state and moves each view reads across bundles. */
export const subjectMachine = new Machine(new SharedCell(SUBJECT_STATE_KEY, INITIAL_SUBJECT), new SharedCell(SUBJECT_MOVES_KEY, null), subjectTransition);

/** The page's route, which the browser's address states and `pipelines/route.ts` alone sets. */
export const pageRoute = new SharedCell("route", INITIAL_ROUTE);

/** The page's time cursor, or null where the page follows actuality as it happens. */
export const timeCursor = new SharedCell("timeCursor", null);

/** The column key of the active pane, or null where the query pane is active. */
export const activePane = new SharedCell("activePane", null);

/** Where the reader was in each pane at the entry of the history that Back, Forward or a reload returned them to, which each pane takes as it opens and at each
 *  return. `pipelines/entry-places.ts` alone sets it. */
export const returnedPlaces = new SharedCell("returnedPlaces", NO_PLACES);

/** What the active view presents, or null until a view states its context. */
export const pageContext = new SharedCell("pageContext", null);

/** The content of the one top-layer drawer, shared by its opening controls. */
export const pageDrawer = new SharedCell("pageDrawer", null);

/** The address each step's end the page followed returned for a view, by the step's path, which the call that returned it offers as a link. */
export const shownLinks = new SharedCell("shownLinks", {});

/** The actuality feature that records the calls of the turns this page sends, or null before a turn of the page made a call. A step's path names a
 *  record within it alone. */
export const liveCallsIn = new SharedCell("liveCallsIn", null);

/** The key of the pane whose column actions are open. */
export const columnActionsPane = new SharedCell("columnActionsPane", null);

/** The pane docked along the bottom of the page, or null while the dock is empty. */
export const dockedPane = new SharedCell("dockedPane", null);

/** What the page's breadcrumb names first. */
export const pageTrail = new SharedCell("pageTrail", NOTHING_SELECTED_LABEL);

/** The page's status, which the page strip presents. */
export const pageStatus = new SharedCell("pageStatus", "");

/** The options each type's sub-search fields offer. */
export const selectValues = new SharedCell("selectValues", {});

/** The panes the column strip holds, in their order. */
export const stripPanes = new SharedCell("stripPanes", []);

/** The page open in an embedding window, as that window last posted it. */
export const embeddedPageView = new SharedCell("embeddedPageView", null);

/** The delegation the embedding page last gave this page's key. */
export const givenDelegation = new SharedCell("givenDelegation", null);

/** The record of the model the next question is sent to, whose type's conversation carries the turn, or null until one is chosen. */
export const conversationTarget = new SharedCell("conversationTarget", null);

/** What the link the reader points at names, which each graph of the page hovers, or null where they point at no such link. `followPointedLinks` alone sets it. */
export const pointedRecord = new SharedCell("pointedRecord", null);

/** The most tokens of its model's window the reader lets a question use, or null where the model's window alone limits it. */
export const contextLimit = new SharedCell("contextLimit", null);

/** The titles of the records the page names and doesn't show, by their keys. `controllers/record-titles-controller.ts` alone sets it. */
export const recordTitles = new SharedCell("recordTitles", {});

/** Returns the page's primed tap action machine. */
export const pageTapAction = (): Machine<TTapActionState, TTapActionEvent> => pagePinned(TAP_ACTION_KEY, () => machine(INITIAL_TAP_ACTION, tapActionTransition));
