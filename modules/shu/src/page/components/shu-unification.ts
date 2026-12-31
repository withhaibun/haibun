/**
 * ShuUnification: the Unification view, which lists the entries of the unification, each requirement, test case and goal, in one section for each kind, each
 * section stating what its entries are, in words and in the notation of their logic. Every entry is one row: the badge of its verdict, its name, which links to the entry's own column,
 * and why it holds its verdict. The column states what the entry states and relates to, and how to reach it. An entry that stands in a group, as a
 * requirement in the one it is part of or a feature in the config that runs it, is listed beneath that group.
 *
 * The view reasons in one of two directions, which the page's address states. Backward, it lists each criterion and goal. Forward, it lists the steps the page may call now, the goals
 * that steps reach from what the page holds, and those they would reach with one action it lacks. Both list the same entries in the same rows, and a row opens the same column.
 *
 * The view shows its entries in the graph's proof scene, and links each other built-in scene that draws their types where more than one does.
 */
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { ShownUnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { SHOW_STEPS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { pageConcern, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { PHRASE } from "../../domains/guide.js";
import { UnificationViewSchema } from "../../domains/schemas.js";
import { defineElement } from "../controllers/element-controller.js";
import { HoldingsController } from "../controllers/holdings-controller.js";
import { HISTORY, navigate, route, routeCell } from "../controllers/route-controller.js";
import { SignalController } from "../controllers/signal-controller.js";
import { openPlan, UnificationController } from "../controllers/unification-controller.js";
import { forwardSectionsOf, READY, readyStepsOf, sectionPhrase, type TReadySteps } from "../derivations/forward-sections.js";
import { entryHref } from "../derivations/node-links.js";
import { safeHTML } from "../derivations/safe-html.js";
import { stateTally, type TEntry, type TSection } from "../derivations/unification-entries.js";
import { SHOW_UNIFICATION_METHOD } from "../domains/leads-on.js";
import { CHAINING, CHAINING_PARAM, type TChaining } from "../domains/route.js";
import { layoutsDrawing } from "../graph/controllers/scenes-controller.js";
import { VIEW } from "../graph/domains/views.js";
import { emptyState } from "./empty-state.js";
import type { TGraphShown } from "./graph-shown.js";
import { joined } from "./joined.js";
import { layoutLinksTpl } from "./layout-links.js";
import { loadTpl } from "./load-renders.js";
import { MEANING_SAID, phraseTpl, saidTpl } from "./phrase.js";
import { linkTpl } from "./ref-navigation.js";
import { resolvedOverTpl } from "./resolved-over.js";
import { revealInDocument } from "./reveal.js";
import { segmentedGroup, type TSegmentedChoice } from "./segmented-group.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { stepRef, termRef, typeRef } from "./shu-ref.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import "./shu-spinner.js";
import { STATED_ENTRY_CSS, statedEntryTpl } from "./stated-entry.js";
import { disclosure, listWith, SHU_ROW_LINE_CSS, shuBaseStyles } from "./styles.js";

/** The most entries a section or a group opens with before a reader opens or closes it: a longer one stays closed until a reader opens it or
 *  opens the column of one of its entries. */
export const LIST_OPEN_AT = 12;

/** The directions the view reasons in, each with what it lists. */
const DIRECTIONS: readonly TSegmentedChoice<TChaining>[] = [
	{ value: CHAINING.backward, label: PHRASE.backwardChaining.said, title: PHRASE.backwardChaining.means, concern: pageConcern("unification-direction", CHAINING.backward) },
	{ value: CHAINING.forward, label: PHRASE.forwardChaining.said, title: PHRASE.forwardChaining.means, concern: pageConcern("unification-direction", CHAINING.forward) },
];
/** What the forward direction states where no step leads anywhere from what the page holds. */
export const NOTHING_REACHED = "No step leads further from what you have now.";

/** The notation of what a section's entries are: its types, the symbol of the logic it holds under, and the term of its class. */
const notationTpl = ({ types, notation, term, key }: TSection): TemplateResult | typeof nothing =>
	notation === undefined
		? nothing
		: html`<div class="notation">${joined(types.map((label) => typeRef(label, pageConcern("unification-class", label))))} ${notation} ${term === undefined ? nothing : termRef(term, pageConcern("unification-term", key))}</div>`;

/** The link to what a section's name means. */
const meaningTpl = (key: string): TemplateResult | string | typeof nothing => {
	const phrase = sectionPhrase(key);
	return phrase === undefined ? nothing : phraseTpl(phrase, MEANING_SAID);
};

/** The fields of the view that the page stores across reloads. */
const STORED = { opened: "opened", closed: "closed" } as const;

export class ShuUnification extends ShuElement<typeof UnificationViewSchema> {
	static override persistFields = [STORED.opened, STORED.closed];
	static observedHtmlAttributes = ["as-of"];

	/** The unification the view shows: read from actuality, or given as a step's products. */
	readonly #unification = new UnificationController(this, () => this.getAttribute("as-of") ?? undefined);
	/** What the page holds and reaches, read once the view reasons forward. */
	readonly #holdings = new HoldingsController(this);
	/** The entry whose row the view last brought into view. */
	#revealed: string | undefined;

	constructor() {
		super(UnificationViewSchema, { opened: [], closed: [] });
		new SignalController(
			this,
			routeCell(),
			() => {
				if (this.#forward) this.#holdings.open();
			},
			(stated) => stated[CHAINING_PARAM],
		);
	}

	/** Layout only: an entry's colours come from its state, through the shared entry's styles. */
	static styles = [
		shuBaseStyles,
		css`
		:host { display: block; padding: var(--shu-space-3) var(--shu-space-4); }
		${unsafeCSS(STATED_ENTRY_CSS)}
		.holds { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); margin: var(--shu-space-1) 0 var(--shu-space-2); }
		.entries { display: flex; flex-direction: column; gap: var(--shu-space-1); }
		.ready { margin: 0; padding: 0; list-style: none; }
		.takes, .notation { color: var(--shu-fg-muted); }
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

	/** Whether the view reasons forward, from what the page holds. */
	// C-DECISION: a replay as of a step lists the criteria and goals alone, since what a page holds is read as it is now.
	get #forward(): boolean {
		return !this.hasAttribute("as-of") && route()[CHAINING_PARAM] === CHAINING.forward;
	}

	/** The sections the view lists: those of the criteria and goals, or of what the page reaches, none before that is read. */
	get #sections(): readonly TSection[] {
		if (!this.#forward) return this.#unification.sections;
		const { page } = this.#holdings;
		if (page === undefined) return [];
		return forwardSectionsOf(
			page,
			(outcome) => this.#unification.outcomeOf(outcome),
			(domain) => this.#unification.nameOf(domain),
		);
	}

	/** The entry the view lists for the open column, or undefined where it lists none. */
	#openEntry(): TEntry | undefined {
		const address = this.#unification.entryAt(openPlan())?.address;
		return address === undefined ? undefined : this.#sections.flatMap(({ entries }) => entries).find((entry) => entry.address === address);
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
			${u === undefined ? nothing : this.#directionTpl()}
			${
				u === undefined
					? nothing
					: this.#forward
						? loadTpl(
								this.#holdings,
								html`Reading what this page holds`,
								({ ready }) =>
									html`${this.#readyTpl(readyStepsOf(ready, (domain) => this.#unification.nameOf(domain)))}${this.#sectionsTpl(emptyState({ message: NOTHING_REACHED, next: html`The steps actuality declares: ${stepRef(SHOW_STEPS_METHOD)}.` }))}`,
							)
						: html`${layoutLinksTpl(this.#criteriaTypes(), 2)}${this.#sectionsTpl(
								emptyState({
									message: `None of the loaded steps produces a goal, and actuality holds no criterion.`,
									next: html`The steps actuality declares: ${stepRef(SHOW_STEPS_METHOD)}.`,
								}),
							)}`
			}
		`;
	}

	/** The choice of the direction the view reasons in. */
	#directionTpl(): TemplateResult | typeof nothing {
		if (this.hasAttribute("as-of")) return nothing;
		const choose = (direction: TChaining): void => navigate({ [CHAINING_PARAM]: direction }, { history: HISTORY.push });
		return segmentedGroup("The direction the view reasons in", DIRECTIONS, route()[CHAINING_PARAM], choose, pageConcern("unification-chaining"));
	}

	/** The sections the view lists, or `none` where no section holds an entry. */
	#sectionsTpl(none: TemplateResult): TemplateResult {
		const sections = this.#sections;
		if (sections.length === 0) return none;
		const current = this.#openEntry()?.address;
		return html`${sections.map((section) => this.#sectionTpl(section, current))}`;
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
			label,
			entries,
			pageConcern("unification-section", key),
			() =>
				html`<div class="holds">${saidTpl(holds)} ${meaningTpl(key)}</div>${notationTpl(section)}<div class="entries" data-copy=${JSON.stringify(entries, null, 2)}>${rowsTpl(under.get(undefined) ?? [])}${headed.map(groupTpl)}</div>`,
		);
	}

	/** The steps the page may call now, each a link to the step with what it takes. */
	#readyTpl(ready: TReadySteps | undefined): TemplateResult | typeof nothing {
		if (ready === undefined) return nothing;
		const { label, holds, total, steps } = ready;
		const stepTpl = ({ method, takes }: TReadySteps["steps"][number]): TemplateResult =>
			html`<li>${stepRef(method, undefined, pageConcern("unification-ready", method))}${takes === "" ? nothing : html` <span class="takes">${takes}</span>`}</li>`;
		return this.#disclosedTpl(
			READY,
			label,
			{ count: total },
			pageConcern("unification-section", READY),
			() => html`<div class="holds">${saidTpl(holds)} ${meaningTpl(READY)}</div><ul class="ready">${steps.map(stepTpl)}</ul>`,
		);
	}

	/** A section or a group of `entries`, with their count and the tally of their states. */
	#listTpl(key: string, name: TemplateResult | string, entries: readonly TEntry[], concern: TPageConcern, body: () => TemplateResult): TemplateResult {
		return this.#disclosedTpl(key, name, { count: entries.length, tally: stateTally(entries.map(({ state }) => state)) }, concern, body);
	}

	/** A list the view opens where it is short, and else where a reader opens it. */
	#disclosedTpl(key: string, name: TemplateResult | string, stated: { count: number; tally?: string }, concern: TPageConcern, body: () => TemplateResult): TemplateResult {
		const { opened, closed } = this.state;
		const open = opened.includes(key) || (!closed.includes(key) && stated.count <= LIST_OPEN_AT);
		return disclosure(name, open ? body() : html``, open, {
			...stated,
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
		const entry = this.#openEntry();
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
