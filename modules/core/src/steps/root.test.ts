import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { AStepper, CStepper } from "../lib/steps/domains/stepper.js";
import type { TStepDescriptor } from "../lib/steps/domains/step-discovery.js";
import { constructorName } from "../lib/domains/util.js";
import { declaredSources } from "./root.js";
import * as z from "zod";
import { mapDefinitionsToDomains } from "../lib/domains/domains.js";
import { declareDomain } from "../lib/domains/declared-at.js";

/** Each stepper of core's steps directory, constructed. */
const coreSteppers = async (): Promise<AStepper[]> => {
	const files = readdirSync(import.meta.dirname).filter((file) => file.endsWith("-stepper.ts"));
	const classes = await Promise.all(files.map(async (file) => (await import(join(import.meta.dirname, file))).default as CStepper));
	return classes.map((Stepper) => new Stepper());
};
const asDescriptor = (stepper: AStepper, stepName: string) => ({ stepperName: constructorName(stepper), stepName }) as TStepDescriptor;

describe("the source that declares a step", () => {
	it("is the line of each step's key in its stepper's module, as its package and its path from its repository's top state it", async () => {
		const steppers = await coreSteppers();
		const sourceOf = declaredSources(steppers, { "@haibun/": "https://example.org/haibun/blob/main/" }).step;
		const found = steppers.flatMap((stepper) =>
			Object.keys(stepper.steps).map((stepName) => {
				const source = sourceOf(asDescriptor(stepper, stepName));
				if (source === undefined) return `${constructorName(stepper)}.${stepName} doesn't link a source`;
				const line = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", source.path), "utf-8").split("\n")[source.line - 1];
				return line?.includes(stepName) === true && source.package === "@haibun/core" && source.href.startsWith("https://example.org/haibun/blob/main/modules/core/src/steps/")
					? "linked"
					: `${constructorName(stepper)}.${stepName} links ${source.href}, whose line is ${line}`;
			}),
		);
		expect(found.filter((each) => each !== "linked")).toEqual([]);
		expect(found, "core declares steps").not.toHaveLength(0);
	});

	it("isn't linked for a step that a stepper of this instance doesn't declare, such as another host's", async () => {
		const sourceOf = declaredSources(await coreSteppers(), {}).step;
		expect(sourceOf({ stepperName: "peer/Haibun", stepName: "showSteps" } as TStepDescriptor)).toBeUndefined();
	});

	it("is the step's file URL where the bases don't name its package", async () => {
		const steppers = await coreSteppers();
		const haibun = steppers.find((stepper) => constructorName(stepper) === "Haibun");
		if (haibun === undefined) throw new Error("core's steps directory doesn't hold the Haibun stepper");
		const href = declaredSources(steppers, {}).step(asDescriptor(haibun, "showSteps"))?.href;
		expect(href && fileURLToPath(href.replace(/#L\d+$/, ""))).toBe(join(import.meta.dirname, "haibun-stepper.ts"));
	});

	it("is the line where declareDomain declares a domain, and isn't linked for a domain declared without it", () => {
		const declared = declareDomain({ selectors: ["source-probe"], schema: z.string(), description: "a domain whose source a test reads" });
		const written = { selectors: ["unlinked-probe"], schema: z.string(), description: "a domain declared without declareDomain" };
		const domains = mapDefinitionsToDomains([declared, written]);
		const sources = declaredSources([], {});
		const source = sources.domain(domains["source-probe"] as NonNullable<(typeof domains)[string]>);
		const line = source === undefined ? undefined : readFileSync(fileURLToPath(source.href.replace(/#L\d+$/, "")), "utf-8").split("\n")[source.line - 1];
		expect(line, "the line of the call").toContain('declareDomain({ selectors: ["source-probe"]');
		expect(sources.domain(domains["unlinked-probe"] as NonNullable<(typeof domains)[string]>)).toBeUndefined();
	});
});
