/**
 * <shu-permissions>: what this reader may do here, and the authority behind it.
 *
 * A reader who is refused something needs to see why, and an operator deciding on an agent's request needs to see what
 * they themselves hold. Three things show that: the key this page signs as, the actions delegated to it, and the
 * principals this deployment holds.
 *
 * Shown from the access indicator, beside the control that selects records by the level they are stored at: the actions this
 * page holds limit what it may read, and the selection chooses among those records, so a reader sees both in one place.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { property } from "lit/decorators.js";
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { disclosure, shuBaseStyles } from "./styles.js";
import { PermissionsSchema } from "../../domains/schemas.js";
import { AuthorityController, type TAuthority } from "../controllers/authority-controller.js";
import { AccessQueryLevelSchema, PRINCIPAL_LABEL, principalAddress } from "@haibun/core/lib/domains/resources.js";
import { actionRef, refTpl, recordRef, typeRef } from "./shu-ref.js";
import type { TRef } from "../derivations/markdown.js";
import { levelsChosen } from "../derivations/access.js";
import { LoadController } from "../controllers/load-controller.js";
import { onHashChanged } from "../controllers/hash-controller.js";
import { appAccessLevel, selectAccessLevel } from "../controllers/view-query-controller.js";
import { loadTpl } from "./load-renders.js";
import { emptyState } from "./empty-state.js";
import "./shu-page-key.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";
import { optionTpl } from "./option.js";

/** What the control of the level states of what a choice does. */
const READ_LEVEL_TITLE = "Shows the records stored at exactly the chosen level. The actions this page holds limit which records it can read, whatever the choice.";

/** What the access indicator shows beside the level, and the event carrying it: one count per thing this panel lists. */
export const PERMISSIONS_SUMMARY = "permissions-summary";
export type TPermissionsSummary = { holds: number; principals: number };
export const summaryOf = (held: TAuthority): TPermissionsSummary => ({ holds: held.holds.length, principals: held.principals.length });

/** What the panel states where nothing was delegated to the page's key. */
export const NO_DELEGATION = "This page's key doesn't hold a delegation.";
/** Who delegates an action to a page. */
const delegatedByTpl = (): TemplateResult => html`A ${typeRef(PRINCIPAL_LABEL)} that holds an action delegates it to a page's key.`;

export class ShuPermissions extends ShuElement<typeof PermissionsSchema> {
	static override persistFields = ["principalsOpen", "actionsOpen"] as const;

	#authority = new AuthorityController(this);
	/** What holds here, read when the panel connects. */
	readonly #held = new LoadController<TAuthority>(this, () => this.#authority.readOutcome());
	/** How many items await the reader's decision, and the reference that leads to them. Set by the host, which receives
	 *  it from whichever extension reports it, before or after the panel opens: the panel states the count in a row of its own beside
	 *  the access level, and renders again as the count arrives. */
	@property({ attribute: false }) accessor awaiting = 0;
	@property({ attribute: false }) accessor awaitingRef: TRef | null = null;
	/** The change requests that await the reader's decision, announced at once as they arrive. */
	readonly #awaits = new AnnounceController(this, POLITENESS.assertive);

	static observedHtmlAttributes = [];

	constructor() {
		super(PermissionsSchema, { principalsOpen: false, actionsOpen: false });
	}

	/** A reading of this deployment's authority is part of what a model reads, so it summarizes as what it shows. */
	summarizeForContext(): TLinkedData | null {
		const held = this.#held.page;
		return held === undefined ? null : { "@type": "ShuPermissions", holds: held.holds, principals: held.principals.length };
	}

	static styles = [
		shuBaseStyles,
		// It shares the corner popover with the level control, so it takes only the room it needs: a section a reader opens
		// scrolls within the panel rather than growing it past what is behind it.
		// The level reads on one line with what it bounds, since it is the first thing this panel shows.
		// An alert a reader cannot miss: the accent as its ground rather than its text, so it reads as a state of the panel and
		// not another line in it.
		css`
		:host { display: block; color: var(--shu-fg); font-size: var(--shu-font-sm); width: 20rem; max-width: 100%; max-height: 40vh; overflow-y: auto; user-select: text; }
		h3 { font-size: var(--shu-font-sm); margin: var(--shu-space-2) 0 var(--shu-space-1); }
		ul { margin: 0; padding-left: var(--shu-space-4); }
		li { margin-bottom: var(--shu-space-1); }
		.holds { list-style: none; padding-left: 0; }
		.action { border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); padding: 0 var(--shu-space-2); font: inherit; font-size: var(--shu-font-sm); color: inherit; background: none; cursor: pointer; }
		.action:hover { background: var(--shu-bg-hover); }
		.level { display: flex; align-items: center; gap: var(--shu-space-2); }
		.level label { color: var(--shu-fg-muted); }
		.awaiting-row { display: flex; align-items: center; gap: var(--shu-space-2); margin-top: var(--shu-space-2); padding: var(--shu-space-2) var(--shu-space-3); border-radius: var(--shu-radius); background: var(--shu-accent); color: var(--shu-bg); font-weight: 600; }
		.awaiting-row .awaiting-count { font-size: 1.2em; }
		.awaiting-row shu-ref { --shu-accent: var(--shu-bg); }
		.awaiting-row[hidden] { display: none; }
	`,
	];

	protected onConnected(): void {
		this.autoTeardown(onHashChanged(() => this.requestUpdate()));
		void this.read();
	}

	/** What the deployment holds about itself: what this reader holds and its principals. Reported upward each time it is
	 *  read, so the indicator that summarises this panel counts what the panel is showing rather than what it found once. */
	private async read(): Promise<void> {
		await this.#held.run();
		const held = this.#held.page;
		if (held !== undefined) this.dispatchEvent(new CustomEvent(PERMISSIONS_SUMMARY, { detail: summaryOf(held), bubbles: true, composed: true }));
	}

	/**
	 * An action, as what granted it. A reader holds what it holds by a delegation this deployment records, so the action
	 * opens that record, and from there what it was delegated from and on to its root. An action this deployment didn't record,
	 * such as one allowed without a delegation, is still named, since a reader holds it either way.
	 */
	private grantedAt(held: TAuthority, action: TAction): TemplateResult {
		const grantedBy = held.grantedBy[action];
		if (grantedBy) return recordRef({ persistedAs: grantedBy.persistedAs, id: grantedBy.id }, action, pageConcern("permissions-held"));
		return html`<span class="action">${actionRef(action)}</span>`;
	}

	render(): TemplateResult {
		return html`
			<div class="level">
				<label for="read-level">Records stored at</label>
				<select id="read-level" data-concern=${SHU_CONCERNS["read-level"]} title=${READ_LEVEL_TITLE} @change=${(e: Event) => selectAccessLevel(AccessQueryLevelSchema.parse((e.target as HTMLSelectElement).value))}>
					${AccessQueryLevelSchema.options.map((level) => optionTpl(level, appAccessLevel(), levelsChosen(level)))}
				</select>
			</div>

			<div class="awaiting-row" ?hidden=${this.awaiting <= 0}>
				<span class="awaiting-count">${this.awaiting}</span>
				<span>${this.#awaits.holds(this.awaiting <= 0 ? "" : this.awaiting === 1 ? "change request awaits your decision" : "change requests await your decision")}</span>
				${this.awaitingRef === null ? nothing : refTpl(this.awaitingRef, "read them", pageConcern("permissions-awaiting"))}
			</div>
			${loadTpl(this.#held, html`Reading this page's key and permissions`, (held) => this.renderHeld(held))}
		`;
	}

	/** What holds here: the key the page signs as, what it may do and by what grant, and the principals. */
	private renderHeld(held: TAuthority): TemplateResult {
		const { controller, holds, principals } = held;
		return html`
			<h3>Signs as</h3>
			${
				controller
					? html`<shu-page-key controller=${controller}></shu-page-key>`
					: emptyState({ message: "This page has no key, so it may do only what needs no delegation here.", next: delegatedByTpl() })
			}

			${disclosure("Held actions", html`<ul class="holds">${holds.map((action) => html`<li>${this.grantedAt(held, action)}</li>`)}</ul>`, this.state.actionsOpen, {
				count: holds.length,
				onToggle: (actionsOpen) => this.setState({ actionsOpen }),
				concern: pageConcern("permissions-actions"),
			})}
			${controller && holds.length === 0 ? emptyState({ message: NO_DELEGATION, next: delegatedByTpl() }) : nothing}
			${disclosure(
				"Principals",
				html`<ul>${principals.map((principal) => html`<li>${recordRef(principalAddress(principal.id), principal.id)}</li>`)}</ul>`,
				this.state.principalsOpen,
				{ count: principals.length, onToggle: (principalsOpen) => this.setState({ principalsOpen }), concern: pageConcern("permissions-principals") },
			)}
		`;
	}
}

defineElement(SHU_TAG.PERMISSIONS, ShuPermissions);
