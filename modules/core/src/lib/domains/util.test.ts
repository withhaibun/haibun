import { BaseOptions, OPTION_CATEGORY, baseRead, categoryOf, stateFolder, storageOption } from "./base-options.js";
import { describe, it, expect, expectTypeOf, vi } from "vitest";

import * as util from "../domains/util.js";
import { checkModuleIsClass } from "../adapters/module-loader.js";
import { HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS, getCreateSteppers, getDefaultWorld } from "../test/lib.js";
import type { TBaseOptions, TProtoOptions } from "../actuality/domains/world.js";
import TestSteps from "../test/TestSteps.js";
import TestStepsWithOptions from "../test/TestStepsWithOptions.js";
import { BASE_PREFIX, OK } from "../domains/protocol.js";
import { IHasOptions, StepperKinds, type TStepperOption } from "../steps/domains/stepper.js";
import { AStepper } from "../steps/domains/stepper.js";
import { constructorName } from "../domains/constructor-name.js";
import { TEST_STEP } from "../test/test-step.js";
import { declareSteps } from "../steps/domains/stepper.js";

/** The options a read reads: the default base options with `options`, and `moduleOptions`. */
const read = (moduleOptions: Record<string, string> = {}, options: Partial<TBaseOptions> = {}): TProtoOptions => ({
	options: { ...getDefaultWorld().options, ...options },
	moduleOptions,
});

describe("an option's base", () => {
	class Based extends AStepper {
		description = "A stepper whose options each state a base.";
		options = {
			NAMED: { base: baseRead("KEY", (key) => `${key}-named`), desc: "What the run's key names", default: "unnamed", parse: (input: string) => util.stringOrError(input) },
			NEEDED: { base: baseRead("KEY", (key) => key), required: true, desc: "What a run needs", parse: (input: string) => util.stringOrError(input) },
			ALONE: { base: OPTION_CATEGORY.run, desc: "What no base option states", default: "alone", parse: (input: string) => util.stringOrError(input) },
		};
		steps = declareSteps({});
	}
	const based = new Based();

	it("is read where the option isn't set: the set value, else the base option's, else the default", () => {
		expect(util.getStepperOption(based, "NAMED", read({ [util.getStepperOptionName(based, "NAMED")]: "set" }, { KEY: "run" }))).toBe("set");
		expect(util.getStepperOption(based, "NAMED", read({}, { KEY: "run" }))).toBe("run-named");
		expect(util.getStepperOption(based, "NAMED", read())).toBe("unnamed");
		expect(util.getStepperOption(based, "ALONE", read({}, { KEY: "run" }))).toBe("alone");
	});
	it("is a folder under the root folder of state for an option of a folder the instance keeps, and the option's own value where it is set", () => {
		class Keeping extends AStepper {
			description = "A stepper that keeps a folder.";
			options = { KEPT: { base: stateFolder("kept"), desc: "The folder it keeps", parse: (input: string) => util.stringOrError(input) } };
			steps = declareSteps({});
		}
		const keeping = new Keeping();
		expect(util.getStepperOption(keeping, "KEPT", read({}, { STATE_DIRECTORY: "state/" }))).toBe("state/kept");
		expect(util.getStepperOption(keeping, "KEPT", read({ [util.getStepperOptionName(keeping, "KEPT")]: "elsewhere" }, { STATE_DIRECTORY: "state" }))).toBe("elsewhere");
		expect(util.getStepperOption(keeping, "KEPT", read())).toBeUndefined();
		expect(categoryOf(keeping.options.KEPT)).toBe(OPTION_CATEGORY.state);
	});
	it("is required of each option's declaration, as a base option's read or a category", () => {
		// @ts-expect-error an option that states no base
		const without: TStepperOption = { desc: "An option without a base", parse: (input: string) => util.stringOrError(input) };
		// @ts-expect-error a base that names no base option
		const unnamed: TStepperOption["base"] = baseRead("NOT_A_BASE_OPTION", () => undefined);
		expect([without.base, typeof unnamed]).toEqual([undefined, "object"]);
		expectTypeOf<"limits">().not.toExtend<TStepperOption["base"]>();
		expect(Object.values(BaseOptions.options).map(({ category }) => category in OPTION_CATEGORY)).not.toContain(false);
	});
	it("states the category of the option: its own, or its base option's", () => {
		expect([categoryOf(based.options.NAMED), categoryOf(based.options.ALONE)]).toEqual([OPTION_CATEGORY.run, OPTION_CATEGORY.run]);
	});
	it("satisfies a required option, which is missing where neither states a value", () => {
		expect(() => util.verifyRequiredOptions([Based], read({}, { KEY: "run" }))).not.toThrow();
		expect(() => util.verifyRequiredOptions([Based], read({ [util.getStepperOptionName(based, "NEEDED")]: "set" }))).not.toThrow();
		expect(() => util.verifyRequiredOptions([Based], read())).toThrow(util.getStepperOptionName(based, "NEEDED"));
	});
});

describe("findStepperFromOption", () => {
	class Naming extends AStepper {
		description = "A stepper whose option names a stepper.";
		options = { A: { base: baseRead("KEY", (key) => key), desc: "The stepper it uses", parse: (input: string) => util.stringOrError(input) } };
		steps = declareSteps({ test: { description: TEST_STEP, exact: "have a stepper option", action: async () => await Promise.resolve(OK) } });
	}
	it("finds the stepper the option names, and the one its base names where it isn't set", async () => {
		const naming = new Naming();
		const steppers = await getCreateSteppers([], [TestSteps, Naming]);
		expect(constructorName(util.findStepperFromOption<AStepper>(steppers, naming, read({ [util.getStepperOptionName(naming, "A")]: "Naming" }), "A"))).toBe("Naming");
		expect(constructorName(util.findStepperFromOption<AStepper>(steppers, naming, read({}, { KEY: "TestSteps" }), "A"))).toBe("TestSteps");
	});
	it("throws where the option has no value", async () => {
		const naming = new Naming();
		const steppers = await getCreateSteppers([], [Naming]);
		expect(() => util.findStepperFromOption(steppers, naming, read(), "A")).toThrow(util.stepperOptionNotFoundError(naming, "A", {}));
	});
});

describe("findStepperFromOptionOrKind", () => {
	const BASE_STORAGE = `${BASE_PREFIX}${StepperKinds.STORAGE}`;
	const StorageStepper = class StorageStepper extends AStepper {
		description = "A storage stepper.";
		kind = StepperKinds.STORAGE;
		steps = declareSteps({ test: { description: TEST_STEP, exact: "storage step", action: async () => await Promise.resolve(OK) } });
	};

	const AlternativeStorageStepper = class AlternativeStorageStepper extends AStepper {
		description = "Another storage stepper.";
		kind = StepperKinds.STORAGE;
		steps = declareSteps({ test: { description: TEST_STEP, exact: "alt storage step", action: async () => await Promise.resolve(OK) } });
	};

	const ConsumerStepper = class ConsumerStepper extends AStepper implements IHasOptions {
		description = "A stepper whose option names its storage stepper.";
		options = { [StepperKinds.STORAGE]: storageOption("the test's files") };
		steps = declareSteps({ test: { description: TEST_STEP, exact: "consumer step", action: async () => await Promise.resolve(OK) } });
	};

	it("finds single stepper by kind when an option isn't specified", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, ConsumerStepper]);
		const moduleOptions = {};

		const found = util.findStepperFromOptionOrKind(steppers, consumer, read(moduleOptions), StepperKinds.STORAGE);

		expect(found).toBeDefined();
		expect(constructorName(<AStepper>found)).toBe("StorageStepper");
	});

	it("finds stepper by option when specified", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, AlternativeStorageStepper, ConsumerStepper]);
		const moduleOptions = { [util.getStepperOptionName(consumer, StepperKinds.STORAGE)]: "AlternativeStorageStepper" };

		const found = util.findStepperFromOptionOrKind(steppers, consumer, read(moduleOptions), StepperKinds.STORAGE);

		expect(found).toBeDefined();
		expect(constructorName(<AStepper>found)).toBe("AlternativeStorageStepper");
	});

	it("finds the stepper the base option of the kind names, for a stepper that declares no option of its own", async () => {
		const steppers = await getCreateSteppers([], [StorageStepper, AlternativeStorageStepper, TestSteps]);
		const found = util.findStepperFromOptionOrKind(steppers, new TestSteps(), read({}, { STORAGE: "AlternativeStorageStepper" }), StepperKinds.STORAGE);
		expect(constructorName(<AStepper>found)).toBe("AlternativeStorageStepper");
	});

	it("finds the stepper a stepper's own option names where the base option names another, and the base option's where its own isn't set", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, AlternativeStorageStepper, ConsumerStepper]);
		const own = { [util.getStepperOptionName(consumer, StepperKinds.STORAGE)]: "AlternativeStorageStepper" };
		expect(constructorName(<AStepper>util.findStepperFromOptionOrKind(steppers, consumer, read(own, { STORAGE: "StorageStepper" }), StepperKinds.STORAGE))).toBe(
			"AlternativeStorageStepper",
		);
		expect(constructorName(<AStepper>util.findStepperFromOptionOrKind(steppers, consumer, read({}, { STORAGE: "StorageStepper" }), StepperKinds.STORAGE))).toBe("StorageStepper");
	});

	it("throws when multiple steppers of kind exist and an option isn't specified", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, AlternativeStorageStepper, ConsumerStepper]);
		const moduleOptions = {};

		expect(() => util.findStepperFromOptionOrKind(steppers, consumer, read(moduleOptions), StepperKinds.STORAGE)).toThrow(
			util.multipleKindRefusal(StepperKinds.STORAGE, ["StorageStepper", "AlternativeStorageStepper"], BASE_STORAGE),
		);
	});

	it("throws when a stepper of kind doesn't exist", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [ConsumerStepper]); // Doesn't include a storage stepper
		const moduleOptions = {};

		expect(() => util.findStepperFromOptionOrKind(steppers, consumer, read(moduleOptions), StepperKinds.STORAGE)).toThrow(
			util.kindNotLoadedRefusal(BASE_STORAGE, StepperKinds.STORAGE),
		);
	});
});

describe("getStepperOptions", () => {
	it("finds stepper options", () => {
		const conc = util.getStepperOptionValue(HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS, "true", [TestStepsWithOptions]);
		expect(conc).toBeDefined();
	});
	it("warns for unmapped option when stepper not loaded", () => {
		const spy = vi.spyOn(console, "warn").mockImplementation(() => {
			/* suppress */
		});
		expect(() => util.verifyExtraOptions({ HAIBUN_NE: "true" }, [], [])).not.toThrow();
		expect(spy).toHaveBeenCalledWith(expect.stringContaining("HAIBUN_NE"));
		spy.mockRestore();
	});
	it("leaves an option a supervisor passed for a stepper this process doesn't load unread, without a warning", () => {
		const spy = vi.spyOn(console, "warn").mockImplementation(() => {
			/* suppress */
		});
		expect(() => util.verifyExtraOptions({ HAIBUN_O_ELSEWHERE_X: "true" }, [], ["HAIBUN_O_ELSEWHERE_X"])).not.toThrow();
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});
	it("names only the option whose value doesn't parse, and none of the other options' values", () => {
		class Keyed extends AStepper implements IHasOptions {
			description = "a stepper with a key";
			options = {
				KEY: { base: OPTION_CATEGORY.run, desc: "a key", parse: (result: string) => ({ result }) },
				PORT: { base: OPTION_CATEGORY.run, desc: "a port", parse: () => ({ parseError: "not a port" }) },
			};
			steps = declareSteps({});
		}
		const optionOf = (name: "KEY" | "PORT") => util.getStepperOptionName(Keyed, name);
		const refused = () => util.verifyExtraOptions({ [optionOf("KEY")]: "sk-held-elsewhere", [optionOf("PORT")]: "x" }, [Keyed], []);
		expect(refused).toThrow(optionOf("PORT"));
		expect(refused).not.toThrow(/sk-held-elsewhere/);
	});
});

describe("check module is class", () => {
	it("should pass a class", () => {
		expect(checkModuleIsClass(class a {}, "a")).toEqual(undefined);
	});
	it("should fail a function", () => {
		expect(() =>
			checkModuleIsClass(function a() {
				/* */
			}, "a"),
		).toThrow(undefined);
	});
});

describe("errorDetail", () => {
	it("states a failure's message, its code and each cause its text doesn't state already", () => {
		const refused = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
		const failed = new Error("fetch failed", { cause: refused });
		const ofRefused = "cause: connect ECONNREFUSED; code=ECONNREFUSED";
		expect(util.errorDetail(failed)).toBe(`fetch failed; ${ofRefused}`);
		expect(util.errorDetail(new Error("the write ended", { cause: failed }))).toBe(`the write ended; cause: fetch failed; ${ofRefused}`);
		expect(util.errorDetail(new Error(`the server did not respond: ${failed.message}`, { cause: failed }))).toBe(`the server did not respond: fetch failed; ${ofRefused}`);
	});
});

describe("asError", () => {
	it("should pass an error", () => {
		expect(util.asError(new Error("a"))).toEqual(new Error("a"));
	});
	it("should pass a string", () => {
		expect(util.asError("a")).toEqual(new Error("a"));
	});
	it("should pass a number", () => {
		expect(util.asError(1)).toEqual(new Error("1"));
	});
	it("should pass a boolean", () => {
		expect(util.asError(true)).toEqual(new Error("true"));
	});
	it("should pass an object", () => {
		expect(util.asError({ a: 1 }).message).toEqual(String({ a: 1 }));
	});
	it("should pass an array", () => {
		expect(util.asError([1, 2]).message).toEqual(String([1, 2]));
	});
	it("should pass null", () => {
		expect(util.asError(null)).toEqual(new Error("null"));
	});
	it("should pass undefined", () => {
		expect(util.asError(undefined)).toEqual(new Error("undefined"));
	});
});

describe("optionOrError", () => {
	it("rejects an option that isn't listed", () => {
		expect(util.optionOrError("a", ["b"]).parseError).toBeDefined();
	});
	it("rejects undefined option", () => {
		expect(util.optionOrError(undefined as unknown as string, ["b"]).parseError).toBeDefined();
	});
	it("returns options", () => {
		expect(util.optionOrError("b", ["b"])).toEqual({ result: "b" });
	});
});

describe("intOrError", () => {
	it("returns the integer that digits alone state", () => {
		expect(util.intOrError("8100")).toEqual({ result: 8100 });
		expect(util.intAtLeastOrError("1", 1)).toEqual({ result: 1 });
	});
	it("returns an error for a text that a consumer's Number doesn't read as that integer", () => {
		for (const stated of ["", "+", "3+4", "-1", "1.5", "a"])
			for (const read of [util.intOrError(stated), util.intAtLeastOrError(stated, 0)]) expect(read.parseError, stated).toBeDefined();
	});
	it("returns an error for an integer less than the least", () => {
		expect(util.intAtLeastOrError("0", 1).parseError).toBeDefined();
	});
});

describe("boolOrError", () => {
	it("returns true", () => {
		expect(util.boolOrError("true")).toEqual({ result: true });
	});
	it("returns false", () => {
		expect(util.boolOrError("false")).toEqual({ result: false });
	});
	it("returns error", () => {
		expect(util.boolOrError("wtw").parseError).toBeDefined();
	});
});

describe("stringOrError", () => {
	it("returns value", () => {
		expect(util.stringOrError("a")).toEqual({ result: "a" });
	});
});

describe("jsonArtifact", () => {
	it("gives each artifact an id of its own", () => {
		const ids = [util.jsonArtifact({ foo: "bar" }), util.jsonArtifact({ foo: "bar" })].map((a) => a.id);
		expect(ids.every((id) => /^json-\d+$/.test(id))).toBe(true);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("produces valid artifact shape", () => {
		const artifact = util.jsonArtifact({ key: "value" });
		expect(artifact.kind).toBe("artifact");
		expect(artifact.artifactType).toBe("json");
		expect(artifact.mimetype).toBe("application/json");
		expect(artifact.json).toEqual({ key: "value" });
		expect(artifact.timestamp).toBeGreaterThan(0);
	});
});

describe("a command an option names", () => {
	it("reads a JSON array as an executable and its arguments, each kept whole", () => {
		expect(util.commandOrError('["/app/capture start.sh", "--out", "a file; rm -rf /"]')).toEqual({
			result: { executable: "/app/capture start.sh", args: ["--out", "a file; rm -rf /"] },
		});
	});

	it("refuses a command line, which a shell would split, and an empty array", () => {
		expect(util.commandOrError("/app/capture-start.sh --out file")).toHaveProperty("parseError");
		expect(util.commandOrError("[]")).toHaveProperty("parseError");
	});
});
