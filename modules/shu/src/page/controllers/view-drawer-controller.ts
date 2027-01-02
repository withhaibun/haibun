import type { ReactiveController, TemplateResult } from "lit";
import { SHU_TARGETS, type TPageConcern } from "../../domains/concern-targets.js";
import { concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_EVENT } from "../../domains/elements.js";
import type { TControllerHost } from "../components/controller-host.js";
import type { TSymbol } from "@haibun/core/lib/domains/symbols.js";
import { consumeColumnPane, type TColumnPane } from "./column-pane-context.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** What a view reports of one of its drawers. `from` identifies the drawer, since a view may hold several. */
export type TViewDrawerUpdate =
	| { owner: HTMLElement; from: ViewDrawerController; shown: false }
	| { owner: HTMLElement; from: ViewDrawerController; shown: true; title: string; control: HTMLElement; content: () => TemplateResult; close: () => void };

/** `symbol` marks a drawer that holds something other than the view's settings, which opens from its own toggle wherever the view stands. */
type TViewDrawerOptions = { concern: TPageConcern; title: string; symbol?: TSymbol; shown: () => boolean; setShown: (shown: boolean) => void; content: () => TemplateResult };

/** The toggle that opens a view's settings where a pane doesn't host the view. */
export type TViewSettingsToggle = { concern: TPageConcern; symbol: TSymbol; title: string; expanded: boolean; press: () => void };

/** Renders a view's settings in the page's shared drawer. The view retains its state and its control handlers. In a pane, the
 *  settings tap action shows them, and the drawer opens from the active title bar's Undo Settings, the one settings control there,
 *  which closes them. Where a pane doesn't host the view, and for a drawer with a symbol of its own, the view renders the toggle in its
 *  own content. */
export class ViewDrawerController implements ReactiveController {
	#host: TControllerHost;
	/** The pane that hosts the view, through the shadow roots between them. */
	readonly #hostingPane: ReturnType<typeof consumeColumnPane>;
	#options: TViewDrawerOptions;
	#shown = false;

	constructor(host: TControllerHost, options: TViewDrawerOptions) {
		this.#host = host;
		this.#options = options;
		this.#hostingPane = consumeColumnPane(host);
		host.addController(this);
	}

	toggle = (): void => this.#options.setShown(!this.#options.shown());

	/** The toggle, which the view renders where a pane doesn't host it. */
	get settingsToggle(): TViewSettingsToggle {
		return {
			concern: this.#options.concern,
			symbol: this.#options.symbol ?? SHU_SYMBOLS.settings,
			title: this.#options.title,
			expanded: this.#options.shown(),
			press: this.toggle,
		};
	}

	/** Whether a pane hosts the view, whose settings tap action then shows the settings. */
	get inPane(): boolean {
		return this.#pane() !== undefined;
	}

	hostUpdated(): void {
		const shown = this.#options.shown();
		if (!shown && !this.#shown) return;
		this.#shown = shown;
		if (!shown) return this.#report({ owner: this.#host, from: this, shown: false });
		const pane = this.#pane();
		// The settings are open only while the pane shows the view's controls.
		if (pane !== undefined && !pane.showsViewControls) return this.#close();
		if (this.#reportShown(pane)) return;
		// The pane renders its title bar after the view's state changes, so the toggle may be read only once it has.
		if (pane === undefined) throw this.#controlMissing();
		void pane.updateComplete.then(() => {
			if (this.#options.shown() && this.#host.isConnected && !this.#reportShown(pane)) throw this.#controlMissing();
		});
	}

	/** Reports the drawer shown from its control, the pane's Undo Settings or the view's toggle, where it is rendered. */
	#reportShown(pane: TColumnPane | undefined): boolean {
		const selector = pane === undefined ? concernSelector(this.#options.concern) : targetSelector(SHU_TARGETS["tap-undo"]("settings"));
		const control = (pane ?? this.#host).renderRoot.querySelector<HTMLElement>(selector);
		if (control !== null) this.#report({ owner: this.#host, from: this, shown: true, title: this.#options.title, control, content: this.#options.content, close: this.#close });
		return control !== null;
	}

	#controlMissing(): Error {
		return new Error(`The settings drawer of ${this.#host.localName} requires its opening control; render it before opening the drawer`);
	}

	hostDisconnected(): void {
		if (!this.#shown) return;
		this.#shown = false;
		// A disconnected element's event doesn't reach the document.
		document.dispatchEvent(new CustomEvent<TViewDrawerUpdate>(SHU_EVENT.VIEW_DRAWER, { detail: { owner: this.#host, from: this, shown: false } }));
		this.#close();
	}

	/** The pane whose title bar opens the drawer: the one that hosts the view as its column's own view, undefined where the view isn't one or
	 *  the drawer opens from its own toggle. */
	#pane(): TColumnPane | undefined {
		if (this.#options.symbol !== undefined) return undefined;
		const pane = this.#hostingPane.value;
		return pane?.columnView === this.#host ? pane : undefined;
	}

	#close = (): void => {
		if (this.#options.shown()) this.#options.setShown(false);
	};

	#report(detail: TViewDrawerUpdate): void {
		this.#host.dispatchEvent(new CustomEvent<TViewDrawerUpdate>(SHU_EVENT.VIEW_DRAWER, { detail, bubbles: true, composed: true }));
	}
}
