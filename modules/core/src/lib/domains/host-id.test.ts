import { describe, it, expect } from "vitest";
import {
	allocateCallPath,
	allocateSyntheticSeqPath,
	resolveHostId,
	syntheticSeqPath,
	HAIBUN_HOST_ID_ENV,
	DEFAULT_HOST_ID,
	SYNTHETIC_FEATURE_NUM,
	activeSitePrincipal,
	adoptSitePrincipal,
	assignedSiteNumber,
	assignedSitePrincipal,
	hasDefaultSitePrincipal,
	heldPrincipalIssue,
	namedSiteIssue,
	unassignedPrincipalIssue,
	HAIBUN_SITE_KEY_ENV,
} from "./host-id.js";
import { refusalError } from "../transport/domains/rpc-wire.js";
import { fieldRefusal } from "./refusal-terms.js";

describe("resolveHostId", () => {
	it("returns default when env var is absent", () => {
		expect(resolveHostId({})).toBe(DEFAULT_HOST_ID);
	});

	it("returns default when env var is empty string", () => {
		expect(resolveHostId({ [HAIBUN_HOST_ID_ENV]: "" })).toBe(DEFAULT_HOST_ID);
	});

	it("parses positive integers", () => {
		expect(resolveHostId({ [HAIBUN_HOST_ID_ENV]: "1" })).toBe(1);
		expect(resolveHostId({ [HAIBUN_HOST_ID_ENV]: "42" })).toBe(42);
	});

	it("accepts 0 explicitly", () => {
		expect(resolveHostId({ [HAIBUN_HOST_ID_ENV]: "0" })).toBe(0);
	});

	it("throws on negative values", () => {
		expect(() => resolveHostId({ [HAIBUN_HOST_ID_ENV]: "-1" })).toThrow();
	});

	it("throws on non-integer values", () => {
		expect(() => resolveHostId({ [HAIBUN_HOST_ID_ENV]: "1.5" })).toThrow();
		expect(() => resolveHostId({ [HAIBUN_HOST_ID_ENV]: "abc" })).toThrow();
	});
});

describe("allocateCallPath", () => {
	it("places a call under the step it acts under, or at a synthetic path, and never allocates a path twice", () => {
		const world = { tag: { hostId: 3 }, runtime: {} };
		const PLACE = [3, -1, 9];
		const paths = [allocateCallPath(world, PLACE), allocateSyntheticSeqPath(world), allocateCallPath(world, PLACE), allocateCallPath(world, undefined)];
		expect(paths).toEqual([
			[...PLACE, 1],
			[3, SYNTHETIC_FEATURE_NUM, 2],
			[...PLACE, 3],
			[3, SYNTHETIC_FEATURE_NUM, 4],
		]);
	});
});

describe("syntheticSeqPath", () => {
	it("produces a 3-segment path with SYNTHETIC_FEATURE_NUM in the middle", () => {
		const p = syntheticSeqPath(0, 7);
		expect(p).toEqual([0, SYNTHETIC_FEATURE_NUM, 7]);
	});

	it("preserves hostId in the root slot", () => {
		expect(syntheticSeqPath(42, 1)).toEqual([42, SYNTHETIC_FEATURE_NUM, 1]);
	});

	it("distinguishable from any valid feature seqPath (featureNum >= 1)", () => {
		// Feature seqPaths are [hostId, featureNum >= 1, scenarioNum >= 0, ...].
		// Synthetic's featureNum is -1 (SYNTHETIC_FEATURE_NUM), so they can never collide.
		const synthetic = syntheticSeqPath(0, 1);
		expect(synthetic[1]).toBeLessThan(1);
	});

	it("two hosts with different hostId produce distinct synthetics for same adHocSeq", () => {
		expect(syntheticSeqPath(0, 5)).not.toEqual(syntheticSeqPath(1, 5));
	});
});

describe("activeSitePrincipal / adoptSitePrincipal", () => {
	const worldWith = (): { runtime: { keys: Record<string, unknown> } } => ({ runtime: { keys: {} } });

	it("defaults to the env-resolved site principal (did:site:<hostId>, 0 to itself)", () => {
		const world = worldWith();
		expect(activeSitePrincipal(world, {})).toBe("did:site:0");
		expect(hasDefaultSitePrincipal(world, {})).toBe(true);
	});

	it("an operator-set HAIBUN_SITE_KEY is never the default", () => {
		const world = worldWith();
		expect(activeSitePrincipal(world, { [HAIBUN_SITE_KEY_ENV]: "remote" })).toBe("did:site:remote");
		expect(hasDefaultSitePrincipal(world, { [HAIBUN_SITE_KEY_ENV]: "remote" })).toBe(false);
	});

	it("an adopted principal (peer-assigned at federation) overrides the default for actuality", () => {
		const world = worldWith();
		adoptSitePrincipal(world, "did:site:0.1", false, {});
		expect(activeSitePrincipal(world, {})).toBe("did:site:0.1");
		expect(hasDefaultSitePrincipal(world, {})).toBe(false);
	});

	const refusedAs = (issue: string) => refusalError(fieldRefusal(HAIBUN_SITE_KEY_ENV, issue));

	it.each([
		"main.1",
		"did:web:victim.example",
		"did:key:z6MkVictim",
		"did:site:main.1",
		"did:site:0",
		"did:site:0.",
		"did:site:0.0",
		"did:site:0.01",
		"did:site:0.1.1",
		"did:site:0.1e3",
		"did:site:0.-1",
		"did:site:0:1",
	])("adopts only a name that a site carrying its default principal assigns, and not %s", (stated) => {
		const world = worldWith();
		expect(() => adoptSitePrincipal(world, stated, false, {})).toThrow(refusedAs(unassignedPrincipalIssue(stated, "did:site:0")));
		expect(activeSitePrincipal(world, {})).toBe("did:site:0");
	});

	it("takes no name where its operator named it, or a peer did", () => {
		const env = { [HAIBUN_SITE_KEY_ENV]: "remote" };
		expect(() => adoptSitePrincipal(worldWith(), "did:site:remote.1", false, env)).toThrow(refusedAs(namedSiteIssue("did:site:remote")));
		const named = worldWith();
		adoptSitePrincipal(named, "did:site:0.1", false, {});
		expect(() => adoptSitePrincipal(named, "did:site:0.1.1", false, {})).toThrow(refusedAs(namedSiteIssue("did:site:0.1")));
	});

	it("adopts no name that its store holds a Principal of", () => {
		const world = worldWith();
		expect(() => adoptSitePrincipal(world, "did:site:0.1", true, {})).toThrow(refusedAs(heldPrincipalIssue("did:site:0.1")));
		expect(activeSitePrincipal(world, {})).toBe("did:site:0");
	});

	it.each([
		["did:site:0", "did:site:0.2"],
		["did:site:0.1", "did:site:0.1.2"],
		["did:web:host.example", "did:site:web.host.example.2"],
	])("the site %s assigns %s, whose number it reads back", (assigner, assigned) => {
		expect(assignedSitePrincipal(assigner, 2)).toBe(assigned);
		expect(assignedSiteNumber(assigner, assigned)).toBe(2);
	});
});
