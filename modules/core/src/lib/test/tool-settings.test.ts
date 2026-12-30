import { describe, expect, it } from "vitest";
import { settingPaths, toolSettingFindings, UNHELD_REASON, UNSTATED_SETTING } from "./tool-settings.js";

describe("the settings of a repository's tools", () => {
	const config = {
		$schema: "./schema.json",
		extends: "./base.json",
		compilerOptions: { outDir: "build", lib: ["DOM"], paths: {} },
		test: { projects: [{ extends: true, test: { name: "unit", include: ["src"] } }, { name: "rules-code" }] },
	};

	it("are each value of a config that isn't an object of further settings, without its schema", () => {
		expect(settingPaths(config)).toEqual([
			"extends",
			"compilerOptions.outDir",
			"compilerOptions.lib",
			"compilerOptions.paths",
			"test.projects.unit.extends",
			"test.projects.unit.test.name",
			"test.projects.unit.test.include",
			"test.projects.rules-code.name",
		]);
	});

	it("each have a reason, their own or that of a setting they are under, in a list whose pattern names their config", () => {
		const reasons = {
			"modules/*/tsconfig.json": { extends: "the shared options", compilerOptions: "where a module's build is written" },
			"*.json": { ssr: "what a server resolves" },
		};
		expect(toolSettingFindings({ "modules/core/tsconfig.json": config }, reasons)).toEqual([
			...["unit.extends", "unit.test.name", "unit.test.include", "rules-code.name"].map((path) => ({
				file: "modules/core/tsconfig.json",
				finding: `${UNSTATED_SETTING}: test.projects.${path}`,
			})),
			{ file: "*.json", finding: `${UNHELD_REASON}: ssr` },
		]);
	});

	it("take the reason of a setting whose path a `*` names for one key", () => {
		const reasons = {
			"tsconfig.json": {
				extends: "the shared options",
				compilerOptions: "the build",
				"test.projects.*.extends": "each project holds the shared settings",
				"test.projects.*.name": "its name",
			},
		};
		expect(toolSettingFindings({ "tsconfig.json": config }, reasons).map(({ finding }) => finding)).toEqual([
			`${UNSTATED_SETTING}: test.projects.unit.test.name`,
			`${UNSTATED_SETTING}: test.projects.unit.test.include`,
		]);
	});

	it("refuse a setting added without a reason, and a reason kept once its setting is removed", () => {
		const reasons = { "tsconfig.json": { "compilerOptions.outDir": "where the build is written", "compilerOptions.skipLibCheck": "a dependency's declarations" } };
		const found = toolSettingFindings({ "tsconfig.json": { compilerOptions: { outDir: "build", maxNodeModuleJsDepth: 2 } } }, reasons);
		expect(found.map(({ finding }) => finding)).toEqual([`${UNSTATED_SETTING}: compilerOptions.maxNodeModuleJsDepth`, `${UNHELD_REASON}: compilerOptions.skipLibCheck`]);
	});
});
