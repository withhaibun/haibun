/**
 * <shu-permissions>: what this page holds, and what it may do by it.
 *
 * A reader who is refused something needs to see why, and an operator deciding on an agent's request needs to see what
 * they themselves hold. The panel shows the key this page signs as, and each category of what a proof of the page's starts from: identities, actions and capabilities, credentials,
 * facts, open work, and what isn't settled. It leads to what steps reach from there, which is the forward direction of the Unification view.
 *
 * Shown from the access indicator, beside the control that selects records by the level they are stored at: the actions this
 * page holds limit what it may read, and the selection chooses among those records, so a reader sees both in one place.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { property } from "lit/decorators.js";
import { ActionSchema, type TAction } from "@haibun/core/lib/domains/actions.js";
import { HOLDING_SAID, SHU_TAG } from "../../domains/elements.js";
import { MORE_ACCESS_SAID, PHRASE } from "../../domains/guide.js";
import type { TIdentity, TIdentityKind } from "../derivations/identity.js";
import { instantSaid } from "../controllers/clock-controller.js";
import { deploymentPairingPage } from "../controllers/hydration-controller.js";
import { pairingTpl } from "./pairing-link.js";
import { MEANING_SAID, phraseTpl } from "./phrase.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { disclosure, listWith, SHU_ACCENT_CSS, shuBaseStyles } from "./styles.js";
import { PermissionsSchema } from "../../domains/schemas.js";
import { AuthorityController, type TAuthority } from "../controllers/authority-controller.js";
import { HOLDING } from "@haibun/core/lib/domains/holding.js";
import type { THeldCategory, THeldDomain, THeldRecord } from "@haibun/core/lib/domains/holdings.js";
import { AccessQueryLevelSchema, principalAddress } from "@haibun/core/lib/domains/resources.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { hashWithColumns } from "../derivations/address.js";
import { graphRoute } from "../derivations/graph-shown.js";
import { builtInScenes } from "../graph/controllers/scenes-controller.js";
import { countSaid, type THoldingCounts } from "../derivations/holding-said.js";
import { heldWithOpen, HoldingsController } from "../controllers/holdings-controller.js";
import { persistedTypeOf } from "../controllers/registry-controller.js";
import { CHAINING, CHAINING_PARAM } from "../domains/route.js";
import { linkTpl } from "./ref-navigation.js";
import { actionRef, refTpl, recordRef, typeRef } from "./shu-ref.js";
import type { TRef } from "../derivations/markdown.js";
import { levelsChosen } from "../derivations/access.js";
import { LoadController } from "../controllers/load-controller.js";
import { appAccessLevel, selectAccessLevel } from "../controllers/view-query-controller.js";
import { loadTpl, refusalTpl } from "./load-renders.js";
import "./shu-page-key.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";
import { optionTpl } from "./option.js";

/** What the control of the level states of what a choice does. */
const READ_LEVEL_TITLE = PHRASE.level.means;

/** The event by which the panel gives the access indicator what it read, so the indicator counts what the panel shows. */
export const HOLDINGS_READ = "holdings-read";
/** What a category states where the panel lists nothing in it. */
export const NOTHING_HELD = "None that you can read.";
/** The text of the link to the forward direction of the Unification view. */
export const FORWARD_SAID = "See what you can do next";
/** The text of the link to the authority scene. */
export const AUTHORITY_SAID = "See who gave which permission to whom";

/** A record held, and the verdict it is held at with why where it isn't settled. */
const recordTpl = ({ persistedAs, id, title, verdict, why }: THeldRecord): TemplateResult =>
	html`${recordRef({ persistedAs, id }, title)}${verdict === undefined ? nothing : html` <span class="none">${verdict}: ${why}</span>`}`;

/** A row of what the identity allows. */
const allowsTpl = (name: string, what: string): TemplateResult => html`<dt>${name}</dt><dd>${what}</dd>`;

/** Who the page is taken for, what that allows and until when, and how to get more where there is more to get. */
function identityTpl({ kind, person, until, reads, unread, everyStep }: TIdentity): TemplateResult {
	const whole = everyStep && unread.length === 0;
	return html`<section data-concern=${SHU_CONCERNS.identity}>
		<h2>${phraseTpl(kind)}</h2>
		<p>${PHRASE[kind].means}</p>
		<dl>
			${person === undefined ? nothing : html`<dt>Recorded as</dt><dd>${recordRef(principalAddress(person), person)}</dd>`}
			${allowsTpl("You can read", reads.length === 0 ? "nothing" : `${reads.join(", ")} records`)}
			${unread.length === 0 ? nothing : allowsTpl("Hidden from you", `${unread.join(", ")} records`)}
			${allowsTpl("You can run", everyStep ? "every step" : "the steps that your permissions below allow")}
			${until === undefined ? nothing : allowsTpl(kind === "ended" ? "Ended" : "Until", instantSaid(until))}
		</dl>
		${kind === "unchecked" || whole ? nothing : disclosure(MORE_ACCESS_SAID, moreAccessTpl(kind), kind !== "person", { concern: pageConcern("more-access") })}
	</section>`;
}

/** The ways to get access, the quickest first. A person who is signed in needs another permission and not another sign-in. */
function moreAccessTpl(kind: TIdentityKind): TemplateResult {
	return html`<ol>
		${
			kind === "person"
				? nothing
				: html`<li>${phraseTpl("signIn")}: ${PHRASE.signIn.means} ${deploymentPairingPage() === undefined ? "This instance has no sign-in page." : pairingTpl(" now.")}</li>`
		}
		<li>${phraseTpl("askForAccess")}: ${PHRASE.askForAccess.means}</li>
		<li>${phraseTpl("approveCall")}: ${PHRASE.approveCall.means}</li>
	</ol>`;
}

export class ShuPermissions extends ShuElement<typeof PermissionsSchema> {
	static override persistFields = ["opened"] as const;

	#authority = new AuthorityController(this, () => {
		if (this.#held.page !== undefined) void this.#held.refresh();
	});
	/** The page's key and the actions it holds, which the page states without a read. */
	readonly #held = new LoadController<TAuthority>(this, () => this.#authority.readOutcome());
	/** What the page holds, by category, followed while the panel shows it. */
	readonly #holdings = new HoldingsController(this, {
		ended: (outcome) => {
			if (outcome.ok) this.dispatchEvent(new CustomEvent<THoldingCounts>(HOLDINGS_READ, { detail: outcome.value, bubbles: true, composed: true }));
		},
	});
	/** How many items await the reader's decision, and the reference that leads to them. Set by the host, which receives
	 *  it from whichever extension reports it, before or after the panel opens: the panel states the count in a row of its own beside
	 *  the access level, and renders again as the count arrives. */
	@property({ attribute: false }) accessor awaiting = 0;
	@property({ attribute: false }) accessor awaitingRef: TRef | null = null;
	/** The change requests that await the reader's decision, announced at once as they arrive. */
	readonly #awaits = new AnnounceController(this, POLITENESS.assertive);

	static observedHtmlAttributes = [];

	constructor() {
		super(PermissionsSchema, { opened: [] });
	}

	/** A reading of this deployment's authority is part of what a model reads, so it summarizes as what it shows. */
	summarizeForContext(): TLinkedData | null {
		const held = this.#held.page;
		if (held === undefined) return null;
		const { page } = this.#holdings;
		const holdings = page === undefined ? undefined : heldWithOpen(page).categories.map(({ category, total }) => ({ category, total }));
		return { "@type": "ShuPermissions", holds: held.holds, ...(holdings === undefined ? {} : { holdings }) };
	}

	static styles = [
		shuBaseStyles,
		// It shares the corner popover with the level control, so it takes only the room it needs: a section a reader opens
		// scrolls within the panel rather than growing it past what is behind it.
		// The level reads on one line with what it bounds, since it is the first thing this panel shows.
		// An alert a reader cannot miss: the accent as its ground rather than its text, so it reads as a state of the panel and
		// not another line in it.
		css`
		:host { display: block; color: var(--shu-fg); font-size: var(--shu-font-sm); width: 20rem; max-width: 100%; max-height: 60vh; overflow-y: auto; user-select: text; }
		h2 { font-size: var(--shu-font-lg); margin: 0 0 var(--shu-space-1); }
		dl { display: grid; grid-template-columns: max-content 1fr; gap: var(--shu-space-1) var(--shu-space-3); margin: var(--shu-space-2) 0; }
		dt { color: var(--shu-fg-muted); }
		dd { margin: 0; overflow-wrap: anywhere; }
		ol { margin: var(--shu-space-1) 0; padding-left: var(--shu-space-5); }
		h3 { font-size: var(--shu-font-sm); margin: var(--shu-space-2) 0 var(--shu-space-1); }
		ul { margin: 0; padding-left: var(--shu-space-4); }
		li { margin-bottom: var(--shu-space-1); }
		.holds { list-style: none; padding-left: 0; }
		.none { color: var(--shu-fg-muted); }
		.action { border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); padding: 0 var(--shu-space-2); font: inherit; font-size: var(--shu-font-sm); color: inherit; background: none; cursor: pointer; }
		.action:hover { background: var(--shu-bg-hover); }
		.level { display: flex; align-items: center; gap: var(--shu-space-2); }
		.level label { color: var(--shu-fg-muted); }
		.awaiting-row { display: flex; align-items: center; gap: var(--shu-space-2); margin-top: var(--shu-space-2); padding: var(--shu-space-2) var(--shu-space-3); border-radius: var(--shu-radius); ${unsafeCSS(SHU_ACCENT_CSS)} font-weight: 600; }
		.awaiting-row .awaiting-count { font-size: 1.2em; }
		.awaiting-row shu-ref { --shu-link: var(--shu-accent-fg); }
	`,
	];

	protected onConnected(): void {
		void this.#held.run();
		this.#holdings.open();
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
			${loadTpl(this.#held, html`Checking who you are here`, ({ identity }) => (identity === undefined ? html`` : identityTpl(identity)))}
			<div class="level">
				${phraseTpl("level")}
				<label for="read-level">Show</label>
				<select id="read-level" data-concern=${SHU_CONCERNS["read-level"]} title=${READ_LEVEL_TITLE} @change=${(e: Event) => selectAccessLevel(AccessQueryLevelSchema.parse((e.target as HTMLSelectElement).value))}>
					${AccessQueryLevelSchema.options.map((level) => optionTpl(level, appAccessLevel(), levelsChosen(level)))}
				</select>
			</div>

			<div class="awaiting-row" ?hidden=${this.awaiting <= 0}>
				<span class="awaiting-count">${this.awaiting}</span>
				<span>${this.#awaits.holds(this.awaiting <= 0 ? "" : this.awaiting === 1 ? "change request awaits your decision" : "change requests await your decision")}</span>
				${this.awaitingRef === null ? nothing : refTpl(this.awaitingRef, "read them", pageConcern("permissions-awaiting"))}
			</div>
			${this.#held.page === undefined ? nothing : this.renderHeld(this.#held.page)}
		`;
	}

	/** The key of this browser where the instance checks one, then each category of what the page holds and the way to what steps reach from there. A page that may not read what is held states the actions it holds. */
	private renderHeld(held: TAuthority): TemplateResult {
		const { controller, holds, identity } = held;
		return html`
			${controller === undefined || identity?.kind === "unchecked" ? nothing : html`<h3>${phraseTpl("browserKey")}</h3><shu-page-key controller=${controller}></shu-page-key>`}
			<h3>What you have here</h3>
			${loadTpl(
				this.#holdings,
				html`Reading what you have here`,
				({ categories }) => html`
					<p>${linkTpl(hashWithColumns([SHU_TAG.UNIFICATION], { [CHAINING_PARAM]: CHAINING.forward }), FORWARD_SAID, { concern: pageConcern("permissions-forward"), title: "Opens the steps you can run now, and the results they lead to" })}</p>
					${heldWithOpen({ categories }).categories.map((category) => this.categoryTpl(held, category))}
					${
						builtInScenes().some(({ id }) => id === BUILT_IN_SCENE.authority)
							? html`<p>${linkTpl(hashWithColumns([SHU_TAG.POLYMORPHIC_GRAPH_VIEW], graphRoute({ scene: BUILT_IN_SCENE.authority })), AUTHORITY_SAID, { concern: pageConcern("permissions-authority"), title: "Opens a graph of the permissions, who has each and who gave it" })}</p>`
							: nothing
					}`,
				{ failed: (refusal) => html`${this.groupTpl(HOLDING.authority, `${holds.length}`, this.actionsTpl(held, holds))}${refusalTpl(refusal)}` },
			)}
		`;
	}

	/** One category: its name and count, and what it holds of each domain. */
	private categoryTpl(held: TAuthority, { category, held: domains, ...counted }: THeldCategory): TemplateResult {
		const body = domains.length === 0 ? html`<p class="none">${NOTHING_HELD}</p>` : html`${domains.map((domain) => this.domainTpl(held, domain))}`;
		return this.groupTpl(category, countSaid(counted), body);
	}

	private groupTpl(category: THeldCategory["category"], count: string, body: TemplateResult): TemplateResult {
		const { opened } = this.state;
		const { phrase } = HOLDING_SAID[category];
		return disclosure(`${PHRASE[phrase].said} (${count})`, html`<p>${phraseTpl(phrase, MEANING_SAID)}</p>${body}`, opened.includes(category), {
			onToggle: (opens) => this.setState({ opened: listWith(opened, category, opens) }),
			concern: pageConcern("permissions-holding", category),
		});
	}

	/** What is held of one domain: the type with its count, which leads to all of its records, then the latest of them, or the actions held. */
	private domainTpl(held: TAuthority, { domain, records, values, ...counted }: THeldDomain): TemplateResult {
		if (values !== undefined)
			return this.actionsTpl(
				held,
				values.map((value) => ActionSchema.parse(value)),
			);
		const latest = records.length < counted.total ? html` <span class="none">the latest ${records.length}</span>` : nothing;
		return html`<div>${typeRef(persistedTypeOf(domain))} (${countSaid(counted)})${latest}</div><ul>${records.map((record) => html`<li>${recordTpl(record)}</li>`)}</ul>`;
	}

	private actionsTpl(held: TAuthority, actions: readonly TAction[]): TemplateResult {
		return html`<ul class="holds">${actions.map((action) => html`<li>${this.grantedAt(held, action)}</li>`)}</ul>`;
	}
}

defineElement(SHU_TAG.PERMISSIONS, ShuPermissions);
