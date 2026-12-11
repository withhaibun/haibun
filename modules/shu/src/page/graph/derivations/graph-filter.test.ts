import { beforeEach, describe, expect, it } from "vitest";
import { declareCatalog } from "../../../test/catalog-fixture.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { seqPathDomainDefinition } from "@haibun/core/lib/seq-path.js";
import { factDomainDefinition } from "@haibun/core/lib/records/domains/facts.js";
import { NOTE_LABEL, PRINCIPAL_LABEL, SPECIFIC_RESOURCE_LABEL, TEXT_QUOTE_SELECTOR_LABEL, noteDomainDefinition, Access } from "@haibun/core/lib/domains/resources.js";
import { principalDomainDefinition, bodyDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition } from "@haibun/core/lib/domains/resource-domains.js";
import {
	projectFilterClusters,
	effectiveHiddenTypes,
	groupChips,
	parseRecencyPreset,
	filterQuadsByAccess,
	accessKeysOf,
	subjectScopedOverrides,
	typesOfGroups,
	offeredTypes,
} from "./graph-filter.js";
import { getTitledBy, instrumentationTypes } from "../../controllers/catalog-controller.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

function quad(namedGraph: string, subject: string, timestamp = 1): TQuad {
	return { accessLevel: Access.private, namedGraph, subject, predicate: "p", object: "o", timestamp };
}

function cluster(type: string, totalCount: number, sampledCount = totalCount, omittedCount = 0): TCluster {
	return { type, totalCount, sampledCount, omittedCount, sampledSubjects: [], displayLabels: {} };
}

describe("projectFilterClusters", () => {
	it("returns the snapshot clusters unchanged when a time cursor isn't active", () => {
		const result = projectFilterClusters({
			knownClusters: new Map([
				["Kihan", cluster("Kihan", 7, 5, 2)],
				["SeqPath", cluster("SeqPath", 22)],
			]),
			allQuads: [quad("Kihan", "a"), quad("SeqPath", "0.1")],
			visibleQuads: [],
			timeCursor: null,
		});
		expect(result.map((c) => c.type).sort()).toEqual(["Kihan", "SeqPath"]);
		const kihan = result.find((c) => c.type === "Kihan");
		expect(kihan?.totalCount).toBe(7);
		expect(kihan?.sampledCount).toBe(5);
		expect(kihan?.omittedCount).toBe(2);
	});

	it("synthesises zero-count clusters for namedGraphs that appear only in live quads", () => {
		const result = projectFilterClusters({
			knownClusters: new Map([["Kihan", cluster("Kihan", 1)]]),
			allQuads: [quad("Kihan", "a"), quad("Person", "x")],
			visibleQuads: [],
			timeCursor: null,
		});
		const person = result.find((c) => c.type === "Person");
		expect(person).toBeDefined();
		expect(person?.totalCount).toBe(0);
	});

	it("derives counts from visibleQuads when a time cursor is active", () => {
		const result = projectFilterClusters({
			knownClusters: new Map([["Kihan", cluster("Kihan", 7)]]),
			allQuads: [quad("Kihan", "a"), quad("Kihan", "b"), quad("Kihan", "c")],
			visibleQuads: [quad("Kihan", "a"), quad("Kihan", "b")],
			timeCursor: 100,
		});
		expect(result).toHaveLength(1);
		expect(itemAt(result, 0).type).toBe("Kihan");
		expect(itemAt(result, 0).totalCount).toBe(2);
		expect(itemAt(result, 0).sampledCount).toBe(2);
		expect(itemAt(result, 0).omittedCount).toBe(0);
	});

	it("drops types that don't have a visible subject at the cursor", () => {
		const result = projectFilterClusters({
			knownClusters: new Map([
				["Kihan", cluster("Kihan", 7)],
				["Person", cluster("Person", 3)],
			]),
			allQuads: [quad("Kihan", "a"), quad("Person", "x")],
			visibleQuads: [quad("Kihan", "a")],
			timeCursor: 100,
		});
		expect(result.map((c) => c.type)).toEqual(["Kihan"]);
	});

	it("counts unique subjects, not quad rows", () => {
		const result = projectFilterClusters({ knownClusters: new Map(), allQuads: [], visibleQuads: [quad("Kihan", "a"), quad("Kihan", "a"), quad("Kihan", "b")], timeCursor: 100 });
		expect(itemAt(result, 0).totalCount).toBe(2);
	});

	it("passes schema chip counts through unchanged, getClusteredQuads serves the schema already pruned to the terms the data uses (pruneOntologyToUse), so the counts arrive correct", () => {
		const result = projectFilterClusters({
			knownClusters: new Map([
				["Class", cluster("Class", 2)],
				["Property", cluster("Property", 1)],
			]),
			allQuads: [{ accessLevel: Access.private, namedGraph: "Email", subject: "e1", predicate: "name", object: "v", timestamp: 1 }],
			visibleQuads: [],
			timeCursor: null,
		});
		expect(result.find((c) => c.type === "Class")?.totalCount).toBe(2);
		expect(result.find((c) => c.type === "Property")?.totalCount).toBe(1);
	});
});

describe("the hidden groups and the subject a graph is scoped to", () => {
	const groups = [
		{ group: "instrumentation", label: "Instrumentation", types: ["SeqPath"] },
		{ group: "configuration", label: "Configuration", types: ["Binding", "Capability"] },
	] as const;

	it("hides the types of every group by default, and shows another type", () => {
		const hidden = effectiveHiddenTypes(["Action", "Binding", "SeqPath"], {}, typesOfGroups(groups));
		expect(hidden.sort()).toEqual(["Binding", "SeqPath"]);
	});

	it("scopes a graph to its subject: the subject shows, every other type hides, and a reader's choice outranks the scope", () => {
		const types = ["Action", "Person", "Binding"];
		expect(subjectScopedOverrides(types, "Action", {})).toEqual({ Action: true, Person: false, Binding: false });
		expect(subjectScopedOverrides(types, "Action", { Person: true })).toEqual({ Action: true, Person: true, Binding: false });
		expect(subjectScopedOverrides(types, null, { Person: false })).toEqual({ Person: false });
	});

	it("shows the group of a subject that is itself in a hidden group", () => {
		const types = ["SeqPath", "Action"];
		expect(effectiveHiddenTypes(types, subjectScopedOverrides(types, "SeqPath", {}), typesOfGroups(groups))).toEqual(["Action"]);
	});

	it("offers a chip for each group the graph reads a type of, shown where none of those types is hidden", () => {
		const read = new Set(["Binding", "Action"]);
		expect(groupChips(groups, read, new Set(["Binding"]))).toEqual([{ group: "configuration", label: "Configuration", types: ["Binding"], shown: false }]);
		expect(groupChips(groups, read, new Set())).toEqual([{ group: "configuration", label: "Configuration", types: ["Binding"], shown: true }]);
	});
});

describe("offeredTypes: the types the filter offers, which its chips, group chips, sub-searches and drawn counts read", () => {
	const groups = [{ group: "instrumentation", label: "Instrumentation", types: ["SeqPath"] }] as const;
	const clusters = [cluster("Action", 3), cluster("Email", 2), cluster("Note", 4, 0, 4), cluster("SeqPath", 5), cluster("Class", 2)];
	const none = new Set<string>();

	it("offers a type chip for each data type outside the groups, a chip for each group read, and the sub-searches of the data types drawn", () => {
		const offered = offeredTypes(clusters, {}, groups, none);
		expect(offered.chips.map((c) => c.type)).toEqual(["Action", "Email", "Note"]);
		expect(offered.groups.map((g) => [g.group, g.types, g.shown])).toEqual([["instrumentation", ["SeqPath"], false]]);
		expect(offered.drawn, "Note holds no drawn record, SeqPath is in a hidden group and Class is schema").toEqual(["Action", "Email"]);
	});

	it("offers the sub-searches of a type drawn once its group shows, and of none of the group's types once a reader hides the group", () => {
		expect(offeredTypes(clusters, { SeqPath: true }, groups, none).drawn).toEqual(["Action", "Email", "SeqPath"]);
		expect(offeredTypes(clusters, { SeqPath: true, Email: false }, groups, none).drawn).toEqual(["Action", "SeqPath"]);
		expect(offeredTypes(clusters, { SeqPath: false }, groups, none).drawn).toEqual(["Action", "Email"]);
	});

	it("keeps a type a query narrows to no record, so a reader can change the query, and offers none for a type no cluster reads", () => {
		expect(offeredTypes(clusters, {}, groups, new Set(["Note", "Absent"])).drawn).toEqual(["Action", "Email", "Note"]);
	});
});

describe("effectiveHiddenTypes (instrumentation default + user overrides)", () => {
	const types = ["Person", "SeqPath", "facts"];
	// SeqPath and the facts each declare instrumentation in the topology, which the page reads from the catalog.
	beforeEach(() => declareCatalog(buildConcernCatalog(mapDefinitionsToDomains([seqPathDomainDefinition, factDomainDefinition], resolveOrigin), [])));

	it("hides instrumentation by default without user overrides, and the default is not a stored choice", () => {
		expect(effectiveHiddenTypes(types, {}, instrumentationTypes()).sort()).toEqual(["SeqPath", "facts"]);
	});

	it("an explicit show override reveals a default-hidden instrumentation type", () => {
		expect(effectiveHiddenTypes(types, { SeqPath: true }, instrumentationTypes())).toEqual(["facts"]);
	});

	it("an explicit hide override hides a default-visible domain type", () => {
		expect(effectiveHiddenTypes(types, { Person: false }, instrumentationTypes()).sort()).toEqual(["Person", "SeqPath", "facts"]);
	});

	it("treats a non-instrumentation (domain) type as visible", () => {
		expect(effectiveHiddenTypes(["Person"], {}, instrumentationTypes())).toEqual([]);
	});

	it("shows a type the catalog doesn't declare instrumentation, whatever its name", () => {
		declareCatalog(buildConcernCatalog(mapDefinitionsToDomains([], resolveOrigin), []));
		expect(effectiveHiddenTypes(["SeqPath"], {}, instrumentationTypes()), "the declaration hides a type, not a list of names").toEqual([]);
	});

	it("honours an explicit hide of a type not yet present in the set", () => {
		expect(effectiveHiddenTypes(["Person"], { Email: false }, instrumentationTypes())).toEqual(["Email"]);
	});
});

describe("declared labeling property (topology.displayLabel) reaches the browser", () => {
	const concerns = buildConcernCatalog(
		mapDefinitionsToDomains(
			[noteDomainDefinition, principalDomainDefinition, bodyDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition],
			resolveOrigin,
		),
		[],
	);
	const types = [NOTE_LABEL, PRINCIPAL_LABEL, SPECIFIC_RESOURCE_LABEL, TEXT_QUOTE_SELECTOR_LABEL];

	beforeEach(() => declareCatalog(concerns));

	it("serves each type's labeling property: the one it declares, else the property it declares as its name", () => {
		expect(getTitledBy(TEXT_QUOTE_SELECTOR_LABEL)).toEqual({ key: "exact", through: false });
		expect(getTitledBy(SPECIFIC_RESOURCE_LABEL)).toEqual({ key: "hasSelector", through: true });
		expect(getTitledBy(NOTE_LABEL), "a Note, by its name (as:name)").toEqual({ key: "name", through: false });
		expect(getTitledBy(PRINCIPAL_LABEL), "a Principal, by its name (as:name)").toEqual({ key: "name", through: false });
	});

	it("doesn't hide a domain type for being hard to title: a declared type draws like any other", () => {
		expect(effectiveHiddenTypes(types, {}, instrumentationTypes())).toEqual([]);
	});
});

describe("recency preset and access-key filtering", () => {
	it("parses all, window, and last-N presets", () => {
		expect(parseRecencyPreset("all", 1_000_000)).toBeNull();
		expect(parseRecencyPreset("window:300000", 1_000_000)).toEqual({ limit: 1000, since: 700_000 });
		expect(parseRecencyPreset("last:20", 1_000_000)).toEqual({ limit: 20 });
	});

	it("filters quads by active access keys and derives counts when recency is active", () => {
		const keys = accessKeysOf([{ kind: "write", label: "Kihan", id: "a", accessLevel: "private", at: 100 }]);
		const all = [quad("Kihan", "a"), quad("Kihan", "b"), quad("Person", "x")];
		const visible = filterQuadsByAccess(all, keys);
		expect(visible.map((q) => q.subject)).toEqual(["a"]);
		const clusters = projectFilterClusters({
			knownClusters: new Map([
				["Kihan", cluster("Kihan", 7)],
				["Person", cluster("Person", 3)],
			]),
			allQuads: all,
			visibleQuads: visible,
			timeCursor: null,
			recencyActive: true,
		});
		expect(clusters.map((c) => ({ type: c.type, totalCount: c.totalCount }))).toEqual([{ type: "Kihan", totalCount: 1 }]);
	});
});
