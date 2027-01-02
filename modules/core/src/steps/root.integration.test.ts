import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AStepper, declareSteps, type CStepper, type IHasCycles, type IStepperCycles } from "../lib/steps/domains/stepper.js";
import { caveatRefusal, ELSEWHERE, ELSEWHERE_AT, ELSEWHERE_URL, getDefaultWorld, inPrivateTurn, LOOPBACK_CAVEAT, turnRefusalFrom, underCaveat } from "../lib/test/lib.js";
import { CAVEATED_ACTION } from "../lib/domains/caveats.js";
import { addStepperConcerns } from "../lib/actuality/pipelines/executor.js";
import { DeclaredSteps } from "../lib/steps/pipelines/discover-steps.js";
import { StepRegistry } from "../lib/steps/pipelines/step-registry.js";
import { RUN_AUTHORITY } from "../lib/domains/capability-context.js";
import type { TStepDescriptor } from "../lib/steps/domains/step-discovery.js";
import { constructorName } from "../lib/domains/constructor-name.js";
import { declaredSources, remoteQuadStore } from "./root.js";
import * as z from "zod";
import { mapDefinitionsToDomains } from "../lib/domains/domains.js";
import { declareDomain, ORIGIN_IN } from "../lib/domains/declared-at.js";
import { resolveOrigin } from "../lib/adapters/source-files.js";
import { buildConcernCatalog, getJsonLdContext } from "../lib/domains/hypermedia.js";
import { testTempDir } from "../lib/test/temp-dir.js";
import { HAIBUN_NS } from "../lib/domains/resources.js";
import { UNSERVED_RECORDS } from "../lib/domains/resource-identity.js";
import { sourceAddress, type TSourceBases } from "../lib/domains/source-link.js";
import { gitEnv } from "../lib/adapters/listed-files.js";
import { domainRecords } from "../lib/records/derivations/domain-records.js";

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
		const sourceOf = declaredSources(steppers, { "@haibun/": "https://example.org/haibun/blob/main/" }, getDefaultWorld()).step;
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
		const sourceOf = declaredSources(await coreSteppers(), {}, getDefaultWorld()).step;
		expect(sourceOf({ stepperName: "peer/Haibun", stepName: "showSteps" } as TStepDescriptor)).toBeUndefined();
	});

	it("is the address the instance serves its file at where the bases don't name its package, by which the instance returns the file's text", async () => {
		const steppers = await coreSteppers();
		const haibun = steppers.find((stepper) => constructorName(stepper) === "Haibun");
		if (haibun === undefined) throw new Error("core's steps directory doesn't hold the Haibun stepper");
		const sources = declaredSources(steppers, {}, getDefaultWorld());
		const source = { package: "@haibun/core", path: "modules/core/src/steps/haibun-stepper.ts" };
		const text = readFileSync(join(import.meta.dirname, "haibun-stepper.ts"), "utf-8");
		expect(sources.read(source), "before a reader read the definition that links it").toEqual({ ...source, text });
		const link = sources.step(asDescriptor(haibun, "showSteps"));
		expect(link).toMatchObject({ ...source, href: `${sourceAddress(UNSERVED_RECORDS, source)}#L${link?.line}` });
	});

	it("is the line where declareDomain declares a domain, and isn't linked for a domain a feature declares", () => {
		const declared = declareDomain({ selectors: ["source-probe"], schema: z.string(), description: "a domain whose source a test reads" });
		const written = {
			selectors: ["unlinked-probe"],
			schema: z.string(),
			description: "a domain a feature declares",
			origin: { in: ORIGIN_IN.feature, path: "features/probe.feature", seqPath: "0.1.1" } as const,
		};
		const domains = mapDefinitionsToDomains([declared, written], resolveOrigin);
		const sources = declaredSources([], {}, getDefaultWorld());
		const source = sources.domain(domains["source-probe"] as NonNullable<(typeof domains)[string]>);
		const line = source === undefined ? undefined : readFileSync(join(import.meta.dirname, "..", "..", "..", "..", source.path), "utf-8").split("\n")[source.line - 1];
		expect(line, "the line of the call").toContain('declareDomain({ selectors: ["source-probe"]');
		expect(sources.domain(domains["unlinked-probe"] as NonNullable<(typeof domains)[string]>)).toBeUndefined();
	});

	it("is linked for a domain a stepper's concerns declare, through registration and the read of step definitions", () => {
		class Declaring extends AStepper implements IHasCycles {
			description = "declares a domain in its concerns";
			cycles: IStepperCycles = {
				getConcerns: () => ({ domains: [declareDomain({ selectors: ["registered-probe"], schema: z.string(), description: "a domain a stepper registers" })] }),
			};
			steps = declareSteps({});
		}
		const stepper = new Declaring();
		const world = getDefaultWorld();
		addStepperConcerns(world, [stepper]);
		world.runtime.declaredSources = declaredSources([stepper], {}, world);
		const definitions = new DeclaredSteps(world, new StepRegistry([stepper], world)).definitions(RUN_AUTHORITY);
		const source = definitions.domains["registered-probe"]?._links?.source;
		const line = source === undefined ? undefined : readFileSync(join(import.meta.dirname, "..", "..", "..", "..", source.path), "utf-8").split("\n")[source.line - 1];
		expect(world.domains["registered-probe"]?.stepperName, "registration copies the definition with its stepper").toBe("Declaring");
		expect(line, "the copy holds the line of its declareDomain call").toContain('declareDomain({ selectors: ["registered-probe"]');
	});

	it("states a domain's origin as its module's source, and keeps it out of what a reader reads of the domain", () => {
		class Declaring extends AStepper implements IHasCycles {
			description = "declares a domain in its concerns";
			cycles: IStepperCycles = {
				getConcerns: () => ({ domains: [declareDomain({ selectors: ["origin-probe"], schema: z.string(), description: "a domain whose origin a reader doesn't read" })] }),
			};
			steps = declareSteps({});
		}
		const stepper = new Declaring();
		const world = getDefaultWorld();
		addStepperConcerns(world, [stepper]);
		const origin = world.domains["origin-probe"]?.origin;
		expect(origin, "registration resolves the call site to the module's source").toMatchObject({
			in: ORIGIN_IN.module,
			module: "@haibun/core/steps/root.integration.test.ts",
			sourcePath: "@haibun/core/modules/core/src/steps/root.integration.test.ts",
		});
		const read = JSON.stringify([
			new DeclaredSteps(world, new StepRegistry([stepper], world)).definitions(RUN_AUTHORITY),
			buildConcernCatalog(world.domains, []),
			domainRecords(world.domains),
			getJsonLdContext(world.domains, HAIBUN_NS),
		]);
		expect(read, "step definitions, the catalog, the Domain records and the context don't state an origin").not.toContain('"in":"module"');
	});
});

describe("the source link of a line of a feature", () => {
	const file = join(import.meta.dirname, "root.integration.test.ts");
	it("is the line's path from its repository's top under the base of its package, without the host's path", () => {
		const base = "https://example.org/haibun/blob/main/";
		const link = declaredSources([], { "@haibun/": base }, getDefaultWorld()).line({ path: file, lineNumber: 3 });
		expect(link).toEqual({
			package: "@haibun/core",
			path: "modules/core/src/steps/root.integration.test.ts",
			line: 3,
			href: `${base}modules/core/src/steps/root.integration.test.ts#L3`,
		});
		expect(link?.href, "the host's path isn't stated").not.toContain(import.meta.dirname);
	});

	it("is the address the instance serves the file at where the bases don't name its package, and isn't linked where a package doesn't hold the file", () => {
		const sources = declaredSources([], {}, getDefaultWorld());
		const source = { package: "@haibun/core", path: "modules/core/src/steps/root.integration.test.ts" };
		expect(sources.read(source)?.text, "the instance returns its text though it linked no line of it, as after a restart").toBe(readFileSync(file, "utf-8"));
		expect(sources.line({ path: file, lineNumber: 3 })?.href).toBe(`${sourceAddress(UNSERVED_RECORDS, source)}#L3`);
		expect(sources.line({ path: "/features/sent-as-text.feature", lineNumber: 1 })).toBeUndefined();
	});

	/** A checkout of the package `name` that holds `files`, whose git ignores each name of `ignored`. */
	const checkoutWith = (name: string, files: readonly string[], ignored: readonly string[] = []): string => {
		const dir = testTempDir("sources-");
		execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
		writeFileSync(join(dir, "package.json"), JSON.stringify({ name, repository: {} }));
		writeFileSync(join(dir, ".gitignore"), ignored.join("\n"));
		for (const file of files) writeFileSync(join(dir, file), "TOKEN=confidential");
		return dir;
	};
	/** The sources of an instance whose working directory is `cwd`, and the names of `dir`'s files that a line links in it. */
	const linkedFrom = (cwd: string, dir: string, names: readonly string[], bases: TSourceBases = {}) => {
		const at = vi.spyOn(process, "cwd").mockReturnValue(cwd);
		try {
			const sources = declaredSources([], bases, getDefaultWorld());
			return { sources, linked: names.filter((name) => sources.line({ path: join(dir, name), lineNumber: 1 })) };
		} finally {
			at.mockRestore();
		}
	};

	it("isn't served for a file a record could name to have it read: one of another kind than a source, one git ignores, one a symbolic link reaches outside the checkout, or a missing one", () => {
		const outside = checkoutWith("outside", ["private.md"]);
		const names = [".env", "accounts.json", "config.json", "draft.md", "plan.md"];
		const dir = checkoutWith("held", names, ["draft.md"]);
		symlinkSync(join(dir, ".env"), join(dir, "reached.md"));
		symlinkSync(join(outside, "private.md"), join(dir, "left.md"));
		const { sources, linked } = linkedFrom(dir, dir, [...names, "package.json", "reached.md", "left.md", "missing.md"]);
		expect(linked).toEqual(["plan.md"]);
		expect([".env", "../.env", "reached.md", "left.md", "draft.md"].filter((path) => sources.read({ package: "held", path }) !== undefined)).toEqual([]);
	});

	it("isn't served for a file of a checkout that holds neither the working directory nor a loaded stepper, which a base still links", () => {
		const other = checkoutWith("other", ["plan.md"]);
		const here = checkoutWith("here", []);
		expect(linkedFrom(here, other, ["plan.md"]).linked).toEqual([]);
		expect(linkedFrom(here, other, ["plan.md"], { other: "https://example.org/other/" }).linked).toEqual(["plan.md"]);
	});
});

describe("the store of an instance a federate step states", () => {
	it("is refused for an address a host caveat of its call doesn't admit, and in a model's turn that reads above unrestricted, before a request is sent", async () => {
		const opened = async () => remoteQuadStore({ url: ELSEWHERE_URL, sign: () => Promise.resolve({}), graphs: [], requiredReferences: () => [] });
		const refusal = caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, ELSEWHERE_AT);
		await expect(underCaveat(LOOPBACK_CAVEAT, [], opened)).rejects.toMatchObject(refusal);
		await expect(inPrivateTurn(opened)).rejects.toMatchObject({ ...turnRefusalFrom(ELSEWHERE) });
	});
});
