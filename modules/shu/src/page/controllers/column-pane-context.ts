/**
 * The column pane that hosts a view, as the pane provides it to the views in it (`ColumnPaneContext`), so a view reads its pane
 * through the shadow roots between them rather than walking the document by the pane's tag. The context's key is `Symbol.for`'s,
 * so a view of each bundle finds the pane that hosts it.
 */
import { ContextConsumer, ContextProvider, createContext } from "@lit/context";
import type { ReactiveControllerHost } from "lit";
import { SHU_EVENT } from "../../domains/elements.js";
import type { TScrolledPart } from "../domains/entry-places.js";
import type { TStatesAccess } from "./pane-access-controller.js";

/** What a view reads of the pane that hosts it: its column's own view, whether it shows that view's controls, its rendering, and
 *  the calls that open it, title it and give it a part of a view that scrolls. */
export type TColumnPane = HTMLElement & {
	readonly columnView: Element | undefined;
	readonly showsViewControls: boolean;
	readonly updateComplete: Promise<boolean>;
	readonly renderRoot: HTMLElement | DocumentFragment;
	/** Takes the steps its views offer and the refusals they draw, by which the pane states what it requires. */
	readonly access: TStatesAccess;
	open(): void;
	/** Opens the pane for what the page's address names, unless the reader returned to where they had closed it. */
	openAtArrival(): void;
	/** Takes `part`, which the element of the concern `name` scrolls, and returns the reader to where they were in it. Returns the call that lets it go. */
	scrolls(name: string, part: TScrolledPart): () => void;
	requestUpdate(): void;
};

export const ColumnPaneContext = createContext<TColumnPane>(Symbol.for("haibun.shu.column-pane"));

type TPaneHost = HTMLElement & ReactiveControllerHost;

/** Provides `pane` to the views it hosts. */
export const provideColumnPane = (pane: TColumnPane & ReactiveControllerHost): ContextProvider<typeof ColumnPaneContext> =>
	new ContextProvider(pane, { context: ColumnPaneContext, initialValue: pane });

/** Reads the pane that hosts `host`, undefined outside a pane. */
export const consumeColumnPane = (host: TPaneHost): ContextConsumer<typeof ColumnPaneContext, TPaneHost> => new ContextConsumer(host, { context: ColumnPaneContext });

/** Titles the pane that hosts a view by `label`, as its view read it. The page titles the pane, which the event reaches. */
export const relabelColumnPane = (pane: TColumnPane, label: string): void => {
	pane.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_RELABEL, { detail: { label }, bubbles: true, composed: true }));
};
