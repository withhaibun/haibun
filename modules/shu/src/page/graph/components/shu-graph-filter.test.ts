// @vitest-environment jsdom
// The filter's two host modes: the main graph's legend: its groups of chips (types, properties) plus the instance-data
// controls: and a schema-scoped host (data-schema-only, the class browser) carrying only the Class + Property chips
// with an independent persistence scope. Chips are rendered by <shu-chip-group>, so a chip is one shadow deeper.
import { mounted } from "../../../test/setup.js";
import { ANY, type ShuChoices } from "../../components/shu-choices.js";
import { CLASS_LABEL, PROPERTY_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "./shu-graph-filter.js";
import { DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import type { ShuGraphFilter } from "./shu-graph-filter.js";
import { MAIN_GRAPH_SCOPE, persistingUnder, provideGraphScope } from "../controllers/graph-scope.js";
import { pagePreferences } from "../../browser/root.js";
import { declareSpec } from "../../../test/catalog-fixture.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import "../../components/shu-chip-group.js";
import { CHIP_STATES } from "../../../domains/chip-states.js";
import { setSelectValues } from "../../controllers/catalog-controller.js";
import type { TSelectOption } from "../../derivations/catalog.js";
import { INSTANCE_OF } from "../../../domains/ontology.js";
import { FILTER_TERM, type TTerm } from "../../../domains/filter-terms.js";
import { COUNT_CEILING, statedTotal } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector, concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { storedFieldsKey } from "../../adapters/stored-preferences.js";

const cluster = (type: string): TCluster => ({ type, totalCount: 2, sampledCount: 2, omittedCount: 0, sampledSubjects: [`${type}-1`, `${type}-2`], displayLabels: {} });
/** A sub-search's options, each labelled by its own text, as a property's are. */
const valuesOf = (...values: string[]): TSelectOption[] => values.map((value) => ({ value, label: value }));

const CLUSTERS = new Map<string, TCluster>([
	["Email", cluster("Email")],
	[CLASS_LABEL, cluster(CLASS_LABEL)],
	[PROPERTY_LABEL, cluster(PROPERTY_LABEL)],
]);

/** Resolves once the filter and each of its chip groups have drawn. */
async function drawn(el: ShuGraphFilter): Promise<void> {
	await el.updateComplete;
	for (const group of el.shadowRoot?.querySelectorAll<ShuGraphFilter>(SHU_TAG.CHIP_GROUP) ?? []) await group.updateComplete;
}

/** One typed reference (objectType present) is one edge, so the properties group offers `inReplyTo`. */
const QUADS: TQuad[] = [
	{ accessLevel: Access.confidential, subject: "Email-2", predicate: "inReplyTo", object: "Email-1", objectType: "Email", namedGraph: "Email", timestamp: 1 },
	{ accessLevel: Access.confidential, subject: "Email-2", predicate: "references", object: "Email-1", objectType: "Email", namedGraph: "Email", timestamp: 1 },
];

/** The chips the filter shows, across its groups: the chips render inside <shu-chip-group>'s own shadow root. */
function chipLabels(el: ShuGraphFilter, group?: string): HTMLElement[] {
	const groups = Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).filter((g) => group === undefined || g.getAttribute("name") === group);
	return groups.flatMap((g) => Array.from(g.shadowRoot?.querySelectorAll<HTMLElement>(".chip") ?? []));
}
/** What a chip group renders of its own: a panel's controls are inside <shu-chip-group>'s shadow root, one deeper than the filter's. */
const inChips = <T extends Element>(el: ShuGraphFilter, selector: string): T[] =>
	Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).flatMap((g) => Array.from(g.shadowRoot?.querySelectorAll<T>(selector) ?? []));
/** The name of each chip's box, by which a reader finds the chip. */
const chipsOf = (el: ShuGraphFilter, group?: string): string[] => chipLabels(el, group).map((chip) => chip.querySelector("input")?.getAttribute("aria-label") ?? "");

async function mount(schemaOnly: boolean, clusters: Map<string, TCluster> = CLUSTERS, subject: string | null = null): Promise<ShuGraphFilter> {
	const el = document.createElement(SHU_TAG.GRAPH_FILTER) as ShuGraphFilter;
	if (schemaOnly) {
		el.setAttribute("data-schema-only", "");
		el.dataset.persistScope = "class-browser";
	}
	el.setAttribute("show-controls", "");
	document.body.appendChild(el);
	el.setSource(clusters, QUADS, subject, !schemaOnly);
	await drawn(el);
	return el;
}

describe("shu-graph-filter host modes", () => {
	beforeEach(() => {
		// The filter draws after the page reads actuality's steps.
		declareSpec({ types: [] });
		pagePreferences().forget(SHU_TAG.GRAPH_FILTER, MAIN_GRAPH_SCOPE);
	});

	it("opens classes and closes properties by default, then remembers both disclosures across a reload", async () => {
		const el = await mount(false);
		const sections = (): HTMLDetailsElement[] => Array.from(el.shadowRoot?.querySelectorAll<HTMLDetailsElement>("details.shu-disclosure") ?? []);
		const [classes, properties] = sections();
		expect([classes?.querySelector("summary")?.textContent.trim(), properties?.querySelector("summary")?.textContent.trim()]).toEqual([
			"classes shown/total",
			"properties shown/total",
		]);
		expect([classes?.querySelector(".filter-count")?.textContent, properties?.querySelector(".filter-count")?.textContent]).toEqual(["shown/total", "shown/total"]);
		expect([classes?.open, properties?.open]).toEqual([true, false]);
		if (!classes || !properties) throw new Error("the filter doesn't render its class and property disclosures");
		classes.querySelector("summary")?.click();
		await vi.waitFor(() => expect(el.state.classesOpen).toBe(false));
		properties.querySelector("summary")?.click();
		await vi.waitFor(() => expect(el.state.propertiesOpen).toBe(true));
		await drawn(el);
		pagePreferences().flush();
		const stored = JSON.parse(localStorage.getItem(storedFieldsKey(SHU_TAG.GRAPH_FILTER)) ?? "{}");
		expect(stored[MAIN_GRAPH_SCOPE]).toMatchObject({ classesOpen: false, propertiesOpen: true });
		el.remove();
		const restored = await mount(false);
		const reopened = Array.from(restored.shadowRoot?.querySelectorAll<HTMLDetailsElement>("details.shu-disclosure") ?? []);
		expect(reopened.map((section) => section.open)).toEqual([false, true]);
	});

	it("the legend groups the data types apart from the properties, with the instance-data controls", async () => {
		const el = await mount(false);
		expect(chipsOf(el, FILTER_TERM.types.label)).toContain("Email");
		// The schema terms are not type chips: they reveal through the one classes & predicates toggle.
		expect(chipsOf(el, FILTER_TERM.types.label)).not.toContain(CLASS_LABEL);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-schema"]))).not.toBeNull();
		// A property chip stands for the edges of one predicate: the typed references in the data.
		expect(chipsOf(el, FILTER_TERM.properties.label)).toEqual(["inReplyTo", "references"]);
		const email = chipLabels(el, FILTER_TERM.types.label).find((chip) => chip.querySelector("input")?.getAttribute("aria-label") === "Email");
		expect(email?.textContent.replace(/\s+/g, " ").trim(), "a chip shows its drawn records of its total beside its name").toBe("Email 2/2 ▸");
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-limit-value"]))).not.toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-solo"]))).not.toBeNull();
	});

	it("un-ticking a property reports its predicate as hidden, so a host drops those edges", async () => {
		const el = await mount(false);
		let detail: { hiddenPredicates?: string[] } | undefined;
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, ((e: CustomEvent) => {
			detail = e.detail;
		}) as EventListener);
		el.setPredicateVisibility(["inReplyTo"], false);
		expect(detail?.hiddenPredicates).toEqual(["inReplyTo"]);
		el.setPredicateVisibility(["inReplyTo"], true);
		expect(detail?.hiddenPredicates).toEqual([]);
	});

	it("soloing a SHOWN type leaves it shown: the solo tool acts on the tick, it does not also hide what it soloed", async () => {
		const el = await mount(false);
		const emailBox = (): HTMLInputElement => {
			const group = Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).find((g) => g.getAttribute("name") === FILTER_TERM.types.label);
			const chip = Array.from(group?.shadowRoot?.querySelectorAll(".chip") ?? []).find((l) => l.textContent.trim().startsWith("Email"));
			const box = chip?.querySelector("input");
			if (!box) throw new Error("the filter doesn't render an Email type chip to solo");
			return box as HTMLInputElement;
		};
		expect(emailBox().checked).toBe(true); // shown to begin with: the case that broke
		const solo = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-solo"])) as HTMLButtonElement | null;
		if (!solo) throw new Error("the filter doesn't render a solo tool to select");
		solo.click();
		await drawn(el);
		emailBox().click(); // press the shown chip: solo it
		await drawn(el);
		expect(emailBox().checked, "the soloed type stays shown").toBe(true);
		expect(chipsOf(el, FILTER_TERM.types.label)).toContain("Email");
	});

	it("solo works on a property too: the pressed predicate keeps its edges, every other predicate loses them", async () => {
		const el = await mount(false);
		let detail: { hiddenPredicates?: string[] } | undefined;
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, ((e: CustomEvent) => {
			detail = e.detail;
		}) as EventListener);
		const solo = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-solo"])) as HTMLButtonElement | null;
		if (!solo) throw new Error("the filter doesn't render a solo tool to select");
		solo.click();
		await drawn(el);
		const group = Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).find((g) => g.getAttribute("name") === FILTER_TERM.properties.label);
		const chip = Array.from(group?.shadowRoot?.querySelectorAll(".chip") ?? []).find((l) => l.textContent.trim().startsWith("inReplyTo"));
		const box = chip?.querySelector("input") as HTMLInputElement | undefined;
		if (!box) throw new Error("the filter doesn't render an inReplyTo property chip to solo");
		box.click();
		await drawn(el);
		expect(detail?.hiddenPredicates, "only the soloed predicate keeps its edges").toEqual(["references"]);
		expect(box.checked, "the soloed property stays shown").toBe(true);
	});

	it("a schema-only host offers ONLY the Class + Property chips and doesn't offer instance-data controls", async () => {
		const el = await mount(true);
		expect(chipsOf(el).sort()).toEqual([CLASS_LABEL, PROPERTY_LABEL]);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-limit-value"]))).toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-solo"]))).toBeNull();
	});

	it("persists under the graph scope its host provides, restored at its first connection, and under the main graph's without a provider", async () => {
		pagePreferences().write(SHU_TAG.GRAPH_FILTER, "class-browser", () => ({ perTypeLimit: 7 }));
		const host = document.body.appendChild(document.createElement("div"));
		provideGraphScope(host, persistingUnder("class-browser"));
		const scoped = host.appendChild(document.createElement(SHU_TAG.GRAPH_FILTER) as ShuGraphFilter);
		await scoped.updateComplete;
		expect((scoped as unknown as { persistKey: string }).persistKey).toBe("class-browser");
		expect(scoped.state.perTypeLimit, "the value stored under the provided scope, restored as it connects").toBe(7);
		const plain = await mounted(document.createElement(SHU_TAG.GRAPH_FILTER) as ShuGraphFilter);
		expect((plain as unknown as { persistKey: string }).persistKey).toBe(MAIN_GRAPH_SCOPE);
		expect(plain.state.perTypeLimit, "the main graph's store holds its own").not.toBe(7);
	});
});

describe("the queries that narrow each type's sample", () => {
	beforeEach(() => {
		declareSpec({ types: [] });
	});

	it("reports a type's query to the host, keeps it, and draws every record again once it is cleared", async () => {
		const el = await mount(false);
		const reported: Array<Record<string, string>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => reported.push((e as CustomEvent<{ queries: Record<string, string> }>).detail.queries));
		el.setQueries({ Email: 'folder value "Drafts"' });
		expect(reported.at(-1)).toEqual({ Email: 'folder value "Drafts"' });
		expect(el.state.queries).toEqual({ Email: 'folder value "Drafts"' });
		await el.updateComplete;
		el.shadowRoot?.querySelector<HTMLButtonElement>(`[data-concern="${SHU_CONCERNS["graph-filter-queries-clear"]}"]`)?.click();
		expect(reported.at(-1)).toEqual({});
	});
});

describe("the legend of hidden groups and of a subject", () => {
	const GROUPED = new Map<string, TCluster>([
		...CLUSTERS,
		["SeqPath", cluster("SeqPath")],
		["Binding", cluster("Binding")],
		["Capability", cluster("Capability")],
		["Person", cluster("Person")],
	]);
	const SPEC = { types: ["Email", "Person", "SeqPath", "Binding", "Capability"], instrumentationTypes: ["SeqPath"], configurationTypes: ["Binding", "Capability"] };
	const boxOf = (el: ShuGraphFilter, group: string, name: string): HTMLInputElement | undefined =>
		chipLabels(el, group)
			.map((chip) => chip.querySelector("input"))
			.find((box) => box?.getAttribute("aria-label") === name) ?? undefined;

	beforeEach(() => {
		declareSpec(SPEC);
		pagePreferences().write(SHU_TAG.GRAPH_FILTER, MAIN_GRAPH_SCOPE, () => ({ overrides: {} }));
	});

	it("shows each hidden group as its own disclosure row with its class chips, and its types aren't in classes", async () => {
		const el = await mount(false, GROUPED);
		expect(chipsOf(el, "Instrumentation")).toEqual(["SeqPath"]);
		expect(chipsOf(el, "Configuration")).toEqual(["Binding", "Capability"]);
		expect(chipsOf(el, FILTER_TERM.types.label).sort()).toEqual(["Email", "Person"]);
		expect(boxOf(el, "Configuration", "Capability")?.checked, "a group's class is hidden until a reader shows it").toBe(false);
	});

	it("names each row by its label, and a group's row is closed until a reader opens it", async () => {
		const el = await mount(false, GROUPED);
		const rowOf = (label: string) => el.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["graph-filter-row"](label)));
		expect(rowOf(FILTER_TERM.types.label)?.open).toBe(true);
		expect(rowOf("Instrumentation")?.open).toBe(false);
		expect(rowOf("Instrumentation")?.querySelector("summary")?.textContent).toContain("Instrumentation");
	});

	it("reports a group's class as shown when a reader ticks its chip, and as hidden when unticked", async () => {
		const el = await mount(false, GROUPED);
		const changes: Array<Record<string, boolean>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => changes.push((e as CustomEvent).detail.overrides));
		boxOf(el, "Configuration", "Capability")?.click();
		await drawn(el);
		expect(changes.at(-1)).toEqual({ Capability: true });
		expect(boxOf(el, "Configuration", "Capability")?.checked).toBe(true);
		boxOf(el, "Configuration", "Capability")?.click();
		await drawn(el);
		expect(changes.at(-1)).toEqual({ Capability: false });
	});

	it("shows a group's class alone when the solo tool is pressed before its chip", async () => {
		const el = await mount(false, GROUPED);
		const changes: Array<Record<string, boolean>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => changes.push((e as CustomEvent).detail.overrides));
		el.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["graph-filter-solo"]))?.click();
		await drawn(el);
		boxOf(el, "Configuration", "Capability")?.click();
		await drawn(el);
		expect(changes.at(-1)).toMatchObject({ Email: false, Person: false, SeqPath: false, Binding: false, Capability: true });
	});

	it("scopes the type chips to the subject an index states, and shows the subject even where its group is hidden", async () => {
		const scoped = await mount(false, GROUPED, "Person");
		expect(boxOf(scoped, FILTER_TERM.types.label, "Person")?.checked).toBe(true);
		expect(boxOf(scoped, FILTER_TERM.types.label, "Email")?.checked, "a type that isn't the subject is hidden").toBe(false);
		document.body.innerHTML = "";
		const inGroup = await mount(false, GROUPED, "SeqPath");
		expect(boxOf(inGroup, "Instrumentation", "SeqPath")?.checked, "the subject's class shows").toBe(true);
	});
});

describe("the controls the filter offers for the types the graph draws, each named by its standard term", () => {
	const DRAWN = ["Email", "Person"];
	const CLUSTERS_OF_THREE = new Map<string, TCluster>([
		...DRAWN.map((type): [string, TCluster] => [type, cluster(type)]),
		["Note", { ...cluster("Note"), sampledCount: 0, sampledSubjects: [] }],
		["SeqPath", cluster("SeqPath")],
	]);
	const FIELD = "actuality";
	/** The sub-searches a chip's panel shows: each keyed by the type and the field. */
	const queriesOf = (el: ShuGraphFilter): string[] => inChips(el, `[data-concern="${SHU_CONCERNS["graph-filter-query"]}"]`).map((s) => s.getAttribute("data-concern-key") ?? "");
	/** The count of the chip `type`: the records the graph draws of that type, of the records it holds. */
	const countOf = (el: ShuGraphFilter, type: string): string | undefined =>
		inChips(el, `[data-concern="${SHU_CONCERNS["chip-group-count"]}"][data-concern-key="${type}"]`)[0]?.textContent.trim();
	/** Waits until the filter and its chip groups have drawn what the last change states. */
	const settle = async (el: ShuGraphFilter): Promise<void> => {
		await el.updateComplete;
		await Promise.all(Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).map((g) => (g as unknown as { updateComplete: Promise<unknown> }).updateComplete));
	};
	const queried = Object.fromEntries(DRAWN.map((type) => [type, `${FIELD} value "a"`]));
	/** The chip named `name` of the group `group`, as its body and its box. */
	const chipOf = (el: ShuGraphFilter, group: TTerm, name: string): { body?: HTMLButtonElement; box?: HTMLInputElement } => {
		const chip = Array.from(el.shadowRoot?.querySelectorAll(`${SHU_TAG.CHIP_GROUP}[name="${group.label}"]`) ?? [])
			.flatMap((g) => Array.from(g.shadowRoot?.querySelectorAll(".chip") ?? []))
			.find((c) => c.querySelector("input")?.getAttribute("aria-label") === name);
		return {
			body: chip?.querySelector<HTMLButtonElement>(concernSelector({ concern: SHU_CONCERNS["chip-group-body"] })) ?? undefined,
			box: chip?.querySelector("input") ?? undefined,
		};
	};
	const press = async (el: ShuGraphFilter, group: TTerm, name: string): Promise<void> => {
		chipOf(el, group, name).body?.click();
		await settle(el);
	};
	/** The caret of the chip `name`, which a group shows where the chip's panel holds controls. */
	const caretOf = (el: ShuGraphFilter, name: string, group: TTerm = FILTER_TERM.types): string | undefined =>
		chipOf(el, group, name).body?.querySelector(".caret")?.textContent.trim() ?? undefined;
	/** The number of the panel's fields that narrow the chip `name`, with the fields as its description. */
	const narrowedOf = (el: ShuGraphFilter, name: string): [string, string | null] | undefined => {
		const span = chipOf(el, FILTER_TERM.types, name).body?.querySelector(".narrowed");
		return span === null || span === undefined ? undefined : [span.textContent.trim(), span.getAttribute("aria-description")];
	};

	beforeEach(() => {
		declareSpec({ types: ["Email", "Person", "Note", "SeqPath"], instrumentationTypes: ["SeqPath"] });
		pagePreferences().write(SHU_TAG.GRAPH_FILTER, MAIN_GRAPH_SCOPE, () => ({ overrides: {} }));
		for (const type of CLUSTERS_OF_THREE.keys()) setSelectValues(type, { [FIELD]: valuesOf("a", "b") });
	});
	afterEach(() => {
		for (const type of CLUSTERS_OF_THREE.keys()) setSelectValues(type, {});
	});

	it("is read and changed in the type's chip, whether or not the type's fields offer values", async () => {
		const el = await mount(false);
		const reported: Array<Record<string, string>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => reported.push((e as CustomEvent<{ queries: Record<string, string> }>).detail.queries));
		el.setQueries({ Email: 'folder value "Drafts" or folder value "Sent"' });
		await settle(el);
		await press(el, FILTER_TERM.types, "Email");
		const [field] = inChips<HTMLInputElement>(el, `[data-concern="${SHU_CONCERNS["graph-filter-expression"]}"][data-concern-key="Email"]`);
		expect(field?.value, "the chip shows the query the graph draws by").toBe('folder value "Drafts" or folder value "Sent"');
		if (field === undefined) return;
		field.value = 'folder value "Sent"';
		field.dispatchEvent(new Event("change"));
		expect(reported.at(-1)).toEqual({ Email: 'folder value "Sent"' });
		field.value = "";
		field.dispatchEvent(new Event("change"));
		expect(reported.at(-1), "an empty query draws every record of the type").toEqual({});
	});

	it("opens a type's sub-searches in its own chip's panel, whose tab states the records the graph draws of the records it holds", async () => {
		const el = await mount(false, CLUSTERS_OF_THREE);
		el.setQueries(queried);
		await settle(el);
		expect(queriesOf(el), "no chip is open, so no sub-search shows").toEqual([]);
		expect(caretOf(el, "Email"), "a type that holds drawn records offers its sub-searches").toBeDefined();
		expect(caretOf(el, "Note"), "Note draws no record").toBeUndefined();
		await press(el, FILTER_TERM.types, "Email");
		expect(queriesOf(el)).toEqual([`Email-${FIELD}`]);
		expect(countOf(el, "Email")).toBe(`${cluster("Email").sampledCount}/${cluster("Email").totalCount}`);
		expect(el.shadowRoot?.textContent).not.toContain("not read yet");
		await press(el, FILTER_TERM.types, "Person");
		expect(queriesOf(el), "opening a chip closes the one open").toEqual([`Person-${FIELD}`]);
		el.setQueries({ ...queried, Note: `${FIELD} value "b"` });
		await settle(el);
		expect(caretOf(el, "Note"), "a query that selects no record keeps its sub-searches, so a reader can change it").toBeDefined();
	});

	it("takes a group's type out of the controls when its chip is unticked, and states whose type each field of its panel is", async () => {
		const INSTRUMENTATION_ROW: TTerm = { label: "Instrumentation", iri: FILTER_TERM.groups.iri };
		const el = await mount(false, CLUSTERS_OF_THREE);
		expect(caretOf(el, "SeqPath", INSTRUMENTATION_ROW), "a hidden group's type offers none").toBeUndefined();
		chipOf(el, INSTRUMENTATION_ROW, "SeqPath").box?.click();
		await settle(el);
		await press(el, INSTRUMENTATION_ROW, "SeqPath");
		expect(queriesOf(el)).toEqual([`SeqPath-${FIELD}`]);
		expect(
			inChips(el, "[role='group']").map((g) => g.getAttribute("aria-label")),
			"the panel's fields stand in a group named by their type",
		).toEqual(["SeqPath"]);
		chipOf(el, INSTRUMENTATION_ROW, "SeqPath").box?.click();
		await settle(el);
		expect(queriesOf(el)).toEqual([]);
		expect(caretOf(el, "SeqPath", INSTRUMENTATION_ROW)).toBeUndefined();
	});

	it("names each control by its standard term, with the term's IRI as its description, and the empty option of a sub-search reads any", async () => {
		const el = await mount(false, CLUSTERS_OF_THREE);
		const root = el.shadowRoot as ShadowRoot;
		const named = (selector: string): Element =>
			root.querySelector(selector) ??
			((): never => {
				throw new Error(`the filter renders no ${selector}`);
			})();
		const chipGroup = (label: string): Element => named(`shu-chip-group[name="${label}"]`);
		// A row's name shows what the row holds on hover and focus, with a link to the term's IRI.
		const aboutOf = (label: string): string => (chipGroup(label) as Element & { description: string }).description;
		for (const term of [FILTER_TERM.types, FILTER_TERM.properties]) expect(aboutOf(term.label), term.label).toContain(term.iri);
		expect(aboutOf("Instrumentation")).toBeTruthy();
		const field = (term: TTerm): Element => named(`shu-field[label="${term.label}"]`);
		expect(field(FILTER_TERM.perTypeLimit).getAttribute("term")).toBe(FILTER_TERM.perTypeLimit.iri);
		const solo = named(`[data-concern="${SHU_CONCERNS["graph-filter-solo"]}"]`);
		expect([solo.getAttribute("aria-label"), solo.getAttribute("aria-description")]).toEqual([FILTER_TERM.showOnly.label, FILTER_TERM.showOnly.iri]);
		const quadCount = named(".quad-count");
		expect([quadCount.textContent.trim(), quadCount.getAttribute("aria-description")]).toEqual([`${QUADS.length} ${FILTER_TERM.quads.label}`, FILTER_TERM.quads.iri]);
		await press(el, FILTER_TERM.types, "Email");
		const [subSearch] = inChips(el, `[data-concern="${SHU_CONCERNS["graph-filter-query"]}"]`);
		expect(subSearch?.shadowRoot?.querySelector("button")?.textContent.trim()).toBe(ANY);
		expect(subSearch?.closest(SHU_TAG.FIELD)?.getAttribute("label"), "the panel is headed by its type, so its control names its field alone").toBe(FIELD);
	});

	it("states on the chip how many of its panel's fields narrow its type, each field and its value as the number's description", async () => {
		const el = await mount(false, CLUSTERS_OF_THREE);
		expect(narrowedOf(el, "Email"), "no field narrows it yet").toBeUndefined();
		el.setQueries({ Email: `${FIELD} value "a"` });
		await settle(el);
		expect(narrowedOf(el, "Email")).toEqual([`${CHIP_STATES.narrowed.symbol}1`, `${FIELD} a`]);
		expect(narrowedOf(el, "Person"), "a field of another type doesn't narrow this chip").toBeUndefined();
	});
});

describe("a chip's sub-search of the records one of its edges reaches", () => {
	// The panel offers the records an edge reaches, each named by its own display label, and choosing one narrows the type to
	// that record, the same class expression a filter link states, with no case for an Action, an Agent or a lane.
	const WORKER = "did:key:zWorker";
	const COORDINATOR = "did:key:zCoordinator";
	const LANE = "later-a-plan-feature-shows-a-gantt-chart";
	const OPTIONS = {
		agent: [
			{ value: `Agent:${WORKER}`, label: "local/1" },
			{ value: `Agent:${COORDINATOR}`, label: "coordinator" },
		],
		isPartOf: [{ value: `Action:${LANE}`, label: "The plan's Gantt chart" }],
	};
	const chipBodyOf = (el: ShuGraphFilter, name: string): HTMLButtonElement | undefined =>
		Array.from(el.shadowRoot?.querySelectorAll(`${SHU_TAG.CHIP_GROUP}[name="${FILTER_TERM.types.label}"]`) ?? [])
			.flatMap((group) => Array.from(group.shadowRoot?.querySelectorAll(".chip") ?? []))
			.find((chip) => chip.querySelector("input")?.getAttribute("aria-label") === name)
			?.querySelector<HTMLButtonElement>(concernSelector({ concern: SHU_CONCERNS["chip-group-body"] })) ?? undefined;
	/** The open panel's sub-search of `field` of Action. */
	const selectOf = (el: ShuGraphFilter, field: string): ShuChoices | undefined =>
		inChips<ShuChoices>(el, `[data-concern="${SHU_CONCERNS["graph-filter-query"]}"][data-concern-key="Action-${field}"]`)[0];
	/** Draws what the last change states: the filter and each of its chip groups. */
	const drawn = async (el: ShuGraphFilter): Promise<void> => {
		await el.updateComplete;
		await Promise.all(
			Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).map((group) => (group as unknown as { updateComplete: Promise<unknown> }).updateComplete),
		);
	};
	/** Presses the checkbox of `value` in `choices`, as a reader does, and waits for the filter and its chip group to draw it. */
	async function choose(el: ShuGraphFilter, choices: ShuChoices, value: string): Promise<void> {
		Array.from(choices.shadowRoot?.querySelectorAll("input") ?? [])
			.find((box) => box.value === value)
			?.click();
		await drawn(el);
	}
	/** What the closed control of `choices` states. */
	const statedBy = (choices: ShuChoices): string | undefined => choices.shadowRoot?.querySelector("button")?.textContent.trim();

	beforeEach(() => {
		declareSpec({ types: ["Action", "Agent"], rels: { Action: { name: "name" }, Agent: { name: "name" } }, edgeRanges: { Action: { agent: ["Agent"], isPartOf: ["Action"] } } });
		pagePreferences().write(SHU_TAG.GRAPH_FILTER, MAIN_GRAPH_SCOPE, () => ({ overrides: {} }));
		setSelectValues("Action", OPTIONS);
	});
	afterEach(() => setSelectValues("Action", {}));

	/** The graph filter with the Action chip's panel open, and each query it reports to its host. */
	async function openActionPanel(): Promise<{ el: ShuGraphFilter; queries: Array<Record<string, string>> }> {
		const el = await mount(false, new Map([["Action", cluster("Action")]]));
		const queries: Array<Record<string, string>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => queries.push((e as CustomEvent<{ queries: Record<string, string> }>).detail.queries));
		chipBodyOf(el, "Action")?.click();
		await drawn(el);
		return { el, queries };
	}
	const selectNamed = (el: ShuGraphFilter, field: string): ShuChoices => {
		const select = selectOf(el, field);
		if (!select) throw new Error(`the Action chip's panel offers no sub-search of ${field}`);
		return select;
	};

	it("offers the agents its rows are assigned to by name, and narrows the type to the one a reader chooses", async () => {
		const { el, queries } = await openActionPanel();
		const agent = selectNamed(el, "agent");
		expect(
			Array.from(agent.shadowRoot?.querySelectorAll("label") ?? [], (option) => option.textContent.trim()),
			"each record is offered by its own name",
		).toEqual([ANY, "local/1", "coordinator"]);
		await choose(el, agent, `Agent:${WORKER}`);
		expect(queries.at(-1), "the type narrows to the record the edge reaches, as a filter link's query states it").toEqual({ Action: `agent value Agent:${WORKER}` });
		expect(statedBy(selectNamed(el, "agent")), "the panel still states the row the reader chose").toBe("local/1");
		await choose(el, selectNamed(el, "agent"), "");
		expect(queries.at(-1), "the empty option draws every record again").toEqual({});
	});

	it("narrows the type to one lane's rows by the edge it is part of", async () => {
		const { el, queries } = await openActionPanel();
		await choose(el, selectNamed(el, "isPartOf"), `Action:${LANE}`);
		expect(queries.at(-1)).toEqual({ Action: `isPartOf value Action:${LANE}` });
	});

	it("keeps the record a link narrowed the type to selected in the chip's panel", async () => {
		const el = await mount(false, new Map([["Action", cluster("Action")]]));
		el.setQueries({ Action: `agent value Agent:${COORDINATOR}` });
		await el.updateComplete;
		chipBodyOf(el, "Action")?.click();
		await drawn(el);
		expect(statedBy(selectNamed(el, "agent"))).toBe("coordinator");
	});
});

describe("the property chip of the predicate that states a record's type", () => {
	beforeEach(() => {
		declareSpec({ types: [] });
	});

	it("reads rdf:type with its IRI as the description, where the graph writes the predicate as a, and keeps another predicate's own name", async () => {
		const el = document.createElement(SHU_TAG.GRAPH_FILTER) as ShuGraphFilter;
		document.body.appendChild(el);
		const typed: TQuad = {
			accessLevel: Access.confidential,
			subject: "Email-1",
			predicate: INSTANCE_OF,
			object: "Email",
			objectType: CLASS_LABEL,
			namedGraph: "Email",
			timestamp: 1,
		};
		el.setSource(CLUSTERS, [...QUADS, typed], null, true);
		await el.updateComplete;
		const group = el.shadowRoot?.querySelector(`${SHU_TAG.CHIP_GROUP}[name="${FILTER_TERM.properties.label}"]`) as (HTMLElement & { updateComplete: Promise<unknown> }) | null;
		await group?.updateComplete;
		const boxes = Array.from(group?.shadowRoot?.querySelectorAll("input") ?? []);
		const named = (label: string): Element | undefined => boxes.find((box) => box.getAttribute("aria-label") === label);
		expect(named(FILTER_TERM.instanceOf.label)?.getAttribute("aria-description")).toBe(FILTER_TERM.instanceOf.iri);
		expect(FILTER_TERM.instanceOf.label).toBe("rdf:type");
		expect(named(INSTANCE_OF), "no chip is named a").toBeUndefined();
		expect(named("inReplyTo"), "another predicate keeps its name").toBeDefined();
	});
});

describe("a type chip's count", () => {
	beforeEach(() => {
		// The filter draws after the page reads actuality's steps.
		declareSpec({ types: [] });
	});

	it("states a count that stopped at its ceiling as a floor", async () => {
		const saturated: TCluster = { ...cluster("Email"), totalCount: COUNT_CEILING, sampledCount: 2, omittedCount: COUNT_CEILING - 2, saturated: true };
		const el = await mount(false, new Map([["Email", saturated]]));
		const group = Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.CHIP_GROUP) ?? []).find((g) => g.getAttribute("name") === FILTER_TERM.types.label);
		const count = group?.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["chip-group-count"] }))?.textContent;
		expect(count, "the graph draws the 2 sampled of a total that stopped at its ceiling").toBe(`2/${statedTotal({ total: COUNT_CEILING, saturated: true })}`);
	});
});

describe("the records per class control's offered values", () => {
	beforeEach(() => pagePreferences().forget(SHU_TAG.GRAPH_FILTER, MAIN_GRAPH_SCOPE));

	// A class of 31 records needs a setting of 31 to draw whole, so the control offers each class's own count among its round numbers.
	it("offers a class's exact count, states the limit it stands at, and reports the one a reader chooses", async () => {
		const el = await mount(false, new Map([["Email", { ...cluster("Email"), totalCount: 31_000 }]]));
		const limit = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-limit"])) as HTMLInputElement;
		expect(limit.getAttribute("aria-valuetext"), "the default").toBe(String(DEFAULT_PER_TYPE_LIMIT));
		limit.value = limit.max;
		limit.dispatchEvent(new Event("change"));
		expect(el.report.perTypeLimit, "the end of the control draws the whole class").toBe(31_000);
	});
	it("raises the limit to one the control offers, and no further than the largest class", async () => {
		const el = await mount(false, new Map([["Email", { ...cluster("Email"), totalCount: 230 }]]));
		el.raiseLimit();
		expect(el.report.perTypeLimit).toBe(200);
		await el.updateComplete;
		el.raiseLimit();
		expect(el.report.perTypeLimit).toBe(230);
	});
});
