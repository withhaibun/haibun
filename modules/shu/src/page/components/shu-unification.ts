/**
 * ShuUnification: the Unification view, which lists the unification as one graph a reader walks. A walk starts in a section, one for each kind of entry: the requirements, each kind of test case and the
 * goals. Every entry is one row: its verdict's mark and word, its name, which links to the entry's own column, and why it holds its verdict. A press on a row opens its relations beneath it, each
 * leading to the rows at its other end, which open the same way, so a requirement leads to its tests, a test to the feature that runs it, and a goal to the steps that return it (`relation-outline.ts`).
 * An entry that is part of another is listed beneath it, and a feature under the config that runs it. What a section's entries are, in words and in the notation of their logic, is behind its own
 * disclosure.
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
import { css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { PHRASE } from "../../domains/guide.js";
import { UnificationViewSchema } from "../../domains/schemas.js";
import { defineElement } from "../controllers/element-controller.js";
import { HoldingsController } from "../controllers/holdings-controller.js";
import { HISTORY, navigate, route, routeCell } from "../controllers/route-controller.js";
import { pageQueries, SelectedRecordsController } from "../controllers/selected-records-controller.js";
import { SubSearchValuesController } from "../controllers/sub-search-values-controller.js";
import { graphRoute } from "../derivations/graph-shown.js";
import { settingsAreaCss, settingsAreaTpl, settingsLinkTpl, settingsSummaryTpl } from "./settings-area.js";
import { narrowedParts, typeQueriesTpl, type TTypeQueries, type TTypeQueryConcerns } from "./sub-search-selects.js";
import { SignalController } from "../controllers/signal-controller.js";
import { openPlan, UnificationController } from "../controllers/unification-controller.js";
import { forwardSectionsOf, READY, readyStepsOf, sectionPhrase, type TReadySteps } from "../derivations/forward-sections.js";
import { entryHref } from "../derivations/node-links.js";
import { placesOf, trailKey, type TOutlineRelation, type TTrail } from "../derivations/outline.js";
import { safeHTML } from "../derivations/safe-html.js";
import {
	ENTRY_RELATION,
	edgesAmong,
	nodeAddress,
	sectionsListing,
	stateTally,
	stepAddress,
	type TEntry,
	type TEntryGroup,
	type TEntryRelation,
	type TRelated,
	type TSection,
} from "../derivations/unification-entries.js";
import { SHOW_UNIFICATION_METHOD } from "../domains/leads-on.js";
import { CHAINING, CHAINING_PARAM, GRAPH_PARAM, STATE_PARAM, type TChaining } from "../domains/route.js";
import { layoutsDrawing } from "../graph/controllers/scenes-controller.js";
import { VIEW } from "../graph/domains/views.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TBadgeState } from "@haibun/core/lib/domains/state-badge.js";
import { emptyState } from "./empty-state.js";
import "./shu-choices.js";
import "./shu-field.js";
import type { TGraphShown } from "./graph-shown.js";
import { layoutLinksTpl } from "./layout-links.js";
import { loadTpl } from "./load-renders.js";
import { meaningTpl } from "./phrase.js";
import { OpenLists, openListTpl } from "./open-lists.js";
import { linkTpl } from "./ref-navigation.js";
import { relatedTpl } from "./related.js";
import { outlineTpl, RELATION_OUTLINE_CSS, type TOutline } from "./relation-outline.js";
import { resolvedOverTpl } from "./resolved-over.js";
import { revealInDocument } from "./reveal.js";
import { segmentedGroup, type TSegmentedChoice } from "./segmented-group.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { stepRef } from "./shu-ref.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import { STATED_ENTRY_CSS, statedEntryTpl } from "./stated-entry.js";
import { beneathTpl, SHU_METADATA_CSS, SHU_NARROW_CONTAINER, SHU_ROW_LINE_CSS, shuBaseStyles, shuFieldRowStyles } from "./styles.js";

/** The directions the view reasons in, each with what it lists. */
const DIRECTIONS: readonly TSegmentedChoice<TChaining>[] = [
	{ value: CHAINING.backward, label: PHRASE.backwardChaining.said, title: PHRASE.backwardChaining.means, concern: pageConcern("unification-direction", CHAINING.backward) },
	{ value: CHAINING.forward, label: PHRASE.forwardChaining.said, title: PHRASE.forwardChaining.means, concern: pageConcern("unification-direction", CHAINING.forward) },
];
/** What the forward direction states where no step leads anywhere from what the page holds. */
export const NOTHING_REACHED = "No other step can run with the information and permissions available now.";

/** The page targets of the view's queries. */
const QUERY_CONCERNS: TTypeQueryConcerns = {
	subSearch: SHU_CONCERNS["unification-query"],
	option: SHU_CONCERNS["unification-query-option"],
	expression: SHU_CONCERNS["unification-expression"],
};

/** The name of the setting that selects entries by their state, which each entry states whatever it is of. */
const STATE_SAID = "state";

/** The fields of the view that the page stores across reloads. */
const STORED = { opened: "opened", closed: "closed" } as const;

/** The edges of a node, by the addresses they lead to. What else an entry relates to, as its file or its type, its column links. */
const walkedOf = (relations: readonly TEntryRelation[]): TOutlineRelation[] =>
	edgesAmong(relations)
		.map(({ to, ...relation }) => ({ ...relation, to: to.flatMap((related) => nodeAddress(related) ?? []) }))
		.filter(({ to }) => to.length > 0);
/** The addresses of what is part of an entry. */
const partsOf = ({ relations }: TEntry): readonly string[] => walkedOf(relations).find(({ relation }) => relation === ENTRY_RELATION.parts)?.to ?? [];

/** The row of a node that isn't an entry: its name, which links its view, and the line that states it where it has one. */
const sharedRowTpl = (concern: TPageConcern, as: TRelated, line?: string): TemplateResult =>
	statedEntryTpl({ subject: relatedTpl(as, concern), said: line === "" ? undefined : line });

export class ShuUnification extends ShuElement<typeof UnificationViewSchema> {
	/** What a person opened and closed, its settings among them, which stays so until they change it. */
	static override persistFields = [...Object.values(STORED), "showControls"];
	static attributeFields = SHOW_CONTROLS_FIELD;
	static observedHtmlAttributes = ["as-of"];

	/** The unification the view shows: read from actuality, or given as a step's products. */
	readonly #unification = new UnificationController(this, () => this.getAttribute("as-of") ?? undefined);
	/** What the page holds and reaches, read once the view reasons forward. */
	readonly #holdings = new HoldingsController(this);
	/** The records the view lists that the page's queries select. */
	readonly #selected = new SelectedRecordsController(this);
	/** The values that the sub-searches of the view's settings offer. */
	readonly #values = new SubSearchValuesController(this);
	/** The sections, groups, rows and relations the reader opened and closed. */
	readonly #lists = new OpenLists(
		() => this.state,
		(pressed) => this.setState(pressed),
	);
	/** The entry whose column the address opens, as the view last drew. */
	#current: string | undefined;
	/** The entry whose row the view last brought into view. */
	#revealed: string | undefined;

	constructor() {
		super(UnificationViewSchema, { opened: [], closed: [], showControls: false });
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
		shuFieldRowStyles,
		css`
		:host { display: block; padding: var(--shu-space-3) var(--shu-space-4); }
		${unsafeCSS(STATED_ENTRY_CSS)}
		${unsafeCSS(RELATION_OUTLINE_CSS)}
		.head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2) var(--shu-space-4); margin-bottom: var(--shu-space-3); }
		${unsafeCSS(settingsAreaCss())}
		:is(.settings-area, .settings-summary) { margin-inline: 0; padding-inline: var(--shu-space-3); }
		.settings-area .type { font-weight: 600; }
		.about { display: flex; flex-wrap: wrap; gap: 0 var(--shu-space-4); ${unsafeCSS(SHU_METADATA_CSS)} margin: 0 0 var(--shu-space-2) var(--shu-space-3); }
		/* Each verdict, name and reason stands in its column, so a reader scans one of them down the list. */
		.entries { container-type: inline-size; }
		.entries .stated-entry { display: grid; grid-template-columns: 8em minmax(0, 2fr) minmax(0, 3fr); align-items: baseline; column-gap: var(--shu-space-3); }
		.entries .stated-line { display: contents; }
		.entries .stated-subject { grid-column: 2; }
		.entries .stated-entry:not([data-state]) .stated-subject { grid-column: 1 / 3; }
		@container ${unsafeCSS(SHU_NARROW_CONTAINER)} {
			.entries .stated-entry { grid-template-columns: 8em minmax(0, 1fr); }
			.entries .stated-said { grid-column: 2; }
		}
		${unsafeCSS(SHU_ROW_LINE_CSS)}
	`,
	];

	/** The graph in the proof scene, left to right, which draws each criterion with what it conforms to and what it is part of, where the page offers that
	 *  scene and it draws the record of a criterion. */
	override graphShown(): TGraphShown | undefined {
		return layoutsDrawing(this.#criteriaTypes()).some(({ id }) => id === BUILT_IN_SCENE.proof)
			? { scene: BUILT_IN_SCENE.proof, layout: VIEW.lr, ...(Object.keys(pageQueries()).length === 0 ? {} : { queries: pageQueries() }) }
			: undefined;
	}

	/** Whether the view reasons forward, from what the page holds. */
	// C-DECISION: a replay as of a step lists the criteria and goals alone, since what a page holds is read as it is now.
	get #forward(): boolean {
		return !this.hasAttribute("as-of") && route()[CHAINING_PARAM] === CHAINING.forward;
	}

	/** The sections the view lists, with each entry in a state the page's address states, whose record the page's queries select or that isn't a record. */
	get #sections(): readonly TSection[] {
		const recordAt = new Map((this.#unification.page?.criteria ?? []).map(({ address, record }) => [address, record]));
		const states = new Set(route()[STATE_PARAM]);
		return sectionsListing(this.#everySection, ({ address, state }) => {
			if (states.size > 0 && !states.has(state)) return false;
			const record = recordAt.get(address);
			return record === undefined || this.#selected.selects(record);
		});
	}

	/** Every section: those of the criteria and goals, or of what the page reaches, none before that is read. */
	get #everySection(): readonly TSection[] {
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
		return [...new Set(this.#records.map(({ persistedAs }) => persistedAs))];
	}

	/** The record of each criterion that is one. */
	get #records(): readonly TIndividualAddress[] {
		return this.#unification.page?.criteria.flatMap(({ record }) => record ?? []) ?? [];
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
			${u === undefined ? nothing : html`<div class="head">${this.#directionTpl()}${this.#forward ? nothing : layoutLinksTpl(this.#criteriaTypes(), 2)}</div>${this.#settingsTpl()}`}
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
						: this.#sectionsTpl(
								emptyState({
									message: `None of the loaded steps produces a goal, and actuality holds no criterion.`,
									next: html`The steps actuality declares: ${stepRef(SHOW_STEPS_METHOD)}.`,
								}),
							)
			}
		`;
	}

	/** The choice of the direction the view reasons in. */
	#directionTpl(): TemplateResult | typeof nothing {
		if (this.hasAttribute("as-of")) return nothing;
		const choose = (direction: TChaining): void => navigate({ [CHAINING_PARAM]: direction }, { history: HISTORY.push });
		return segmentedGroup("The direction the view reasons in", DIRECTIONS, route()[CHAINING_PARAM], choose, pageConcern("unification-chaining"));
	}

	/** The setting of which states the view lists: each verdict, and each other state that an entry is in, with how many are. */
	#stateTpl(): TemplateResult {
		const counts = Map.groupBy(
			this.#everySection.flatMap(({ entries }) => entries),
			({ state }) => state,
		);
		const options = [...new Set<TBadgeState>([...Object.values(VERDICT), ...counts.keys()])].map((state) => ({
			value: state,
			label: `${state} (${counts.get(state)?.length ?? 0})`,
		}));
		return html`<shu-field label=${STATE_SAID}
			><shu-choices
				data-concern=${SHU_CONCERNS["unification-state"]}
				.name=${STATE_SAID}
				.options=${options}
				.chosen=${route()[STATE_PARAM]}
				.optionConcern=${SHU_CONCERNS["unification-state-option"]}
				.onChoose=${(values: TBadgeState[]) => navigate({ [STATE_PARAM]: values }, { history: HISTORY.push })}
			></shu-choices
		></shu-field>`;
	}

	/** The view's settings while they are open, and in their place what narrows the entries while they are closed: their states, and the page's queries of the types of their records, which the settings
	 *  change as the graph's filter does. Beside them stands the read of what those select. */
	#settingsTpl(): TemplateResult {
		const types = this.#criteriaTypes();
		const { [STATE_PARAM]: inStates } = route();
		const change = (queries: TTypeQueries): void => navigate({ [GRAPH_PARAM.QUERIES]: graphRoute({ queries })[GRAPH_PARAM.QUERIES] }, { history: HISTORY.push });
		const open = (setting: TPageConcern): void => void this.openSetting(setting);
		const states = pageConcern("unification-state");
		const narrowed = (): TemplateResult[] => [
			...(inStates.length === 0 ? [] : [settingsLinkTpl(`${STATE_SAID}: ${inStates.join(" or ")}`, pageConcern("settings-summary-part", STATE_SAID), () => open(states))]),
			...narrowedParts(types, pageQueries(), QUERY_CONCERNS, open),
		];
		return html`${
			this.showControls
				? settingsAreaTpl("Unification settings", html`${this.#stateTpl()}${typeQueriesTpl(types, pageQueries(), QUERY_CONCERNS, change)}`)
				: settingsSummaryTpl(narrowed(), pageConcern("settings-summary"))
		}
			${loadTpl(this.#selected, html`Reading which records these select`, () => nothing, { pending: () => nothing, inLine: true })}`;
	}

	/** The link to what the guide states of a section's entries, how many of them it lists where it leaves some out, and the link to the entry that states them together where there is one. */
	#aboutTpl(key: TSection["key"] | typeof READY, cut: string | undefined, overview?: TEntry): TemplateResult {
		return html`<div class="about">${meaningTpl(sectionPhrase(key))}${cut ? html`<span>${cut}</span>` : nothing}${overview === undefined ? nothing : this.#nameTpl(overview)}</div>`;
	}

	/** The sections the view lists, or `none` where no section holds an entry. */
	#sectionsTpl(none: TemplateResult): TemplateResult | typeof nothing {
		const sections = this.#sections;
		this.#current = this.#unification.entryAt(openPlan())?.address;
		if (sections.length === 0) return this.#everySection.length === 0 ? none : nothing;
		return html`${sections.map((section) => this.#sectionTpl(section))}`;
	}

	/** A section: what its entries are, in one line, then an outline of its entries from which a reader walks on, those in a group beneath its name. */
	#sectionTpl(section: TSection): TemplateResult {
		const { key, label, cut, entries, overview } = section;
		const places = placesOf(entries, partsOf);
		const under = Map.groupBy(
			entries.filter(({ address }) => places.get(address)?.length === 1),
			({ group }) => group?.key,
		);
		const outline = this.#outlineOf(entries, places);
		const addressesIn = (group: string | undefined): string[] => (under.get(group) ?? []).map(({ address }) => address);
		const groups = [...new Map(entries.flatMap(({ group }) => (group === undefined ? [] : [[group.key, group]]))).values()];
		const groupTpl = (group: TEntryGroup): TemplateResult => {
			const held = entries.filter((entry) => entry.group?.key === group.key);
			const stated = { ...group, count: held.length, tally: stateTally(held.map(({ state }) => state)), concern: pageConcern("unification-group", group.key) };
			return openListTpl(this.#lists, stated, () => beneathTpl(outlineTpl(outline, addressesIn(group.key))));
		};
		const stated = { key, name: label, count: entries.length, tally: stateTally(entries.map(({ state }) => state)), concern: pageConcern("unification-section", key) };
		return openListTpl(
			this.#lists,
			stated,
			() => html`${this.#aboutTpl(key, cut, overview)}<div class="entries">${outlineTpl(outline, addressesIn(undefined))}${groups.map(groupTpl)}</div>`,
		);
	}

	/** The steps the page may call now, each with what it takes, from which a reader walks on to the goals it takes and returns. */
	#readyTpl(ready: TReadySteps | undefined): TemplateResult | typeof nothing {
		if (ready === undefined) return nothing;
		const { label, cut, total, steps } = ready;
		const takes = new Map(steps.map(({ method, takes }) => [stepAddress(method), { method, takes }]));
		const outline = this.#outlineOf([], new Map());
		const rowTpl = (trail: TTrail): TemplateResult => {
			const step = trail.length === 1 ? takes.get(trail[0] ?? "") : undefined;
			return step === undefined ? outline.rowTpl(trail) : sharedRowTpl(pageConcern("unification-ready", step.method), { step: step.method, name: step.method }, step.takes);
		};
		return openListTpl(
			this.#lists,
			{ key: READY, name: label, count: total, concern: pageConcern("unification-section", READY) },
			() => html`${this.#aboutTpl(READY, cut)}<div class="entries">${outlineTpl({ ...outline, rowTpl }, [...takes.keys()])}</div>`,
		);
	}

	/** The unification as an outline that lists `listed`, each at its trail in `places`. */
	#outlineOf(listed: readonly TEntry[], places: ReadonlyMap<string, TTrail>): TOutline {
		const held = new Map(listed.map((entry) => [entry.address, entry]));
		const entryOf = (address: string): TEntry | undefined => held.get(address) ?? this.#unification.entryOf(address);
		return {
			relationsOf: (address) => walkedOf((entryOf(address) ?? this.#unification.shared.get(address))?.relations ?? []),
			rowTpl: (trail) => {
				const address = trail.at(-1) ?? "";
				const entry = entryOf(address);
				if (entry !== undefined) return this.#rowTpl(entry, trailKey(places.get(address) ?? []) === trailKey(trail) ? undefined : trail);
				const { as, line } = valueAt(this.#unification.shared, address, "the nodes of the unification");
				return sharedRowTpl(pageConcern("unification-related", trailKey(trail)), as, line);
			},
			tally: (addresses) => stateTally(addresses.flatMap((address) => entryOf(address)?.state ?? [])) || undefined,
			lists: this.#lists,
		};
	}

	/** An entry's name, which links to its column. */
	#nameTpl({ address, name }: TEntry, trail?: TTrail): TemplateResult {
		const concern = trail === undefined ? pageConcern("unification-entry-link", address) : pageConcern("unification-related-link", trailKey(trail));
		return linkTpl(entryHref(address), name, { concern, title: address, current: this.#current === address });
	}

	/** An entry's row: its verdict's badge, its name and why it holds its verdict. Each entry has one place in its section, and `trail` states the way to a row of it beneath another. */
	#rowTpl(entry: TEntry, trail?: TTrail): TemplateResult {
		const { address, name, state, why, derivation, about } = entry;
		const key = trail === undefined ? address : trailKey(trail);
		return statedEntryTpl({
			concern: trail === undefined ? pageConcern("unification-entry", key) : pageConcern("unification-related", key),
			badge: { badge: { state, derivation }, concern: pageConcern("unification-entry-state", address), sentence: `${name}: ${why}`, about },
			subject: this.#nameTpl(entry, trail),
			said: why,
			selected: this.#current === address,
		});
	}

	protected override willUpdate(changed: PropertyValues): void {
		super.willUpdate(changed);
		if (this.showControls) this.#values.offer(this.#criteriaTypes());
		void this.#selected.select(this.#records, this.#unification.page);
	}

	/** Opens the lists that hold the entry whose column the page comes to show, and brings its row into view. A list a reader closes later stays closed. */
	protected override updated(): void {
		const entry = this.#openEntry();
		if (entry?.address === this.#revealed) return;
		const row = entry === undefined ? null : this.renderRoot.querySelector<HTMLElement>(concernSelector(pageConcern("unification-entry", entry.address)));
		if (entry !== undefined && row === null) return this.#lists.open(this.#holding(entry));
		this.#revealed = entry?.address;
		if (row !== null) requestAnimationFrame(() => revealInDocument(row, { block: "nearest", inline: "nearest", behavior: "auto" }));
	}

	/** The keys of the lists that hold `entry`: its section, the group of the entry it is part of or its own, and each row and relation on the way from there. */
	#holding({ address, section }: TEntry): string[] {
		const entries = this.#sections.find(({ key }) => key === section)?.entries ?? [];
		const trail = placesOf(entries, partsOf).get(address) ?? [];
		const group = entries.find((entry) => entry.address === trail[0])?.group?.key;
		const above = trail.slice(0, -1).map((_, at) => trail.slice(0, at + 1));
		return [section, ...(group === undefined ? [] : [group]), ...above.flatMap((way) => [trailKey(way), trailKey(way, ENTRY_RELATION.parts)])];
	}
}

defineElement(SHU_TAG.UNIFICATION, ShuUnification);
