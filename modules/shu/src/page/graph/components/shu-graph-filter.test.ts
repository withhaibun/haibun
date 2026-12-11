// @vitest-environment jsdom
// The filter's two host modes: the main graph's legend: its groups of chips (types, properties) plus the instance-data
// controls: and a schema-scoped host (data-schema-only, the class browser) carrying only the Class + Property chips
// with an independent persistence scope. Chips are rendered by <shu-chip-group>, so a chip is one shadow deeper.
import { CLASS_LABEL, PROPERTY_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { describe, it, expect, beforeEach } from "vitest";
import "./shu-graph-filter.js";
import type { ShuGraphFilter } from "./shu-graph-filter.js";
import { MAIN_GRAPH_SCOPE, persistingUnder, provideGraphScope } from "../controllers/graph-scope.js";
import { pagePreferences } from "../../browser/root.js";
import { declareSpec } from "../../../test/catalog-fixture.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import "./shu-chip-group.js";
import { COUNT_CEILING, statedTotal } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const cluster = (type: string): TCluster => ({ type, totalCount: 2, sampledCount: 2, omittedCount: 0, sampledSubjects: [`${type}-1`, `${type}-2`], displayLabels: {} });

const CLUSTERS = new Map<string, TCluster>([
	["Email", cluster("Email")],
	[CLASS_LABEL, cluster(CLASS_LABEL)],
	[PROPERTY_LABEL, cluster(PROPERTY_LABEL)],
]);

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

/** One typed reference (objectType present) is one edge, so the properties group offers `inReplyTo`. */
const QUADS: TQuad[] = [
	{ accessLevel: Access.private, subject: "Email-2", predicate: "inReplyTo", object: "Email-1", objectType: "Email", namedGraph: "Email", timestamp: 1 },
	{ accessLevel: Access.private, subject: "Email-2", predicate: "references", object: "Email-1", objectType: "Email", namedGraph: "Email", timestamp: 1 },
];

/** The chips the filter shows, across its groups: the chips render inside <shu-chip-group>'s own shadow root. */
function chipLabels(el: ShuGraphFilter, group?: string): HTMLLabelElement[] {
	const groups = Array.from(el.shadowRoot?.querySelectorAll("shu-chip-group") ?? []).filter((g) => group === undefined || g.getAttribute("name") === group);
	return groups.flatMap((g) => Array.from(g.shadowRoot?.querySelectorAll<HTMLLabelElement>("label.chip") ?? []));
}
/** The name of each chip's box, by which a reader finds the chip. */
const chipsOf = (el: ShuGraphFilter, group?: string): string[] => chipLabels(el, group).map((chip) => chip.querySelector("input")?.getAttribute("aria-label") ?? "");

async function mount(schemaOnly: boolean, clusters: Map<string, TCluster> = CLUSTERS, subject: string | null = null): Promise<ShuGraphFilter> {
	const el = document.createElement("shu-graph-filter") as ShuGraphFilter;
	if (schemaOnly) {
		el.setAttribute("data-schema-only", "");
		el.dataset.persistScope = "class-browser";
	}
	el.setAttribute("show-controls", "");
	document.body.appendChild(el);
	el.setSource(clusters, QUADS, null, subject);
	await flush();
	return el;
}

describe("shu-graph-filter host modes", () => {
	beforeEach(() => {
		// The filter draws after the page reads actuality's steps.
		declareSpec({ types: [] });
		document.body.innerHTML = "";
	});

	it("the legend groups the data types apart from the properties, with the instance-data controls", async () => {
		const el = await mount(false);
		expect(chipsOf(el, "types")).toContain("Email");
		// The schema terms are not type chips: they reveal through the one classes & predicates toggle.
		expect(chipsOf(el, "types")).not.toContain(CLASS_LABEL);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-schema"]))).not.toBeNull();
		// A property chip stands for the edges of one predicate: the typed references in the data.
		expect(chipsOf(el, "properties")).toEqual(["inReplyTo", "references"]);
		const email = chipLabels(el, "types").find((chip) => chip.querySelector("input")?.getAttribute("aria-label") === "Email");
		expect(email?.textContent?.replace(/\s+/g, " ").trim(), "a chip shows its count beside the name its box is named by").toBe("Email (2)");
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
			const group = Array.from(el.shadowRoot?.querySelectorAll("shu-chip-group") ?? []).find((g) => g.getAttribute("name") === "types");
			const chip = Array.from(group?.shadowRoot?.querySelectorAll("label.chip") ?? []).find((l) => (l.textContent ?? "").trim().startsWith("Email"));
			const box = chip?.querySelector("input");
			if (!box) throw new Error("the filter doesn't render an Email type chip to solo");
			return box as HTMLInputElement;
		};
		expect(emailBox().checked).toBe(true); // shown to begin with: the case that broke
		const solo = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-solo"])) as HTMLButtonElement | null;
		if (!solo) throw new Error("the filter doesn't render a solo tool to select");
		solo.click();
		await flush();
		emailBox().click(); // press the shown chip: solo it
		await flush();
		expect(emailBox().checked, "the soloed type stays shown").toBe(true);
		expect(chipsOf(el, "types")).toContain("Email");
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
		await flush();
		const group = Array.from(el.shadowRoot?.querySelectorAll("shu-chip-group") ?? []).find((g) => g.getAttribute("name") === "properties");
		const chip = Array.from(group?.shadowRoot?.querySelectorAll("label.chip") ?? []).find((l) => (l.textContent ?? "").trim().startsWith("inReplyTo"));
		const box = chip?.querySelector("input") as HTMLInputElement | undefined;
		if (!box) throw new Error("the filter doesn't render an inReplyTo property chip to solo");
		box.click();
		await flush();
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
		const plain = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_FILTER) as ShuGraphFilter);
		await plain.updateComplete;
		expect((plain as unknown as { persistKey: string }).persistKey).toBe(MAIN_GRAPH_SCOPE);
		expect(plain.state.perTypeLimit, "the main graph's store holds its own").not.toBe(7);
	});
});

describe("the queries that narrow each type's sample", () => {
	beforeEach(() => {
		declareSpec({ types: [] });
		document.body.innerHTML = "";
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
		document.body.innerHTML = "";
	});

	it("shows each hidden group as one labelled chip, and its types aren't type chips", async () => {
		const el = await mount(false, GROUPED);
		expect(chipsOf(el, "groups")).toEqual(["Instrumentation", "Configuration"]);
		expect(chipsOf(el, "types").sort()).toEqual(["Email", "Person"]);
		expect(boxOf(el, "groups", "Configuration")?.checked, "a group is hidden until a reader shows it").toBe(false);
	});

	it("reports the group's types as shown when a reader ticks its chip, and as hidden when the reader unticks it", async () => {
		const el = await mount(false, GROUPED);
		const changes: Array<Record<string, boolean>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => changes.push((e as CustomEvent).detail.overrides));
		boxOf(el, "groups", "Configuration")?.click();
		await flush();
		expect(changes.at(-1)).toEqual({ Binding: true, Capability: true });
		expect(boxOf(el, "groups", "Configuration")?.checked).toBe(true);
		boxOf(el, "groups", "Configuration")?.click();
		await flush();
		expect(changes.at(-1)).toEqual({ Binding: false, Capability: false });
	});

	it("shows the types of a group alone when the solo tool is pressed before the group's chip", async () => {
		const el = await mount(false, GROUPED);
		const changes: Array<Record<string, boolean>> = [];
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, (e) => changes.push((e as CustomEvent).detail.overrides));
		el.shadowRoot?.querySelector<HTMLButtonElement>("button.solo")?.click();
		await flush();
		boxOf(el, "groups", "Configuration")?.click();
		await flush();
		expect(changes.at(-1)).toMatchObject({ Email: false, Person: false, SeqPath: false, Binding: true, Capability: true });
	});

	it("scopes the type chips to the subject an index states, and shows the subject even where its group is hidden", async () => {
		const scoped = await mount(false, GROUPED, "Person");
		expect(boxOf(scoped, "types", "Person")?.checked).toBe(true);
		expect(boxOf(scoped, "types", "Email")?.checked, "a type that isn't the subject is hidden").toBe(false);
		document.body.innerHTML = "";
		const inGroup = await mount(false, GROUPED, "SeqPath");
		expect(boxOf(inGroup, "groups", "Instrumentation")?.checked, "the group of the subject shows").toBe(true);
	});
});

describe("a type chip's count", () => {
	beforeEach(() => {
		// The filter draws after the page reads actuality's steps.
		declareSpec({ types: [] });
		document.body.innerHTML = "";
	});

	it("states a count that stopped at its ceiling as a floor", async () => {
		const saturated: TCluster = { ...cluster("Email"), totalCount: COUNT_CEILING, sampledCount: 2, omittedCount: COUNT_CEILING - 2, saturated: true };
		const el = await mount(false, new Map([["Email", saturated]]));
		const group = Array.from(el.shadowRoot?.querySelectorAll("shu-chip-group") ?? []).find((g) => g.getAttribute("name") === "types");
		const count = group?.shadowRoot?.querySelector("label.chip .count")?.textContent;
		expect(count).toBe(`(${statedTotal({ total: COUNT_CEILING, saturated: true })})`);
	});

	it("offers a recency window/last-N control and dispatches graph-filter-change with recency", async () => {
		const el = await mount(false);
		let detail: { recency?: { preset: string; scope: string } } | undefined;
		el.addEventListener(SHU_EVENT.GRAPH_FILTER_CHANGE, ((e: CustomEvent) => {
			detail = e.detail;
		}) as EventListener);
		const recency = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-recency"])) as HTMLSelectElement;
		expect(recency).not.toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-recency-scope"]))).toBeNull();
		recency.value = "last:20";
		recency.dispatchEvent(new Event("change"));
		await flush();
		expect(detail?.recency).toEqual({ preset: "last:20", scope: "both" });
		const scope = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["graph-filter-recency-scope"])) as HTMLSelectElement;
		expect(scope).not.toBeNull();
		scope.value = "reads";
		scope.dispatchEvent(new Event("change"));
		await flush();
		expect(detail?.recency).toEqual({ preset: "last:20", scope: "reads" });
	});
});
