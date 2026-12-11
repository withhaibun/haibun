/**
 * <shu-graph-filter>: type checkbox legend + per-type sample-limit slider
 * shared by every graph view. Hosts publish their raw data via `setSource`;
 * on change, the component dispatches `graph-filter-change` with
 * `{ overrides, perTypeLimit }` (the user's explicit per-type show/hide choices;
 * hosts combine them with the hidden groups' types). Bubbles +
 * composed so any ancestor can listen.
 *
 * Time-aware. The filter is itself a `ShuElement`, so it receives TIME_SYNC
 * directly and derives the visible cluster list from the host's snapshot
 * (`knownClusters`) plus the time-filtered subset of the host's quads. Hosts
 * call `setSource` whenever the data changes; the filter handles cursor moves
 * on its own. The shared projection is `graph-filter-projection.ts`.
 *
 * Visible only when the host carries `show-controls`: the column-pane's
 * settings toggle is the single switch for revealing every settings surface.
 */
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import * as z from "zod";
import { ariaOnControl } from "../../../domains/aria.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { consumeGraphScope, heldGraphScope } from "../controllers/graph-scope.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { shuBaseStyles, shuRowSeparated, SHU_ACCENT_CONTROL_CSS } from "../../components/styles.js";
import { SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";

import { DEFAULT_PER_TYPE_LIMIT, MAX_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { colorForType } from "../derivations/type-colors.js";
import { storedFields } from "../../controllers/setting-controller.js";
import { predicateIri, typeGroups } from "../../controllers/catalog-controller.js";
import {
	projectFilterClusters,
	offeredTypes,
	type TGroupChip,
	subjectScopedOverrides,
	derivePredicates,
	explicitlyHidden,
	RECENCY_ALL,
	RECENCY_PRESETS,
	filterQuadsByAccess,
	type TRecencyFilter,
} from "../derivations/graph-filter.js";
import { ACCESS_SCOPE, AccessScopeSchema } from "@haibun/core/lib/records/domains/access-ring.js";
import { isSchemaType } from "../../../derivations/ontology-projection.js";
import { SCHEMA_TYPES } from "../../../domains/ontology.js";
import { FILTER_TERM, predicateTerm } from "../../../domains/filter-terms.js";
import { descriptionOf, labelledAs } from "../../components/accessible-attributes.js";
import { fieldsWithValues, subSearchSelects, subSearchesOfType, withSubSearch, type TSubSearchControls } from "../../components/sub-search-selects.js";
import { hasUsableSelectValues, setSelectValues } from "../../controllers/catalog-controller.js";
import { selectValuesFor } from "../../controllers/read-controller.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import "./shu-chip-group.js";
import "../../components/shu-field.js";
import type { TChip, TChipSub } from "./shu-chip-group.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { TimelineViewController } from "../../controllers/timeline-view-controller.js";
import { clamp } from "../../derivations/layout.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";

/** The filter's sub-search controls of `type`: keyed by the type, a hyphen and the field, and named by the type and the field. */
const subSearchesOfFilter = (type: string): TSubSearchControls => ({
	control: SHU_CONCERNS["graph-filter-query"],
	option: SHU_CONCERNS["graph-filter-query-option"],
	keyOf: (field) => `${type}-${field}`,
	nameOf: (field) => `${type} ${field}`,
});

const StateSchema = z.object({
	// The user's EXPLICIT per-type visibility choices (true = shown, false = hidden). A type absent here follows the
	// hidden groups of types. Persisted, and combined with that default via effectiveHiddenTypes.
	// Storing only deliberate choices, never a seeded default, is what lets a default change re-apply and prevents
	// writing the default irreversibly into the user's cookie.
	overrides: z.record(z.string(), z.boolean()),
	// The user's explicit per-PREDICATE visibility choices (false = the edges drawn for that predicate are hidden).
	// A predicate absent here is shown; only deliberate choices are stored, exactly as with the type overrides.
	predicateOverrides: z.record(z.string(), z.boolean()),
	perTypeLimit: z.number().int().positive(),
	// The class expression that narrows each type's sample to the records it selects (a type absent here draws its sample as it is).
	// Persisted, kept in a saved scene and written by a link that opens the graph on the records of a field's value.
	queries: z.record(z.string(), z.string()),
	recency: z.string(),
	recencyScope: AccessScopeSchema,
	showControls: z.boolean(),
	// Transient UI for the 1️⃣ tool: while it waits, the next chip press, a type or a property, shows ONLY that one instead of
	// toggling it. One press's state, not a durable choice, so it is kept off persistFields.
	soloWaiting: z.boolean().describe("Solo: press this, then a type or property chip, to show only that one").meta(ariaOnControl("pressed")),
	// The words the search field holds, and how many nodes the graph found for them: transient, never persisted.
	searchWords: z.string(),
	searchCount: z.number().int(),
});

/** The filter's state before a reader chooses: every type and predicate follows its default, at the default sample limit (CA4D7). */
const FILTER_INITIAL_STATE: z.input<typeof StateSchema> = {
	overrides: {},
	predicateOverrides: {},
	perTypeLimit: DEFAULT_PER_TYPE_LIMIT,
	queries: {},
	recency: RECENCY_ALL,
	recencyScope: ACCESS_SCOPE.both,
	showControls: false,
	soloWaiting: false,
	searchWords: "",
	searchCount: 0,
};

export class ShuGraphFilter extends ShuElement<typeof StateSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** The instant this view shows, which is the page's time cursor or the moment `data-snapshot-time` states. */
	readonly #timeline = new TimelineViewController(this);
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** A rule sets the view settings off the chips, so the graph's own options read as their own thing rather than the tail of
	 *  the legend. The limit slider takes a width, which a range input needs to be dragged; every other control sizes itself. */
	static styles = [
		shuBaseStyles,
		css`
			:host { padding: var(--shu-space-2) var(--shu-space-4); background: var(--shu-bg); border-bottom: var(--shu-border-w) solid var(--shu-border); }
			:host(:not([data-show-controls])) { display: none; }
			.row { display: flex; gap: var(--shu-space-3); align-items: center; flex-wrap: wrap; }
			${unsafeCSS(shuRowSeparated(".row"))}
			.row.view-settings { margin-top: var(--shu-space-2); padding-top: var(--shu-space-2); border-top: var(--shu-border-w) solid var(--shu-border); }
			.row[hidden] { display: none; }
			input[type=range] { width: 120px; }
			.quad-count { color: var(--shu-fg-faded); }
			.solo { cursor: pointer; background: var(--shu-bg); color: var(--shu-fg); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); padding: var(--shu-space-1) var(--shu-space-2); line-height: 1; }
			.solo[aria-pressed="true"] { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
			:host([data-solo-waiting]) shu-chip-group { cursor: crosshair; }
		`,
	];

	/** The hidden/limit choice persists across reloads (ShuElement.persistFields). The main graph's key is shared by every
	 *  embedded filter of the main graph; a host whose choices stay independent (a class browser scoped to the schema) provides
	 *  its own graph scope, giving its filter its own store. */
	static persistFields = ["overrides", "predicateOverrides", "perTypeLimit", "queries", "recency", "recencyScope"] as const;
	/** The graph scope the host above it provides. */
	readonly #scope = consumeGraphScope(this);

	protected override get persistKey(): string {
		return heldGraphScope(this.#scope).persist;
	}

	/** Hosts read this before their first fetch so the persisted overrides apply on initial load (without a second round-trip).
	 * Reads the same persistFields store the instance restores from (per `scope`, the persist scope its graph scope states). Hosts
	 * combine these overrides with the hidden groups via `effectiveHiddenTypes`: the default is
	 * never persisted here. A field the store doesn't hold keeps its initial state; stored fields the schema refuses throw,
	 * as the instance's own restore does. */
	static getPersistedFilter(scope: string): {
		overrides: Record<string, boolean>;
		hiddenPredicates: string[];
		perTypeLimit: number;
		queries: Record<string, string>;
		recency: TRecencyFilter;
	} {
		const parsed = StateSchema.safeParse({ ...FILTER_INITIAL_STATE, ...storedFields(SHU_TAG.GRAPH_FILTER, scope) });
		if (!parsed.success) throw new Error(`the fields stored for <${SHU_TAG.GRAPH_FILTER}> don't match its schema (${errorDetail(parsed.error)}). Remove its cookie.`);
		return {
			overrides: parsed.data.overrides,
			hiddenPredicates: explicitlyHidden(parsed.data.predicateOverrides),
			perTypeLimit: parsed.data.perTypeLimit,
			queries: parsed.data.queries,
			recency: { preset: parsed.data.recency, scope: parsed.data.recencyScope },
		};
	}

	private knownClusters = new Map<string, TCluster>();
	private valuesRequested = new Set<string>();
	private quads: TQuad[] = [];
	private activeAccessKeys: ReadonlySet<string> | null = null;
	/** The type an index states as the host's subject, which scopes the legend as it scopes the graph, or null for the whole store. */
	private subject: string | null = null;

	constructor() {
		// persistFields restores overrides/perTypeLimit on connect; the initial state holds until then.
		super(StateSchema, FILTER_INITIAL_STATE);
	}

	/**
	 * Publish the host's current data. Hosts call this whenever the snapshot
	 * arrives or the quad set changes; the filter takes it from there and
	 * re-derives its legend on every TIME_SYNC.
	 */
	setSource(knownClusters: Map<string, TCluster>, quads: TQuad[], activeAccessKeys: ReadonlySet<string> | null, subject: string | null): void {
		this.knownClusters = knownClusters;
		this.quads = quads;
		this.activeAccessKeys = activeAccessKeys;
		this.subject = subject;
		this.requestUpdate();
	}

	/** Show ONLY these types (the rest hidden), driving the SAME change path a legend click takes, so the legend,
	 * the host's data refetch, and persistence all stay in sync. For graph-control steps that scope the view. */
	setVisibleTypes(types: string[]): void {
		const keep = new Set(types);
		const overrides = { ...this.state.overrides };
		for (const t of this.knownClusters.keys()) overrides[t] = keep.has(t);
		this.setState({ overrides });
		this.dispatchChange();
	}

	/** Show or hide the edges of the named predicates: the same change path the properties chips take. */
	setPredicateVisibility(predicates: string[], visible: boolean): void {
		const predicateOverrides = { ...this.state.predicateOverrides };
		for (const pr of predicates) predicateOverrides[pr] = visible;
		this.setState({ predicateOverrides });
		this.dispatchChange();
	}

	/** Reveal or hide SPECIFIC types without touching the others' visibility: the additive counterpart to setVisibleTypes
	 *  (which is show-only). Ticking a default-hidden type (the merged schema's Class/Property) reveals it ALONGSIDE the
	 *  live data, exactly as ticking its chip does. */
	setTypeVisibility(types: readonly string[], visible: boolean): void {
		const overrides = { ...this.state.overrides };
		for (const t of types) overrides[t] = visible;
		this.setState({ overrides });
		this.dispatchChange();
	}

	/**
	 * A scene's remembered choices, announced as every other change to them is. The host derives what the graph shows
	 * from the filter's report rather than by reading its state, so choices restored silently would leave the legend
	 * stating one thing and the graph showing another.
	 */
	override applySceneState(fields: Record<string, unknown>): void {
		super.applySceneState(fields);
		this.dispatchChange();
	}

	private dispatchChange(): void {
		// overrides/perTypeLimit persist automatically via setState (persistFields); the dispatch just notifies hosts, which
		// combine the overrides with the hidden groups (effectiveHiddenTypes) to derive what renders.
		this.dispatchEvent(
			new CustomEvent(SHU_EVENT.GRAPH_FILTER_CHANGE, {
				detail: {
					overrides: this.state.overrides,
					hiddenPredicates: this.hiddenPredicates(),
					perTypeLimit: this.state.perTypeLimit,
					queries: this.state.queries,
					recency: { preset: this.state.recency, scope: this.state.recencyScope },
				},
				bubbles: true,
				composed: true,
			}),
		);
	}

	/** Hovering a type label previews it, broadcast so the graph views dim the other types. null ends the preview. */
	private previewType(type: string | null): void {
		this.dispatchEvent(new CustomEvent(SHU_EVENT.GRAPH_TYPE_PREVIEW, { detail: { type }, bubbles: true, composed: true }));
	}

	/** The predicates whose edges are hidden: the explicit unticks; everything else shows. */
	private hiddenPredicates(): string[] {
		return explicitlyHidden(this.state.predicateOverrides);
	}

	private onPredicateToggle = (predicate: string, checked: boolean): void => {
		if (this.state.soloWaiting) {
			this.endSoloWait();
			this.setVisiblePredicates([predicate]); // show only this predicate's edges: the same gesture a type takes
			return;
		}
		this.setPredicateVisibility([predicate], checked);
	};

	/** The tool acts once: it stops waiting as it acts, so the next chip press is an ordinary tick. */
	private endSoloWait(): void {
		this.setState({ soloWaiting: false });
		this.toggleAttribute("data-solo-waiting", false);
	}

	/** Show ONLY these predicates' edges: every other predicate in the data is hidden. The solo tool's action on a
	 *  property chip, and the counterpart of setVisibleTypes. */
	setVisiblePredicates(predicates: string[]): void {
		const keep = new Set(predicates);
		const predicateOverrides = { ...this.state.predicateOverrides };
		for (const { predicate } of derivePredicates(this.#timeline.shownBy(this.quads))) predicateOverrides[predicate] = keep.has(predicate);
		this.setState({ predicateOverrides });
		this.dispatchChange();
	}

	private deriveClusters(visibleQuads: TQuad[]): TCluster[] {
		return projectFilterClusters({
			knownClusters: this.knownClusters,
			allQuads: this.quads,
			visibleQuads,
			timeCursor: this.#timeline.cursor,
			recencyActive: this.activeAccessKeys !== null,
		});
	}

	private clampLimit(raw: string): number {
		return clamp(Math.round(parseInt(raw, 10)), 1, MAX_PER_TYPE_LIMIT);
	}

	/** A host slotting its options after this filter first rendered, re-render, so the settings row appears with them.
	 *  A CSS-only gate cannot stand in: `:host(:has([slot="view-settings"]))` does not match here, and the row then stays
	 *  hidden with every option rendered inside it. */
	private onViewSettingsSlotChange = (): void => this.requestUpdate();

	/** Track the drag so the value label follows the handle; the refetch waits for the release (onLimitChange). */
	private onLimitInput = (e: Event): void => {
		this.setState({ perTypeLimit: this.clampLimit((e.target as HTMLInputElement).value) });
	};

	private onLimitChange = (e: Event): void => {
		this.setState({ perTypeLimit: this.clampLimit((e.target as HTMLInputElement).value) });
		this.dispatchChange();
	};

	private onRecencyChange = (e: Event): void => {
		this.setState({ recency: (e.target as HTMLSelectElement).value });
		this.dispatchChange();
	};

	private onRecencyScopeChange = (e: Event): void => {
		const parsed = AccessScopeSchema.safeParse((e.target as HTMLSelectElement).value);
		if (!parsed.success) return;
		this.setState({ recencyScope: parsed.data });
		this.dispatchChange();
	};

	/** A host-driven raise (the +N-more cluster expand) takes the SAME change path a slider release takes:
	 *  the filter owns the limit, persists it, and its dispatch drives the host's one refetch handler. */
	raiseLimitTo(perTypeLimit: number): void {
		this.setState({ perTypeLimit: clamp(perTypeLimit, 1, MAX_PER_TYPE_LIMIT) });
		this.dispatchChange();
	}

	/** Narrows the sample of `type` to the records the sub-search of `field` selects, or draws it whole where `value` is empty. */
	private onSubSearch(type: string, field: string, value: string): void {
		const { [type]: _, ...others } = this.state.queries;
		const x = withSubSearch(type, this.state.queries[type] ?? null, field, value);
		this.setState({ queries: x === null ? others : { ...others, [type]: x } });
		this.dispatchChange();
	}

	/** Narrows the samples to `queries`, each type's class expression, as a link that opens the graph on a field's value states them. */
	setQueries(queries: Record<string, string>): void {
		this.setState({ queries });
		this.dispatchChange();
	}

	/** The chip whose sub-searches are open beneath its group: a type's, or a group's types'. One at a time. */
	private openChip: string | null = null;

	private onChipOpen = (id: string | null): void => {
		this.openChip = id;
		this.requestUpdate();
	};

	/** The sub-searches `types` offer, as a chip states them: none where no type offers one, else the fields the queries narrow them by. */
	private subOf(types: readonly string[]): { sub?: TChipSub } {
		if (!types.some((type) => fieldsWithValues(type).length > 0)) return {};
		return { sub: { narrowedBy: types.flatMap((type) => Object.keys(subSearchesOfType(type, this.state.queries[type] ?? null).selected)) } };
	}

	/** The sub-searches of `types`, with the count of each queried one, as the children that the chip `id`'s group shows while `id` is open. */
	private detailOf(id: string, types: readonly string[], clusters: readonly TCluster[]): TemplateResult | typeof nothing {
		if (this.openChip !== id) return nothing;
		return html`<span slot="detail">${types.flatMap((type) => subSearchSelects(type, this.state.queries[type] ?? null, subSearchesOfFilter(type), (field, value) => this.onSubSearch(type, field, value)))}${clusters
			.filter((c) => types.includes(c.type) && this.state.queries[c.type] !== undefined)
			.map((c) => this.restOf(c))}</span>`;
	}

	/** States how many records of a queried type the graph draws and how many it leaves out. */
	private restOf({ type, sampledCount, omittedCount }: TCluster): TemplateResult {
		return html`<span class="meta" data-concern=${SHU_CONCERNS["graph-filter-queried-rest"]} data-concern-key=${type}>${`${type}: ${sampledCount} drawn, ${omittedCount} not drawn`}</span>`;
	}

	/** Draws every record of each type's sample: the queries are cleared. */
	private clearQueries = (): void => {
		this.setState({ queries: {} });
		this.dispatchChange();
	};

	/** Reads the values the fields of `type` take, which its sub-searches offer, once for each type the filter draws. */
	private loadSubSearchValues(types: readonly string[]): void {
		for (const type of types) {
			if (this.valuesRequested.has(type) || hasUsableSelectValues(type)) continue;
			this.valuesRequested.add(type);
			void Promise.resolve()
				.then(() => selectValuesFor(type))
				.then(
					(values) => {
						setSelectValues(type, values);
						this.requestUpdate();
					},
					(err: unknown) => reportToRun("warn", SHU_TAG.GRAPH_FILTER, "the sub-searches' values were not read", { error: errorDetail(err) }),
				);
		}
	}

	/** The "solo" tool: press it, then a type or property chip, and only that one shows (the rest hide). */
	private toggleSolo = (): void => {
		const soloWaiting = !this.state.soloWaiting;
		this.setState({ soloWaiting });
		// The waiting cue covers every chip group in the row, so it rides the host rather than one group's row.
		this.toggleAttribute("data-solo-waiting", soloWaiting);
	};

	render(): TemplateResult {
		const visibleQuads = filterQuadsByAccess(this.#timeline.shownBy(this.quads), this.activeAccessKeys); // ONE time- and recency-filtered pass, shared by clusters, predicates and count
		const clusters = this.deriveClusters(visibleQuads)
			.slice()
			.sort((a, b) => a.type.localeCompare(b.type));
		// Chip checked = effectively visible: the user's explicit override, else the scope of the subject and the hidden groups. One source.
		const types = clusters.map((c) => c.type);
		const offered = offeredTypes(clusters, subjectScopedOverrides(types, this.subject, this.state.overrides), typeGroups(), new Set(Object.keys(this.state.queries)));
		const hiddenTypes = offered.hidden;
		const typeChip = (c: TCluster): TChip => ({
			id: c.type,
			label: c.type,
			checked: !hiddenTypes.has(c.type),
			color: colorForType(c.type),
			...(c.totalCount > 0 ? { count: { total: c.totalCount, saturated: c.saturated === true } } : {}),
		});
		// A schema-scoped host (`data-schema-only`, the class browser) filters the vocabulary itself: the legend carries
		// only the Class + Property chips. The instance-data controls are absent: they don't have a subject when the host doesn't offer an
		// instance type.
		if (this.dataset.schemaOnly !== undefined)
			return this.rows([
				html`<shu-chip-group name="schema" .chips=${clusters.filter((c) => isSchemaType(c.type)).map(typeChip)} .onToggle=${this.onChipToggle} .onPreview=${this.onChipPreview}></shu-chip-group>`,
			]);
		// The data types and the schema terms are different kinds of thing: the types get chips; the whole schema
		// (classes & predicates) reveals through ONE toggle, since its two term kinds show together or not at all.
		const schemaClusters = clusters.filter((c) => isSchemaType(c.type));
		const schemaShown = schemaClusters.length > 0 && schemaClusters.every((c) => !hiddenTypes.has(c.type));
		const hiddenPreds = new Set(this.hiddenPredicates());
		const hiddenGroups = offered.groups;
		const groupChipsTpl =
			hiddenGroups.length === 0
				? nothing
				: html`<shu-chip-group
						name=${FILTER_TERM.groups.label}
						description=${FILTER_TERM.groups.iri}
						.chips=${hiddenGroups.map(({ group, label, types: held, shown }): TChip => ({ id: group, label, checked: shown, count: counted(held.length), ...this.subOf(held.filter((type) => offered.drawn.includes(type))) }))}
						.onToggle=${this.onGroupToggle(hiddenGroups)}
						.open=${this.openChip}
						.onOpen=${this.onChipOpen}
						>${hiddenGroups.map(({ group, types: held }) =>
							this.detailOf(
								group,
								held.filter((type) => offered.drawn.includes(type)),
								clusters,
							),
						)}</shu-chip-group
					>`;
		const predicateChips = derivePredicates(visibleQuads).map((p): TChip => {
			const { label, iri } = predicateTerm(p.predicate, predicateIri);
			return { id: p.predicate, label, checked: !hiddenPreds.has(p.predicate), count: counted(p.count), ...(iri === undefined ? {} : { description: iri }) };
		});
		if (this.state.showControls) this.loadSubSearchValues(offered.drawn);
		const queried = Object.keys(this.state.queries).length > 0;
		return this.rows([
			html`<shu-chip-group name=${FILTER_TERM.types.label} description=${FILTER_TERM.types.iri} .chips=${offered.chips.map((c) => ({ ...typeChip(c), ...this.subOf(offered.drawn.filter((type) => type === c.type)) }))} .onToggle=${this.onChipToggle} .onPreview=${this.onChipPreview} .open=${this.openChip} .onOpen=${this.onChipOpen}
					>${offered.chips.map((c) =>
						this.detailOf(
							c.type,
							offered.drawn.filter((type) => type === c.type),
							clusters,
						),
					)}</shu-chip-group
				>
				<shu-field label="search">
					<input type="search" data-concern=${SHU_CONCERNS["graph-filter-search"]} .value=${this.state.searchWords} @input=${this.onSearch} />
					<span class="meta" data-concern=${SHU_CONCERNS["graph-filter-search-count"]}>${this.state.searchCount} found</span>
				</shu-field>
				${groupChipsTpl}
				<button type="button" class="solo" data-concern=${SHU_CONCERNS["graph-filter-solo"]} ${this.controlOf("soloWaiting")} ${labelledAs(FILTER_TERM.showOnly.label)} ${descriptionOf(FILTER_TERM.showOnly.iri)} title=${FILTER_TERM.showOnly.iri} @click=${this.toggleSolo}>1️⃣</button>`,
			html`<shu-chip-group name=${FILTER_TERM.properties.label} description=${FILTER_TERM.properties.iri} .chips=${predicateChips} .onToggle=${this.onPredicateToggle}></shu-chip-group>`,
			html`				<button type="button" data-concern=${SHU_CONCERNS["graph-filter-queries-clear"]} ?disabled=${!queried} @click=${this.clearQueries}>show every record</button>`,
			html`<shu-field label=${`${FILTER_TERM.types.label} & ${FILTER_TERM.properties.label}`} trailing>
					<input type="checkbox" data-concern=${SHU_CONCERNS["graph-filter-schema"]} .checked=${schemaShown} @change=${this.onSchemaToggle} />
				</shu-field>
				<shu-field label=${FILTER_TERM.perTypeLimit.label} description=${FILTER_TERM.perTypeLimit.iri}>
					<input type="range" data-concern=${SHU_CONCERNS["graph-filter-limit"]} min="10" max=${MAX_PER_TYPE_LIMIT} step="10" .value=${String(this.state.perTypeLimit)} @input=${this.onLimitInput} @change=${this.onLimitChange} />
					<span class="meta" data-concern=${SHU_CONCERNS["graph-filter-limit-value"]}>${this.state.perTypeLimit}</span>
				</shu-field>
				<shu-field label=${FILTER_TERM.activity.label} description=${FILTER_TERM.activity.iri}>
					<select data-concern=${SHU_CONCERNS["graph-filter-recency"]} .value=${this.state.recency} @change=${this.onRecencyChange}>
						${RECENCY_PRESETS.map((p) => html`<option value=${p.value} ?selected=${this.state.recency === p.value}>${p.label}</option>`)}
					</select>
					${
						this.state.recency === RECENCY_ALL
							? ""
							: html`<select data-concern=${SHU_CONCERNS["graph-filter-recency-scope"]} .value=${this.state.recencyScope} @change=${this.onRecencyScopeChange}>
								<option value=${ACCESS_SCOPE.both} ?selected=${this.state.recencyScope === ACCESS_SCOPE.both}>reads &amp; writes</option>
								<option value=${ACCESS_SCOPE.writes} ?selected=${this.state.recencyScope === ACCESS_SCOPE.writes}>writes</option>
								<option value=${ACCESS_SCOPE.reads} ?selected=${this.state.recencyScope === ACCESS_SCOPE.reads}>reads</option>
							</select>`
					}
				</shu-field>
				<span class="quad-count" title=${FILTER_TERM.quads.iri} ${descriptionOf(FILTER_TERM.quads.iri)}>${visibleQuads.length} ${FILTER_TERM.quads.label}</span>`,
		]);
	}

	/** The filter's rows, each on its own line, with the host's view-settings slot last. */
	private rows(rows: TemplateResult[]): TemplateResult {
		return html`${rows.map((row) => html`<div class="row">${row}</div>`)}
			<div class="row view-settings" ?hidden=${!this.querySelector('[slot="view-settings"]')}>
				<slot name="view-settings" @slotchange=${this.onViewSettingsSlotChange}></slot>
			</div>`;
	}

	/** A type chip through the shared group element: the solo tool intercepts the toggle exactly as it intercepted a
	 *  chip click, so the 1-tool works the same through the reusable chips. */
	private onChipToggle = (type: string, checked: boolean): void => {
		if (this.state.soloWaiting) {
			this.endSoloWait();
			this.setVisibleTypes([type]); // show only this type, via the same change path a legend click takes
			return;
		}
		this.setTypeVisibility([type], checked);
	};

	/** A group chip: it shows or hides the types the group holds, and the solo tool shows those types alone, as it does a type. */
	private onGroupToggle =
		(groups: readonly TGroupChip[]) =>
		(group: string, checked: boolean): void => {
			const types = groups.find((held) => held.group === group)?.types ?? [];
			if (!this.state.soloWaiting) return this.setTypeVisibility(types, checked);
			this.endSoloWait();
			this.setVisibleTypes(types);
		};

	private onChipPreview = (type: string | null): void => this.previewType(type);

	/** The count the graph found for the search's words, stated by the field. */
	setSearchCount(count: number): void {
		this.setState({ searchCount: count });
	}

	/** The search field's words: broadcast so the graph matches them against its drawn nodes and reports the count back. */
	private onSearch = (e: Event): void => {
		const words = (e.target as HTMLInputElement).value
			.toLowerCase()
			.split(/\s+/)
			.filter((w) => w.length > 0);
		this.setState({ searchWords: (e.target as HTMLInputElement).value });
		this.dispatchEvent(new CustomEvent(SHU_EVENT.GRAPH_SEARCH, { detail: { words }, bubbles: true, composed: true }));
	};

	/** The one classes-&-predicates toggle: the two schema term kinds reveal together or hide together. */
	private onSchemaToggle = (e: Event): void => {
		const on = (e.target as HTMLInputElement).checked;
		this.setTypeVisibility(SCHEMA_TYPES, on);
	};
}

defineElement(SHU_TAG.GRAPH_FILTER, ShuGraphFilter);
