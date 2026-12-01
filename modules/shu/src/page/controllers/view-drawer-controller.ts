import type { ReactiveController, TemplateResult } from "lit";
import { SHU_EVENT } from "../../domains/elements.js";
import type { TControllerHost } from "../components/controller-host.js";

export type TViewDrawerUpdate = { owner: HTMLElement; shown: false } | { owner: HTMLElement; shown: true; control: HTMLElement; content: () => TemplateResult; close: () => void };

type TViewDrawerOptions = { testId: () => string; shown: () => boolean; setShown: (shown: boolean) => void; content: () => TemplateResult };

/** Renders a view's settings in the page's shared drawer. The view retains its state and its control handlers. */
export class ViewDrawerController implements ReactiveController {
	#host: TControllerHost;
	#options: TViewDrawerOptions;
	#shown = false;

	constructor(host: TControllerHost, options: TViewDrawerOptions) {
		this.#host = host;
		this.#options = options;
		host.addController(this);
	}

	toggle = (): void => this.#options.setShown(!this.#options.shown());

	hostUpdated(): void {
		const shown = this.#options.shown();
		if (!shown && !this.#shown) return;
		this.#shown = shown;
		if (!shown) return this.#report({ owner: this.#host, shown: false });
		const testId = this.#options.testId();
		const control = this.#host.renderRoot.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
		if (control === null) throw new Error(`The settings drawer requires its opening control ${testId}; render it before opening the drawer`);
		this.#report({ owner: this.#host, shown: true, control, content: this.#options.content, close: this.#close });
	}

	hostDisconnected(): void {
		if (!this.#shown) return;
		this.#shown = false;
		// A disconnected element's event doesn't reach the document.
		document.dispatchEvent(new CustomEvent<TViewDrawerUpdate>(SHU_EVENT.VIEW_DRAWER, { detail: { owner: this.#host, shown: false } }));
		this.#close();
	}

	#close = (): void => {
		if (this.#options.shown()) this.#options.setShown(false);
	};

	#report(detail: TViewDrawerUpdate): void {
		this.#host.dispatchEvent(new CustomEvent<TViewDrawerUpdate>(SHU_EVENT.VIEW_DRAWER, { detail, bubbles: true, composed: true }));
	}
}
