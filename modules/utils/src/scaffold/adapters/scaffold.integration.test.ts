import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, writeFileSync } from "fs";

import path from "path";
import { scaffoldHaibun } from "./scaffold.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { workspaceRoot } from "@haibun/core/lib/adapters/workspace-lib.js";

const out = () => undefined;

describe("scaffold", () => {
	it("throws for empty directory", async () => {
		await expect(async () => await scaffoldHaibun(testTempDir("scaffold-"), { out, noPrompt: true })).rejects.toThrow();
	});
	it("creates from basic", async () => {
		const dir = testTempDir("scaffold-");
		const haibunPackage = JSON.parse(readFileSync(path.join(workspaceRoot, "package.json"), "utf-8"));
		writeFileSync(`${dir}/package.json`, JSON.stringify({ name: "test" }));
		await scaffoldHaibun(dir, { out, noPrompt: true });
		const pkg = JSON.parse(readFileSync(`${dir}/package.json`, "utf-8"));
		expect(readdirSync(dir).sort()).toEqual(["package.json", "src", "tsconfig.json"].sort());
		expect(pkg.dependencies["@haibun/core"]).toBeDefined();
		expect(pkg.devDependencies.jest).toEqual(haibunPackage.devDependencies.jest);
		expect(readdirSync(path.join(dir, "src"))).toEqual(["lib", "test-stepper.test.ts", "test-stepper.ts"]);
		expect(readdirSync(path.join(dir, "src/lib"))).toEqual(["test.test.ts", "test.ts"]);
	});
});
