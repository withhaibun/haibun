/**
 * ShuUnification: the Unification view, which lists the entries of the unification, each requirement, test case and goal, in one section for each kind, each
 * section headed by the notation of what its entries are. Every entry is one row: the badge of its verdict, its name, which links to the entry's own column,
 * and why it holds its verdict. The column states what the entry states and relates to, and how to reach it. An entry that stands in a group, as a
 * requirement in the one it is part of or a feature in the config that runs it, is listed beneath that group.
 *
 * The view shows its entries in the graph's proof scene, and links each other built-in scene that draws their types where more than one does.
 */
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { type TUnification, ShownUnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { SHOW_STEPS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { pageConcern, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { UnificationViewSchema } from "../../domains/schemas.js";
import { defineElement } from "../controllers/element-controller.js";
import { openPlan, UnificationController } from "../controllers/unification-controller.js";
import { entryHref } from "../derivations/project-domain-chain.js";
import { safeHTML } from "../derivations/safe-html.js";
import { stateTally, type TEntry, type TSection } from "../derivations/unification-entries.js";
import { SHOW_UNIFICATION_METHOD } from "../domains/leads-on.js";
import { layoutsDrawing } from "../graph/controllers/scenes-controller.js";
import { VIEW } from "../graph/domains/views.js";
import { emptyState } from "./empty-state.js";
import type { TGraphShown } from "./graph-shown.js";
import { joined } from "./joined.js";
import { layoutLinksTpl } from "./layout-links.js";
import { loadTpl } from "./load-renders.js";
import { linkTpl } from "./ref-navigation.js";
import { resolvedOverTpl } from "./resolved-over.js";
import { revealInDocument } from "./reveal.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { stepRef, termRef, typeRef } from "./shu-ref.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import "./shu-spinner.js";
import { STATED_ENTRY_CSS, statedEntryTpl } from "./stated-entry.js";
import { disclosure, listWith, SHU_ROW_LINE_CSS, shuBaseStyles } from "./styles.js";

/** The most entries a section or a group opens with before a reader opens or closes it: a longer one stays closed until a reader opens it or
 *  opens the column of one of its entries. */
export const LIST_OPEN_AT = 12;

/** The notation of what a section's entries are: its types, the symbol of the logic it holds under, and the term of its class. */
const notationTpl = ({ types, notation, term, key }: TSection): TemplateResult =>
	html`${joined(types.map((label) => typeRef(label, pageConcern("unification-class", label))))} ${notation} ${term === undefined ? nothing : termRef(term, pageConcern("unification-term", key))}`;

export class ShuUnification extends ShuElement<typeof UnificationViewSchema> {
	static override persistFields = ["opened", "closed"];
	static observedHtmlAttributes = ["as-of"];

	/** The unification the view shows: read from actuality, or given as a step's products. */
	readonly #unification = new UnificationController(this, () => this.getAttribute("as-of") ?? undefined);
	/** The entry whose row the view last brought into view. */
	#revealed: string | undefined;

	constructor() {
		super(UnificationViewSchema, { opened: [], closed: [] });
	}

	/** Layout only: an entry's colours come from its state, through the shared entry's styles. */
	static styles = [
		shuBaseStyles,
		css`
		:host { display: block; padding: var(--shu-space-3) var(--shu-space-4); }
		${unsafeCSS(STATED_ENTRY_CSS)}
		.holds { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); margin: var(--shu-space-1) 0 var(--shu-space-2); }
		.entries { display: flex; flex-direction: column; gap: var(--shu-space-1); }
		.notation { color: var(--shu-fg-muted); }
		${unsafeCSS(SHU_ROW_LINE_CSS)}
		.group { margin-left: var(--shu-space-3); padding-left: var(--shu-space-3); border-left: var(--shu-border-w) solid var(--shu-border); }
		.group > .shu-disclosure { margin-block: var(--shu-space-1); }
	`,
	];

	/** The graph in the proof scene, left to right, which draws each criterion with what it conforms to and what it is part of, where the page offers that
	 *  scene and it draws the record of a criterion. */
	override graphShown(): TGraphShown | undefined {
		return layoutsDrawing(this.#criteriaTypes()).some(({ id }) => id === BUILT_IN_SCENE.proof) ? { scene: BUILT_IN_SCENE.proof, layout: VIEW.lr } : undefined;
	}

	/** The type of each criterion's record. */
	#criteriaTypes(): string[] {
		return this.#unification.page?.criteria.flatMap(({ record }) => (record === undefined ? [] : [record.persistedAs])) ?? [];
	}

	/** The steps on offer, and each entry with its verdict and why. The served vocabulary terms don't type this composite, so it doesn't carry a type. */
	summarizeForContext(): TLinkedData | null {
		const u = this.#unification.page;
		if (u === undefined) return null;
		return {
			"@id": "view:unification",
			name: "the steps this deployment offers from its current state, and the requirements, tests and goals it states, each with its verdict",
			forward: u.forward.map(({ method, gwta = "", inputDomains, outputDomains, readyToRun }) => ({ method, gwta, inputDomains, outputDomains, readyToRun })),
			entries: this.#unification.entries.map(({ address, section, name, state, why }) => ({ "@id": address, section, name, verdict: state, why })),
		};
	}

	protected override onConnected(): void {
		// A view that an address restores has no products, and reads the unification as it is now. One a step opens is given its products.
		if (this.#unification.page === undefined) this.#unification.open();
	}

	/** The products of the step that shows the unification, which a pane gives the view it opens. */
	set products(p: Record<string, unknown>) {
		this.#unification.show(this.productsAs(ShownUnificationSchema, p));
	}

	protected override onAttributeChanged(name: string, oldValue: string | null, newValue: string | null): void {
		if (name === "as-of" && oldValue !== newValue && this.isConnected) this.#unification.open();
	}

	#asOfTpl(): TemplateResult | typeof nothing {
		const asOf = this.getAttribute("as-of");
		if (!asOf) return nothing;
		return scopeNoticeTpl(SCOPE_NOTICE.asOf, html`Replay as of <code>${asOf}</code>. Facts asserted after this step are left out.`, [
			{ does: "now", press: () => this.removeAttribute("as-of") },
		]);
	}

	override render(): TemplateResult {
		const u = this.#unification.completed ? this.#unification.page : undefined;
		return html`
			${u === undefined ? nothing : safeHTML(this.emitHypermediaScript({ "@type": "goal-unification", ...u }))}
			${this.#asOfTpl()}
			${resolvedOverTpl(this.#unification.page)}
			${loadTpl(this.#unification, html`Reading the unification`, () => nothing, {
				pending: () =>
					emptyState({
						message: "The Unification view has nothing to show yet.",
						next: html`Read it with ${stepRef(SHOW_UNIFICATION_METHOD)}, or run any step: this view reads it again as steps end and as the records it lists are written.`,
						concern: pageConcern("unification-empty"),
					}),
			})}
			${u === undefined ? nothing : this.#sectionsTpl(u)}
		`;
	}

	/** The links to each built-in scene that draws the criteria's types, where more than one does, then the sections; or what the view reads, where no
	 *  section holds an entry. */
	#sectionsTpl(u: TUnification): TemplateResult {
		const { sections } = this.#unification;
		if (sections.length === 0)
			return emptyState({
				message: `None of the loaded steps produces a goal, and actuality holds no criterion.`,
				next: html`The steps actuality declares: ${stepRef(SHOW_STEPS_METHOD)}.`,
			});
		const current = this.#unification.entryAt(openPlan())?.address;
		return html`${layoutLinksTpl(this.#criteriaTypes(), 2)}${sections.map((section) => this.#sectionTpl(section, current))}`;
	}

	/** A section: what its entries are, in one line, then each entry, those that stand in a group beneath it. */
	#sectionTpl(section: TSection, current: string | undefined): TemplateResult {
		const { key, label, holds, entries } = section;
		const addresses = new Set(entries.map(({ address }) => address));
		const under = new Map<string | undefined, TEntry[]>();
		for (const entry of entries) under.set(entry.group?.key, [...(under.get(entry.group?.key) ?? []), entry]);
		const groupTpl = (group: string): TemplateResult | typeof nothing => {
			const held = under.get(group);
			const name = held?.[0]?.group?.name;
			if (held === undefined || name === undefined) return nothing;
			return html`<div class="group">${this.#listTpl(group, name, held, pageConcern("unification-group", group), () => rowsTpl(held))}</div>`;
		};
		const rowsTpl = (held: readonly TEntry[]): TemplateResult =>
			html`${repeat(
				held,
				({ address }) => address,
				(entry) => html`${this.#rowTpl(entry, entry.address === current)}${groupTpl(entry.address)}`,
			)}`;
		const headed = [...under.keys()].filter((group): group is string => group !== undefined && !addresses.has(group));
		return this.#listTpl(
			key,
			html`${label} <span class="notation">${notationTpl(section)}</span>`,
			entries,
			pageConcern("unification-section", key),
			() =>
				html`<div class="holds">${holds}</div><div class="entries" data-copy=${JSON.stringify(entries, null, 2)}>${rowsTpl(under.get(undefined) ?? [])}${headed.map(groupTpl)}</div>`,
		);
	}

	/** A section or a group of `entries`, with their count and the tally of their states. */
	#listTpl(key: string, name: TemplateResult | string, entries: readonly TEntry[], concern: TPageConcern, body: () => TemplateResult): TemplateResult {
		const { opened, closed } = this.state;
		const open = opened.includes(key) || (!closed.includes(key) && entries.length <= LIST_OPEN_AT);
		return disclosure(name, open ? body() : html``, open, {
			count: entries.length,
			tally: stateTally(entries.map(({ state }) => state)),
			concern,
			onToggle: (opens) => this.setState({ opened: listWith(opened, key, opens), closed: listWith(closed, key, !opens) }),
		});
	}

	/** An entry's row: the badge of its verdict, its name, which links to its column, and why it holds its verdict. */
	#rowTpl({ address, name, state, why, derivation, about }: TEntry, current: boolean): TemplateResult {
		return statedEntryTpl({
			concern: pageConcern("unification-entry", address),
			badge: { badge: { state, derivation }, concern: pageConcern("unification-entry-state", address), sentence: `${name}: ${why}`, about },
			subject: linkTpl(entryHref(address), name, { concern: pageConcern("unification-entry-link", address), title: address, current }),
			said: why,
			selected: current,
		});
	}

	/** Opens the lists that hold the entry whose column the page comes to show, and brings its row into view. A list a reader closes later stays closed. */
	protected override updated(): void {
		const entry = this.#unification.entryAt(openPlan());
		if (entry?.address === this.#revealed) return;
		const row = entry === undefined ? null : this.renderRoot.querySelector<HTMLElement>(concernSelector(pageConcern("unification-entry", entry.address)));
		if (entry !== undefined && row === null) {
			const holding = [entry.section, ...this.#unification.groupsOf(entry)];
			this.setState({ opened: [...new Set([...this.state.opened, ...holding])], closed: this.state.closed.filter((key) => !holding.includes(key)) });
			return;
		}
		this.#revealed = entry?.address;
		if (row !== null) requestAnimationFrame(() => revealInDocument(row, { block: "nearest", inline: "nearest", behavior: "auto" }));
	}
}

defineElement(SHU_TAG.UNIFICATION, ShuUnification);
