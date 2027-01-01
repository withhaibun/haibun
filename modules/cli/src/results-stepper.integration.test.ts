// Tests the import of a repository's test results from its actualities files into actuality's store.
import { execFileSync } from "node:child_process";
import nodeFS from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { recordCriterionAddress, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { ACTUALITIES_FILE } from "@haibun/core/lib/adapters/dependency-state.js";
import UrakataStepper from "@haibun/core/steps/urakata-stepper.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { URAKATA_LABEL, UrakataSchema } from "@haibun/core/lib/domains/urakata.js";
import { parseRecordName } from "@haibun/core/lib/seq-path.js";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { FEATURE_SOURCE } from "@haibun/core/lib/domains/digest.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { RECORDED_STATUS, VERDICT, type TRecordedStatus } from "@haibun/core/lib/domains/protocol.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { readSuiteRuns } from "@haibun/core/lib/records/pipelines/suite-runs.js";
import { featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import { taskStatesPorts } from "@haibun/core/lib/records/root.js";
import { unheldRepositoryRefusal } from "@haibun/core/lib/steps/domains/host-files.js";
import { failWithDefaults, passWithDefaults, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { runSubject } from "./adapters/run-subject.js";
import { BASES_SEPARATOR } from "./adapters/actualities.js";
import { gitRevParseFailedSaid } from "@haibun/core/lib/adapters/dependency-state.js";
import ResultsStepper from "./results-stepper.js";

const [PASSED, FAILED, NOT_RUN, GONE] = ["passed", "failed", "not-run", "gone"].map((name) => `/features/${name}.feature`) as [string, string, string, string];

/** Makes a repository of a package whose group `tests` holds a feature file for each path but GONE, and records in the group's actualities file
 *  each of `runs` over `bases`, one entry for each, which states how each feature it ran ended and whether its file was as it is now. */
function aRepository(runs: readonly Record<string, { status: TRecordedStatus; present: boolean }>[], bases = ["tests"]): { dir: string; config: string } {
	const dir = testTempDir("haibun-results-");
	const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: gitEnv(), encoding: "utf-8" }).trim();
	git("init", "-q");
	nodeFS.mkdirSync(path.join(dir, "tests", "features"), { recursive: true });
	nodeFS.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "results", repository: {} }));
	for (const at of [PASSED, FAILED, NOT_RUN]) nodeFS.writeFileSync(path.join(dir, "tests", at), `${at}\n`);
	const line = (at: string, status: TRecordedStatus, present: boolean) => ({
		text: at,
		status,
		tookMs: 100,
		steps: 1,
		digest: { [FEATURE_SOURCE]: present ? git("hash-object", path.join("tests", at)) : "another" },
	});
	const entries = runs.map((run, at) => [
		`run-${at}`,
		{
			actuality: { text: bases.join(BASES_SEPARATOR), status: RECORDED_STATUS.completed, tookMs: 100 },
			features: Object.fromEntries(Object.entries(run).map(([feature, { status, present }]) => [feature, line(feature, status, present)])),
		},
	]);
	nodeFS.writeFileSync(path.join(dir, "tests", ACTUALITIES_FILE), JSON.stringify({ machine: Object.fromEntries(entries) }));
	return { dir, config: path.join(dir, "tests", "config.json") };
}

describe("a repository's test results", () => {
	it("are asserted of each feature the repository holds: passed where one run of its present file passed and none failed, failed where one failed, and else untested", async () => {
		const [passed, failed] = [RECORDED_STATUS.completed, RECORDED_STATUS.failed].map((status) => ({ status, present: true })) as [
			{ status: TRecordedStatus; present: boolean },
			{ status: TRecordedStatus; present: boolean },
		];
		const { dir, config } = aRepository([
			{ [PASSED]: passed, [FAILED]: passed, [NOT_RUN]: { ...passed, present: false } },
			{ [PASSED]: { ...failed, present: false }, [FAILED]: failed },
		]);
		const { world } = await passWithDefaults(
			`at access ${Access.unrestricted}, import the test results of repository "${dir}"\ngiven unification as show unification`,
			[Haibun, VariablesStepper, WayfareStepper, LogicStepper, ResultsStepper],
			{ options: reachingFiles({ read: [dir] }), moduleOptions: {} },
		);
		const runs = await readSuiteRuns(taskStatesPorts(world));
		if ("refused" in runs) throw new Error("the read of the results was refused");
		expect(runs.configs).toEqual([runSubject(config, TEST_SUBJECT_KIND.config).id]);
		expect(
			runs.features.map(({ path: at, outcome, sourcePath }) => ({ at, outcome, sourcePath })).sort((a, b) => (a.at < b.at ? -1 : 1)),
			"each feature links its file, by which a record conforms to it",
		).toEqual([
			{ at: FAILED, outcome: EARL_OUTCOME.failed, sourcePath: `results/tests${FAILED}` },
			{ at: NOT_RUN, outcome: EARL_OUTCOME.untested, sourcePath: `results/tests${NOT_RUN}` },
			{ at: PASSED, outcome: EARL_OUTCOME.passed, sourcePath: `results/tests${PASSED}` },
		]);
		const { criteria } = (await world.shared.get("unification")) as TUnification;
		const verdictOf = (at: string) =>
			criteria.find(
				({ address }) =>
					address ===
					recordCriterionAddress({ persistedAs: EARL_LABEL.testCase, id: featureTestId({ config: runSubject(config, TEST_SUBJECT_KIND.config).id, path: at, name: at }) }),
			)?.verdict;
		expect([PASSED, FAILED, NOT_RUN].map(verdictOf), "each feature is a criterion of the unification by its verdict").toEqual([VERDICT.proved, VERDICT.refuted, VERDICT.unknown]);
		const assertions = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: EARL_LABEL.assertion }, MAX_PAGE_ROWS);
		expect(new Set(assertions.map(({ accessLevel }) => accessLevel)), "an import states its results at the level its line states").toEqual(new Set([Access.unrestricted]));
	});

	it("are read where a run named a base this checkout doesn't hold, such as a library linked under the group's directory, which holds no feature here", async () => {
		const { dir } = aRepository([{ [PASSED]: { status: RECORDED_STATUS.completed, present: true } }], ["tests", "tests/node_modules/@haibun/library/waypoints"]);
		const { world } = await passWithDefaults(`import the test results of repository "${dir}"`, [Haibun, ResultsStepper], {
			options: reachingFiles({ read: [dir] }),
			moduleOptions: {},
		});
		const runs = await readSuiteRuns(taskStatesPorts(world));
		if ("refused" in runs) throw new Error("the read of the results was refused");
		expect(runs.features.map(({ path: at, outcome }) => ({ at, outcome }))).toEqual([{ at: PASSED, outcome: EARL_OUTCOME.passed }]);
	});

	it("are asserted again by a repeated import only as an outcome changes, and the assertion names the work of the import that repeats", async () => {
		const { dir } = aRepository([{ [PASSED]: { status: RECORDED_STATUS.completed, present: true }, [FAILED]: { status: RECORDED_STATUS.completed, present: true } }]);
		const file = path.join(dir, "tests", ACTUALITIES_FILE);
		/** Records that the feature whose runs passed failed in a later run. */
		class RunsAgain extends AStepper {
			description = "Records a later run of a feature.";
			steps = declareSteps({
				failsNow: {
					capability: READS_NOTHING_ITSELF,
					description: TEST_STEP,
					gwta: "a later run fails",
					contract: { changes: [] },
					action: () => {
						const text = nodeFS.readFileSync(file, "utf8");
						const failing = JSON.stringify({ ...JSON.parse(text).machine["run-0"].features[FAILED], status: RECORDED_STATUS.failed });
						nodeFS.writeFileSync(file, text.replace(JSON.stringify(JSON.parse(text).machine["run-0"].features[FAILED]), failing));
						return actionOK();
					},
				},
			});
		}
		const { world, ok, failure } = await passWithDefaults(
			[`repeating every "20 ms", import the test results of repository "${dir}"`, 'pause for "300 ms"', "a later run fails", 'pause for "600 ms"', "show urakata"].join("\n"),
			[Haibun, VariablesStepper, UrakataStepper, ResultsStepper, RunsAgain],
			{ options: reachingFiles({ read: [dir] }), moduleOptions: {} },
		);
		expect(ok, JSON.stringify(failure)).toBe(true);
		const runs = await readSuiteRuns(taskStatesPorts(world));
		if ("refused" in runs) throw new Error("the read of the results was refused");
		expect(runs.features.map(({ path: at, outcome }) => `${at} ${outcome}`).sort()).toEqual(
			[`${FAILED} ${EARL_OUTCOME.failed}`, `${FAILED} ${EARL_OUTCOME.passed}`, `${PASSED} ${EARL_OUTCOME.passed}`].sort(),
		);
		const [urakata] = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: URAKATA_LABEL }, MAX_PAGE_ROWS);
		const again = runs.features.find(({ outcome }) => outcome === EARL_OUTCOME.failed);
		expect(parseRecordName(String(again?.generatedBy))?.path).toEqual(UrakataSchema.shape.seqPath.parse(urakata?.seqPath));
		expect(urakata?.errorCount).toBe(0);
	});

	it("leave out a feature whose file the repository no longer holds", async () => {
		const { dir } = aRepository([{ [GONE]: { status: RECORDED_STATUS.completed, present: false } }]);
		const { world } = await passWithDefaults(`import the test results of repository "${dir}"`, [Haibun, ResultsStepper], {
			options: reachingFiles({ read: [dir] }),
			moduleOptions: {},
		});
		expect(await readSuiteRuns(taskStatesPorts(world))).toEqual({ configs: [], features: [], waypoints: [] });
	});

	it("aren't read from a directory outside a git checkout, nor from one whose .git git can't read, which states that git failed", async () => {
		const importedFrom = async (dir: string) => {
			const importing = `import the test results of repository "${dir}"`;
			const result = await failWithDefaults(importing, [Haibun, ResultsStepper], { options: reachingFiles({ read: [dir] }), moduleOptions: {} });
			return result.featureResults[0]?.stepResults.map(({ errorMessage }) => errorMessage).join();
		};
		const [outside, empty] = [testTempDir("haibun-no-checkout-"), testTempDir("haibun-empty-git-")];
		nodeFS.mkdirSync(path.join(empty, ".git"));
		expect(await importedFrom(outside)).toContain(unheldRepositoryRefusal(outside));
		expect(await importedFrom(empty)).toContain(gitRevParseFailedSaid(empty));
	});
});
