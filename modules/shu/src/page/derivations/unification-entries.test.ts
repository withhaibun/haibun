import { describe, expect, it } from "vitest";
import { CAUSE, causeSaid as featureCauseSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { FEATURE_WAYPOINTS_LABEL } from "@haibun/core/lib/actuality/domains/feature-waypoints.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, type TEarlOutcome, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { REACHED } from "@haibun/core/lib/domains/whole-feature.js";
import { CRITERION_CLASS, LINT_FINDING, recordCriterionAddress, UnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { LACK } from "@haibun/core/lib/domains/lacks.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { individualRemedy, typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { causeSaid, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { BADGE_STATE, requirementDerivation, stepDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { PROV_USED, SCHEMA_HAS_PART, WAYPOINT_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import type { TCriteriaLinks } from "@haibun/core/lib/records/derivations/criteria.js";
import { rootInvalidation } from "@haibun/core/lib/records/derivations/dependencies.js";
import { InvalidationSchema, STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { featureTestId, type TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import { TASK_STATE, type TCriteriaVerdicts } from "@haibun/core/lib/records/domains/task-state.js";
import { UNREAD_ISSUE } from "@haibun/core/lib/steps/derivations/read-statement.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { stepNames as stepsNamed, stepsShown } from "../../test/setup.js";
import { offeredSteps, unknownGoal, type TOffered } from "../../test/unification-fixture.js";
import { criterionNodeKind, NODE_KIND } from "../domains/graph.js";
import { entryHref, nodeLinks } from "./node-links.js";
import { WHOLE_EDGE } from "./project-whole-feature.js";
import { inReadSaid } from "./task-states.js";
import { invalidationDerivation } from "./state-badge.js";
import {
	ENTRY_RELATION,
	entryAt,
	LAST_EVALUATION_HOLDS,
	NO_CAUSE_RECORDED,
	NOT_ASSERTED,
	RECORD_HELD,
	NOT_EVALUATED_YET,
	NOTHING_JUDGES,
	PROOF_HOLDS,
	edgesAmong,
	nodeAddress,
	sectionsOf,
	stepAddress,
	typeAddress,
	STALE_SAID,
	type TEntry,
	WHOLE,
	noStepReturnsSaid,
	unificationGraphOf,
} from "./unification-entries.js";
import { factSaid } from "./record-said.js";

const ACTUALITY = "1790000000000-1";
const CONFIG = "suite/tests/config.json";
const NO_RELATIONS = { tests: [], targets: [], parts: [], wholes: [] };
const typeOf = (domain: string): string => domain.replace(/-vertex$/, "");
const declaredOf = (domain: string) => ({ persistedAs: typeOf(domain) });

const readOf = (offered: Partial<TOffered>, read?: TCriteriaVerdicts, links?: TCriteriaLinks) => UnificationSchema.parse(offeredSteps(ACTUALITY, offered, read, links));
const entriesIn = (...stated: Parameters<typeof readOf>): readonly TEntry[] => unificationGraphOf(readOf(...stated), { typeOf, declaredOf, steps: [] }).entries;
const only = (...stated: Parameters<typeof readOf>): TEntry => itemAt(entriesIn(...stated), 0);
const relation = ({ relations }: TEntry, name: string) => relations.find((stated) => stated.relation === name);
const requirement = (id: string, stated: Partial<TCriteriaVerdicts["requirements"][number]> = {}): TCriteriaVerdicts["requirements"][number] => ({
	persistedAs: "Action",
	id,
	name: id,
	...NO_RELATIONS,
	verdict: VERDICT.unknown,
	stale: false,
	...stated,
});
const address = (id: string) => ({ persistedAs: "Action", id });

const waypoint = (outcome: string, stated: Partial<TOffered["waypoints"][number]> = {}): TOffered["waypoints"][number] =>
	({
		outcome,
		description: `the ${outcome}`,
		verdict: VERDICT.unknown,
		cause: "nothing states it",
		method: stepMethodName("Acts", "ensure"),
		args: { outcome },
		paramSlots: [],
		proofStatements: [`${outcome} holds`],
		wayfareStatements: [],
		source: { path: "acts.feature.ts" },
		isBackground: false,
		usedBy: ["/features/uses.feature.ts"],
		establishedBy: ["/features/establishes.feature.ts"],
		standingQuery: null,
		evaluatedBy: null,
		readRefusal: null,
		...stated,
	}) as TOffered["waypoints"][number];

const proved = (outcome: string, stated: Partial<TOffered["waypoints"][number]>): TOffered["waypoints"][number] => {
	const { cause: _, ...held } = waypoint(outcome) as TOffered["waypoints"][number] & { cause?: string };
	return { ...held, verdict: VERDICT.proved, ...stated } as TOffered["waypoints"][number];
};

const query = (id: string) => ({ persistedAs: STANDING_QUERY_LABEL, id });
const watched = (id: string, stated: Partial<TOffered["watched"][number]> = {}): TOffered["watched"][number] => ({
	standingQuery: query(id),
	name: `the ${id}`,
	statement: `variable ${id} is set`,
	evaluatedBy: null,
	verdict: null,
	cause: null,
	...stated,
});

const feature = (path: string, outcome: TEarlOutcome, stated: Partial<TSuiteFeature> = {}): TSuiteFeature => ({
	config: CONFIG,
	path,
	name: path,
	outcome,
	at: "2026-12-07T00:00:00.000Z",
	generatedBy: `${ACTUALITY}.1.1`,
	cause: null,
	...stated,
});
const suite = (...features: TSuiteFeature[]) => ({ suite: { configs: [...new Set(features.map(({ config }) => config))], features, waypoints: [] } });

describe("the entries of the unification", () => {
	it("states of a waypoint its description, its proof, the features that establish and use it, and the query that watches it", () => {
		const held = only({ waypoints: [proved("report", { standingQuery: query("report"), evaluatedBy: `${ACTUALITY}.1.2` })] });
		expect(held).toMatchObject({ section: TEST_CASE_KIND.waypoint, name: "report", state: VERDICT.proved, why: PROOF_HOLDS, derivation: stepDerivation(`${ACTUALITY}.1.2`) });
		expect(held.states).toEqual([{ text: "the report" }, { line: "report holds" }]);
		const features = (path: string) => [{ record: { persistedAs: FEATURE_WAYPOINTS_LABEL, id: path }, name: path }];
		expect(relation(held, ENTRY_RELATION.establishedBy)).toMatchObject({ term: WAYPOINT_TERMS.establishes, to: features("/features/establishes.feature.ts") });
		expect(relation(held, ENTRY_RELATION.usedBy)).toMatchObject({ term: WAYPOINT_TERMS.uses, to: features("/features/uses.feature.ts") });
		expect(relation(held, ENTRY_RELATION.watchedAs)?.to).toEqual([{ record: query("report"), name: "StandingQuery report" }]);
	});

	it("states why a waypoint isn't watched where its proof isn't a read, and not of one that takes arguments, whose cause states it", () => {
		const unread = { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNREAD_ISSUE.notRead } as const;
		expect(only({ waypoints: [waypoint("report", { readRefusal: unread })] }).states).toContainEqual({ text: `not watched: ${causeSaid(unread)}` });
		const rule = only({ waypoints: [waypoint("graph {view}", { paramSlots: ["view"], cause: "the waypoint takes view", proofStatements: [], readRefusal: unread })] });
		expect(rule).toMatchObject({ state: VERDICT.unknown, why: "the waypoint takes view", states: [{ text: "the graph {view}" }] });
	});

	it("states of a watched statement its line and the cause of its latest evaluation", () => {
		const [open, held, broken] = [
			watched("a"),
			watched("b", { verdict: VERDICT.proved, evaluatedBy: `${ACTUALITY}.1.2` }),
			watched("c", { verdict: VERDICT.refuted, cause: "c is shut", evaluatedBy: `${ACTUALITY}.1.3` }),
		];
		const entries = entriesIn({ watched: [open, held, broken] });
		expect(entries.map(({ state, why }) => [state, why])).toEqual([
			[VERDICT.unknown, NOT_EVALUATED_YET],
			[VERDICT.proved, LAST_EVALUATION_HOLDS],
			[VERDICT.refuted, "c is shut"],
		]);
		expect(entries.map(({ states }) => states)).toEqual([open, held, broken].map(({ statement }) => [{ line: statement }]));
		expect(entries.map(({ derivation }) => derivation)).toEqual([individualRemedy(query("a")), stepDerivation(`${ACTUALITY}.1.2`), stepDerivation(`${ACTUALITY}.1.3`)]);
	});

	it("lists a feature once in the group of its config, as its latest run left it and why", () => {
		const changed = { kind: CAUSE.source, of: "/b.feature", was: "1", now: "2", age: 0 } as const;
		const runs = [
			feature("/a.feature", EARL_OUTCOME.failed, { at: "2026-12-06T00:00:00.000Z" }),
			feature("/a.feature", EARL_OUTCOME.passed),
			feature("/b.feature", EARL_OUTCOME.failed, { cause: changed }),
		];
		const entries = entriesIn(suite(...runs));
		expect(entries.map(({ name, state, why, group }) => ({ name, state, why, group }))).toEqual([
			{ name: "/a.feature", state: VERDICT.proved, why: `${EARL_OUTCOME.passed}, ${NO_CAUSE_RECORDED}`, group: { key: CONFIG, name: CONFIG } },
			{ name: "/b.feature", state: VERDICT.refuted, why: `${EARL_OUTCOME.failed}, ${featureCauseSaid(changed)}`, group: { key: CONFIG, name: CONFIG } },
		]);
	});

	it("relates a feature to the file that declares it and to its config's file", () => {
		const [source, subject]: TSourceLink[] = ["a.feature", "config.json"].map((path) => ({ package: "p", path, line: 1, href: `https://example.org/${path}` }));
		const sourcePath = "suite/tests/a.feature";
		const entry = only(suite(feature("/a.feature", EARL_OUTCOME.passed, { sourcePath })), undefined, {
			target: () => undefined,
			source: (named) => (named === CONFIG ? subject : named === sourcePath ? source : undefined),
		});
		expect(relation(entry, ENTRY_RELATION.file)?.to).toEqual([{ source }]);
		expect(entry.states).toEqual([expect.objectContaining({ relation: ENTRY_RELATION.subject, to: [{ source: subject }] })]);
	});

	it("tells two entries of one name apart by what they are of, in each place that names one", () => {
		const other = "other/tests/other.json";
		const twins = [feature("/a.feature", EARL_OUTCOME.passed), feature("/a.feature", EARL_OUTCOME.passed, { config: other })];
		const tests = twins.map((twin) => ({ persistedAs: EARL_LABEL.testCase, id: featureTestId(twin) }));
		const entries = entriesIn(suite(...twins), { requirements: [requirement("hang", { tests })], tests: [] });
		const names = ["/a.feature (tests/config.json)", "/a.feature (tests/other.json)"];
		expect(new Set(entries.map(({ name }) => name)).size).toBe(entries.length);
		expect(entries.filter(({ section }) => section === TEST_CASE_KIND.feature).map(({ name }) => name)).toEqual(names);
		const judged = entries.find(({ name }) => name === "hang");
		expect(judged && relation(judged, ENTRY_RELATION.tests)?.to).toEqual(names.map((name, i) => ({ entry: recordCriterionAddress(itemAt(tests, i)), name })));
	});

	it("tells a waypoint that another run stated apart from a requirement of its name by its kind, in place of its URN", () => {
		const stated = { ...waypointTestCase("hang"), name: "hang", kind: TEST_CASE_KIND.waypoint, verdict: VERDICT.proved, stale: false };
		expect(entriesIn({}, { requirements: [requirement("a-1", { name: "hang" })], tests: [stated] }).map(({ name }) => name)).toEqual([
			"hang (a-1)",
			`hang (${TEST_CASE_KIND.waypoint})`,
		]);
	});

	it("states of a requirement what judges it, its task states and each relation, without a group where the requirements are of one type", () => {
		const plan = { persistedAs: "File", id: "docs/plan.md" };
		const source: TSourceLink = { package: "p", path: "docs/plan.md", line: 1, href: "https://example.org/docs/plan.md#L1" };
		const requirements = [
			requirement("build", { parts: [address("frame")], taskStates: [TASK_STATE.blocked] }),
			requirement("paint", { parts: [address("frame")] }),
			requirement("frame", { verdict: VERDICT.proved, targets: [plan], wholes: [address("build"), address("paint")] }),
		];
		const [build, paint, frame] = entriesIn({}, { requirements, tests: [] }, { target: ({ id }) => (id === plan.id ? source : undefined), source: () => undefined });
		if (build === undefined || paint === undefined || frame === undefined) throw new Error("the unification lists three requirements");
		expect(build.why).toContain(TASK_STATE.blocked);
		expect(build.why).toContain(`judged by 1 part: 1 ${VERDICT.proved}`);
		expect(build.derivation).toEqual(requirementDerivation(address("build")));
		expect(relation(build, ENTRY_RELATION.parts)).toMatchObject({ term: SCHEMA_HAS_PART, to: [{ entry: frame.address, name: "frame" }] });
		expect(frame.why).toBe(NOTHING_JUDGES);
		expect(frame.states).toEqual([{ relation: ENTRY_RELATION.targets, term: LinkRelations.CONFORMS_TO.uri, to: [{ record: plan, name: plan.id }, { source }] }]);
		expect(relation(frame, ENTRY_RELATION.wholes)?.to).toEqual([build, paint].map(({ address: entry, name }) => ({ entry, name })));
		expect([build.group, paint.group, frame.group]).toEqual([undefined, undefined, undefined]);
	});

	it("states beside an unknown verdict what the records the reader may read state of a requirement and of a test", () => {
		const inRead = { holds: [TASK_STATE.ready, TASK_STATE.verified] };
		const test = { persistedAs: EARL_LABEL.testCase, id: "urn:test:oven", name: "the oven heats", kind: TEST_CASE_KIND.claim, verdict: VERDICT.unknown, stale: false, inRead };
		const entries = entriesIn({}, { requirements: [requirement("hang", { inRead })], tests: [test] });
		expect(entries.map(({ why }) => why)).toEqual([`${inReadSaid(inRead)}; ${NOTHING_JUDGES}`, `${inReadSaid(inRead)}; ${NOT_ASSERTED}`]);
	});

	it("states of a requirement the cause of a waypoint that isn't proved, and stands it in the group of its type where there are several types", () => {
		const unmet = waypoint("backup", { verdict: VERDICT.refuted, cause: "the last backup is too old" });
		const test = { ...waypointTestCase("backup"), name: "backup", kind: TEST_CASE_KIND.waypoint, verdict: VERDICT.refuted, stale: false };
		const required = { ...requirement("backup", { verdict: VERDICT.refuted, tests: [waypointTestCase("backup")] }), persistedAs: "DeploymentRequirement" };
		const requirementsOf = (...requirements: TCriteriaVerdicts["requirements"]) =>
			entriesIn({ waypoints: [unmet] }, { requirements, tests: [test] }).filter(({ section }) => section === CRITERION_CLASS.requirement);
		const [alone] = requirementsOf(required);
		expect(alone?.why).toBe(`judged by 1 test: 1 ${VERDICT.refuted}; the last backup is too old`);
		expect(alone?.group).toBeUndefined();
		expect(requirementsOf(required, requirement("build")).map(({ group }) => group?.name)).toEqual(expect.arrayContaining(["DeploymentRequirement", address("build").persistedAs]));
	});

	it("opens the invalidation that flags a stale entry, else the step its latest assertion was generated by, else its record", () => {
		const invalidation = InvalidationSchema.parse(
			rootInvalidation({ label: EARL_LABEL.assertion, id: "flagged assertion" }, new Date("2026-01-01T00:00:00.000Z"), Access.unrestricted),
		);
		const test = (id: string, latest?: { generatedBy: string; invalidation: typeof invalidation | null }) => ({
			persistedAs: EARL_LABEL.testCase,
			id,
			name: id,
			kind: TEST_CASE_KIND.check,
			verdict: VERDICT.proved,
			stale: latest !== undefined && latest.invalidation !== null,
			...(latest === undefined ? {} : { latest }),
		});
		const step = `${ACTUALITY}.1.4`;
		const tests = [test("decided", { generatedBy: step, invalidation: null }), test("flagged", { generatedBy: step, invalidation }), test("open")];
		const [decided, flagged, open] = entriesIn({}, { requirements: [], tests });
		expect(decided).toMatchObject({ state: VERDICT.proved, why: `asserted by ${factSaid(step)}`, derivation: stepDerivation(step) });
		expect(flagged).toMatchObject({ state: BADGE_STATE.stale, why: `${STALE_SAID}; asserted by ${factSaid(step)}`, derivation: invalidationDerivation(invalidation) });
		expect(open).toMatchObject({ why: NOT_ASSERTED, derivation: individualRemedy({ persistedAs: EARL_LABEL.testCase, id: "open" }) });
	});

	it("states of a goal its description, the facts that prove it or what it lacks, and each plan as a path", () => {
		const goal = (stated: Partial<TOffered["goals"][number]["resolution"]>): TOffered["goals"][number] => ({
			domain: "report-vertex",
			description: "Audit report",
			resolution: { goal: "report-vertex", verdict: VERDICT.unknown, factIds: [], plans: [], ...stated },
		});
		const held = only({ goals: [goal({ verdict: VERDICT.proved, factIds: ["f-1", "f-2"] })] });
		expect(held).toMatchObject({
			address: "report-vertex",
			state: VERDICT.proved,
			why: "2 facts hold of it",
			derivation: typeCollectionRemedy("report"),
			states: [{ text: "Audit report" }],
		});
		expect(relation(held, ENTRY_RELATION.provedBy)?.to).toEqual([{ fact: "f-1" }, { fact: "f-2" }]);
		const record = { persistedAs: "report", id: "r1" };
		const ofRecord = only({ goals: [goal({ verdict: VERDICT.proved, record })] });
		expect([ofRecord.why, relation(ofRecord, ENTRY_RELATION.provedBy)?.to]).toEqual([RECORD_HELD, [{ record, name: "r1" }]]);
		const lacking = only({ goals: [goal({ unmet: "no step makes a key", unmetChain: ["report-vertex", "key-vertex"] })] });
		expect([lacking.name, lacking.why]).toEqual(["report", "no step this page may call returns key-vertex, which it needs"]);
		const grantable: NonNullable<TOffered["goals"][number]["resolution"]["lacking"]>[number] = {
			method: stepMethodName("Acts", "sign"),
			stepName: "sign",
			lacks: [{ kind: LACK.action, action: ActionSchema.parse("Acts:sign") }],
		};
		const grants = only({ goals: [goal({ unmet: "no step", unmetChain: ["report-vertex"], lacking: [grantable] })] });
		expect(grants.why, "the step that returns it, and what its access lacks").toBe("no step this page may call returns it; sign does, and needs the permission Acts:sign");
		expect(lacking.reach(nodeLinks({ goals: new Set(), typeOf, stepShownAs: () => "Step" }))).toMatchObject({ paths: [], none: noStepReturnsSaid("key-vertex") });
		expect(relation(lacking, ENTRY_RELATION.lacks)?.to).toEqual([{ type: "key", name: "key" }]);
		const steps = [{ stepperName: "Issue", stepName: "issueReport", gwta: "issue a report", produces: "report" }];
		const planned = only({ goals: [goal({ plans: [{ steps, bindings: [{ kind: "argument", domain: "issuer" }] }] })] });
		const links = nodeLinks({ goals: new Set(), typeOf, stepShownAs: () => "Step" });
		const method = stepMethodName("Issue", "issueReport");
		expect(planned.reach(links).paths).toEqual([{ start: { method }, steps: [{ method, said: { line: "issue a report" } }], bindings: [{ kind: "argument", domain: "issuer" }] }]);
	});
});

describe("the unification as one graph", () => {
	const feature = (path: string, name: string): TSuiteFeature => ({ config: CONFIG, path, name, outcome: EARL_OUTCOME.passed, at: "2026-12-06T00:00:00.000Z", cause: null });
	const [issues, reads] = [feature("/issues.feature", "issues"), feature("/reads.feature", "reads")];
	const caseOf = (one: TSuiteFeature) => ({ persistedAs: EARL_LABEL.testCase, id: featureTestId(one) });
	const criterionOf = (one: TSuiteFeature) => recordCriterionAddress(caseOf(one));
	const issue = {
		...stepsNamed("Issue", "issueReport"),
		pattern: "issue a report for {key}",
		paramDomains: { key: "key-vertex" },
		contract: { read: false as const, products: "report-vertex" },
	};
	const readOther = {
		...stepsNamed("Issue", "readOther"),
		pattern: "read {other} in {words}",
		paramDomains: { other: "other-vertex", words: "string" },
		contract: { read: true as const, products: "key-vertex" },
		readsRecordsAt: Access.unrestricted,
	};
	const graph = unificationGraphOf(
		readOf(
			{
				waypoints: [waypoint("report held", { usedBy: [reads.path, "/elsewhere.feature"], establishedBy: [issues.path] })],
				suite: { configs: [CONFIG], features: [issues, reads], waypoints: [] },
				wholeFeature: {
					path: [issues, reads].map((one) => ({ criterion: criterionOf(one), after: [], among: [] })),
					reaches: [
						{ criterion: criterionOf(issues), did: REACHED.generated, of: { concern: "report-vertex" } },
						{ criterion: criterionOf(reads), did: REACHED.used, of: { concern: "report-vertex" } },
						{ criterion: criterionOf(reads), did: REACHED.used, of: { concern: "other-vertex" } },
					],
				},
				goals: [
					{
						domain: "report-vertex",
						description: "Report",
						resolution: { goal: "report-vertex", verdict: VERDICT.unknown, factIds: [], plans: [], unmet: "no key", unmetChain: ["report-vertex", "key-vertex"] },
					},
					unknownGoal("key-vertex"),
				],
			},
			{
				requirements: [
					requirement("audit", { tests: [caseOf(issues), waypointTestCase("report held")], parts: [address("sign")] }),
					requirement("sign", { wholes: [address("audit")] }),
				],
				tests: [],
			},
		),
		{ typeOf, declaredOf, steps: stepsShown([issue, readOther]).steps },
	);
	const nodes = new Map([...graph.entries, ...graph.shared].map((node) => [node.address, node.relations]));
	const edges = [...nodes].flatMap(([from, relations]) => edgesAmong(relations).flatMap(({ relation, to }) => to.map((related) => ({ from, relation, to: nodeAddress(related) }))));

	it("states each edge at both its ends, each a node, so a reader follows it from either", () => {
		const {
			record: _,
			type: __,
			file: ___,
			subject: ____,
			targets: _____,
			watchedAs: ______,
			provedBy: _______,
			reviewed: ________,
			untested: _________,
			...EDGES
		} = ENTRY_RELATION;
		expect(new Set(edges.map(({ relation }) => relation))).toEqual(new Set<string>(Object.values(EDGES)));
		for (const { from, relation, to } of edges)
			expect(
				edges.filter((back) => back.from === to && back.to === from),
				`${from} ${relation} ${to}`,
			).not.toEqual([]);
	});

	it("leads from a requirement along its edges to each other node", () => {
		const reached = new Set<string | undefined>([recordCriterionAddress(address("sign"))]);
		for (const from of reached) for (const edge of edges) if (edge.from === from) reached.add(edge.to);
		expect(reached).toEqual(new Set([...nodes.keys()].filter((node) => node !== WHOLE)));
	});

	it("joins entries by what isn't an entry: a step, a type that no step returns, and the record of a feature the suite doesn't list", () => {
		expect(graph.shared.map(({ address }) => address)).toEqual([
			stepAddress(stepMethodName("Issue", "issueReport")),
			stepAddress(stepMethodName("Issue", "readOther")),
			`record:${recordCriterionAddress({ persistedAs: FEATURE_WAYPOINTS_LABEL, id: "/elsewhere.feature" })}`,
			typeAddress("other"),
		]);
		expect(itemAt(graph.shared, 3).relations).toEqual([
			{ relation: ENTRY_RELATION.readBy, term: PROV_USED, to: [{ entry: criterionOf(reads), name: reads.path }] },
			{ relation: ENTRY_RELATION.takenBy, to: [{ step: readOther.method, name: readOther.method }] },
		]);
	});
});

describe("the sections of the unification", () => {
	it("holds the requirements, each kind of test case and the goals, and orders each as C9 states: what failed, then what is stale, proved, and unknown", () => {
		const stated = readOf(
			{
				watched: [watched("open"), watched("held", { verdict: VERDICT.proved }), watched("broken", { verdict: VERDICT.refuted })],
				goals: [unknownGoal("g")],
				requirementClasses: ["Action"],
			},
			{ requirements: [requirement("hang", { tests: [watchedTestCase("open")] })], tests: [] },
		);
		const sections = sectionsOf(stated, unificationGraphOf(stated, { typeOf, declaredOf, steps: [] }).entries);
		expect(sections.map(({ key, types, entries }) => [key, types, entries.map(({ name }) => name)])).toEqual([
			[CRITERION_CLASS.requirement, ["Action"], ["hang"]],
			[TEST_CASE_KIND.watchedStatement, [], ["the broken", "the held", "the open"]],
			["goal", [], ["g"]],
		]);
	});
});

describe("the entry of the whole feature", () => {
	const feature = (path: string, outcome: TEarlOutcome): TSuiteFeature => ({ config: CONFIG, path, name: path, outcome, at: "2026-12-06T00:00:00.000Z", cause: null });
	const criterionOf = (path: string) => recordCriterionAddress({ persistedAs: EARL_LABEL.testCase, id: featureTestId({ config: CONFIG, path, name: path }) });
	const [ORDERS, SHIPS] = [criterionOf("/orders"), criterionOf("/ships")];
	const wholeOf = (ships: TEarlOutcome) =>
		itemAt(
			entriesIn({
				suite: { configs: [CONFIG], features: [feature("/ships", ships), feature("/orders", EARL_OUTCOME.passed)], waypoints: [] },
				findings: [{ kind: LINT_FINDING.UNTESTED_CONCERN, domain: "return-vertex" }],
				wholeFeature: {
					path: [
						{ criterion: ORDERS, after: [], among: [] },
						{ criterion: SHIPS, after: [ORDERS], among: [] },
					],
					reaches: [
						{ criterion: ORDERS, did: REACHED.generated, of: { concern: "order-vertex" } },
						{ criterion: SHIPS, did: REACHED.used, of: { concern: "order-vertex" } },
					],
				},
			}),
			0,
		);
	const links = nodeLinks({ goals: new Set(), typeOf, stepShownAs: () => "Step" });

	it("is proved where each of its features is, and is refuted where one is", () => {
		expect(wholeOf(EARL_OUTCOME.passed)).toMatchObject({ address: WHOLE, section: WHOLE, state: VERDICT.proved, why: "2 features: 2 proved" });
		expect(wholeOf(EARL_OUTCOME.failed).state).toBe(VERDICT.refuted);
	});

	it("states the path a review follows as links to each feature's entry, in order, and links each untested concern's type", () => {
		const entry = wholeOf(EARL_OUTCOME.passed);
		expect(relation(entry, ENTRY_RELATION.reviewed)?.to).toEqual([
			{ entry: ORDERS, name: "/orders" },
			{ entry: SHIPS, name: "/ships" },
		]);
		expect(relation(entry, ENTRY_RELATION.untested)?.to).toEqual([{ type: "return", name: "return" }]);
	});

	it("draws each feature by its verdict and its place, joined through the concern one wrote and another read, and leaves out the concern that joins none", () => {
		const { nodes, edges, direction } = wholeOf(EARL_OUTCOME.failed).reach(links).graph;
		expect(direction).toBe("LR");
		expect(nodes.map(({ label, kind }) => [label, kind])).toEqual([
			["1. /orders", criterionNodeKind(TEST_CASE_KIND.feature, VERDICT.proved)],
			["2. /ships", criterionNodeKind(TEST_CASE_KIND.feature, VERDICT.refuted)],
			["order", NODE_KIND.composite],
		]);
		const [orders, ships, order] = nodes.map(({ id }) => id);
		expect(edges.map(({ from, to, label }) => [from, to, label])).toEqual([
			[orders, ships, WHOLE_EDGE.before],
			[orders, order, WHOLE_EDGE.generated],
			[order, ships, WHOLE_EDGE.used],
		]);
		expect(nodes.map(({ link }) => link)[0]).toEqual({ href: entryHref(ORDERS) });
	});

	it("isn't stated where the suite holds no feature that the page reads", () => {
		expect(entriesIn({ goals: [unknownGoal("g")] }).map(({ section }) => section)).toEqual(["goal"]);
	});
});

describe("the entry an address names", () => {
	it("is the entry of that address, or the goal of a record's type", () => {
		const entries = entriesIn({ waypoints: [waypoint("report")], goals: [unknownGoal("Report-vertex")] });
		const at = (named: string) => entryAt(entries, named, typeOf, (stated) => itemAt(stated.split(":"), 0))?.name;
		expect([at(recordCriterionAddress(waypointTestCase("report"))), at("Report-vertex"), at("Report:r1"), at("Other:x")]).toEqual(["report", "Report", "Report", undefined]);
	});
});
