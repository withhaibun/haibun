/**
 * The whole feature of a suite's runs through the reasoner: which concerns and records connect the features whose traces a store holds, the path a review of them follows, and the concerns that no
 * feature writes, each as the caller that reads the traces may read them.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { aStepRecord } from "@haibun/core/lib/test/actuality-records.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { seqPathDomainDefinition } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { OUTSIDE_STORE, STORE_WIDE, type TEndedTrace } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { TRACE_RECORD_DOMAINS } from "@haibun/core/lib/actuality/domains/trace-records.js";
import { traceNodes, tracedFields } from "@haibun/core/lib/actuality/derivations/trace-records.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { runEngineCopy } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { LINT_FINDING } from "@haibun/core/lib/domains/goal-resolution.js";
import { EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { Access, LinkRelations, PersistedVertexSchema, type AccessLevel, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { featureCriterion } from "@haibun/core/lib/records/derivations/suite-traces.js";
import type { TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import type { QuadStore } from "@haibun/core/lib/steps/pipelines/quad-store.js";
import { reasoner } from "../root.js";
import { WholeFeatureReads, type TWholeFeatureRead } from "./whole-feature.js";

const [ORDER, PARCEL, RETURN] = ["Order", "Parcel", "Return"];
const concern = (persistedAs: string) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: PersistedVertexSchema.extend({ id: z.string() }),
		description: `A ${persistedAs.toLowerCase()} of a shop.`,
		topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: [Access.confidential, Access.unrestricted], properties: { id: LinkRelations.IDENTIFIER.rel } },
	});
const DEFINITIONS = [concern(ORDER), concern(PARCEL), concern(RETURN), seqPathDomainDefinition, ...TRACE_RECORD_DOMAINS];
const DOMAINS = mapDefinitionsToDomains(DEFINITIONS, resolveOrigin);
const AT = Date.parse("2026-12-06T00:00:00.000Z");
const [SHOP, POST] = ["shop/config.json", "post/config.json"];

/** What a feature of the suite read and wrote: the types, and each key of a store that hands its records on. */
type TReached = Partial<Pick<TEndedTrace, "used" | "generated" | "types">>;
const wrote = (type: string, id: string): TReached => ({
	generated: { [`${type}:${id}`]: "content", [type]: "content", [STORE_WIDE]: "content" },
	types: { used: [], generated: [type] },
});
const readOf = (type: string, id: string, writer?: string): TReached => ({
	used: Object.fromEntries([type, `${type}:${id}`].map((key) => [key, writer === undefined ? {} : { [writer]: "content" }])),
	types: { used: [type], generated: [] },
});

/** A store that holds the record of each run stated, and the features of the suite as its assertions state them. */
class Suite {
	readonly store: QuadStore = storeOfDomains(DEFINITIONS, OPEN_TEST_LEVELS);
	readonly features: TSuiteFeature[] = [];
	#runs = 0;

	/** Adds a run of the feature at `path` of `config`, which `reached` what it states, or states no trace where that is undefined, and whose records are at `level`. */
	async ran(config: string, path: string, reached: TReached | undefined, level: AccessLevel = Access.unrestricted): Promise<string> {
		const [at, id] = [AT + this.#runs, `${AT + this.#runs}-1.1`];
		this.#runs += 1;
		const trace = reached === undefined ? undefined : { sources: {}, used: { [OUTSIDE_STORE]: {} }, generated: {}, types: { used: [], generated: [] }, ...reached };
		const stated = { path, actualityLevel: EVENT_TYPE.feature, accessLevel: level, ...tracedFields(path, trace, undefined) };
		await runEngineCopy(async () => {
			await this.store.create(aStepRecord(id, at, stated));
			for (const node of trace === undefined ? [] : traceNodes({ id, path }, trace, level, new Date(at).toISOString())) await this.store.create(node);
		});
		const feature = { config, path, name: path };
		this.features.push({ ...feature, outcome: EARL_OUTCOME.passed, at: new Date(at).toISOString(), generatedBy: id, cause: null });
		return featureCriterion(feature);
	}

	hold = (type: string, id: string, accessLevel: AccessLevel): Promise<unknown> => runEngineCopy(() => this.store.create({ "@type": type, id, accessLevel }));

	/** Reads the whole feature as a caller that reads `level`, of the features whose assertions it reads. */
	read = (level: Visibility = Access.confidential, features: readonly TSuiteFeature[] = this.features): Promise<TWholeFeatureRead> =>
		runInCall(readerAt(level), async () => {
			const read = await new WholeFeatureReads(reasoner(), { store: this.store }, DOMAINS).of(features);
			if ("refused" in read) throw new Error(JSON.stringify(read.refused));
			return read;
		});
}
const untestedOf = ({ findings }: TWholeFeatureRead): string[] => findings.flatMap((finding) => (finding.kind === LINT_FINDING.UNTESTED_CONCERN ? [finding.domain] : [])).sort();

describe("the whole feature", () => {
	it("connects a feature that wrote a concern's records to each other feature that read them, in stores that open empty too", async () => {
		const suite = new Suite();
		const orders = await suite.ran(SHOP, "/features/orders", { types: { used: [ORDER], generated: [ORDER] } });
		const parcels = await suite.ran(POST, "/features/parcels", { types: { used: [ORDER], generated: [PARCEL] } });
		const { whole } = await suite.read();
		expect(whole.reaches).toHaveLength(3);
		expect(whole.reaches, "a feature that wrote and read a concern wrote it").toEqual(
			expect.arrayContaining([
				{ criterion: orders, did: "generated", of: { concern: "order" } },
				{ criterion: parcels, did: "used", of: { concern: "order" } },
				{ criterion: parcels, did: "generated", of: { concern: "parcel" } },
			]),
		);
	});

	it("connects the features that share a record by the record, where its reader reads it", async () => {
		const suite = new Suite();
		await suite.hold(ORDER, "o1", Access.unrestricted);
		await suite.hold(ORDER, "o2", Access.confidential);
		await suite.ran(SHOP, "/features/orders", { generated: { "Order:o1": "content", "Order:o2": "content" }, types: { used: [], generated: [ORDER] } });
		await suite.ran(SHOP, "/features/ships", { used: { "Order:o1": {}, "Order:o2": {} }, types: { used: [ORDER], generated: [] } });
		const recordsFor = async (level: Visibility) => {
			const { whole } = await suite.read(level);
			return [...new Set(whole.reaches.flatMap(({ of }) => ("record" in of ? [of.record.id] : [])))].sort();
		};
		expect(await recordsFor(Access.confidential)).toEqual(["o1", "o2"]);
		expect(await recordsFor(Access.unrestricted), "a record that the reader doesn't read isn't named").toEqual(["o1"]);
	});

	it("finds each concern that no feature wrote, one that a feature read included, and none that the actuality's own records are of", async () => {
		const suite = new Suite();
		await suite.ran(SHOP, "/features/orders", { types: { used: [RETURN], generated: [ORDER] } });
		const read = await suite.read();
		expect(untestedOf(read)).toEqual(["parcel", "return"]);
		expect(read.whole.reaches, "a read of what no feature wrote connects nothing").toHaveLength(1);
	});

	it("finds nothing untested where no feature ran with a trace, whose features the path still holds", async () => {
		const suite = new Suite();
		const criterion = await suite.ran(SHOP, "/features/orders", undefined);
		const read = await suite.read();
		expect(untestedOf(read)).toEqual([]);
		expect(read.whole.path).toEqual([{ criterion, after: [], among: [] }]);
	});

	it("leaves out what a feature wrote whose records the caller doesn't read", async () => {
		const suite = new Suite();
		await suite.ran(SHOP, "/features/orders", { types: { used: [], generated: [ORDER] } });
		await suite.ran(SHOP, "/features/secret", { types: { used: [], generated: [PARCEL] } }, Access.confidential);
		// The caller reads no assertion of the feature, so the suite it reads doesn't state the feature.
		const read = await suite.read(Access.unrestricted, suite.features.slice(0, 1));
		expect(JSON.stringify(read)).not.toContain("secret");
		expect(untestedOf(read), "for this caller no feature tests it").toEqual(["parcel", "return"]);
		const stated = await suite.read(Access.unrestricted);
		expect(stated.whole.reaches, "a trace that the caller doesn't read states nothing").toHaveLength(1);
	});

	it("is reviewed in the order the features run in: one follows each whose writes it reads, and states it", async () => {
		const suite = new Suite();
		const ships = await suite.ran(SHOP, "/features/a-ships", readOf(ORDER, "o1", "/features/b-orders"));
		const orders = await suite.ran(SHOP, "/features/b-orders", wrote(ORDER, "o1"));
		expect((await suite.read()).whole.path).toEqual([
			{ criterion: orders, after: [], among: [] },
			{ criterion: ships, after: [orders], among: [] },
		]);
	});

	it("reads the trace of a feature's last run that recorded one, where a later run left it as it was", async () => {
		const suite = new Suite();
		await suite.ran(SHOP, "/features/orders", { types: { used: [], generated: [PARCEL] } });
		await suite.ran(SHOP, "/features/orders", { types: { used: [], generated: [ORDER] } });
		await suite.ran(SHOP, "/features/orders", undefined);
		const { whole } = await suite.read();
		expect(whole.path).toHaveLength(1);
		expect(whole.reaches.map(({ of }) => of)).toEqual([{ concern: "order" }]);
	});
});
