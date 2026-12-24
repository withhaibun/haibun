import { describe, it, expect, vi } from "vitest";

import * as util from "../domains/util.js";
import { checkModuleIsClass } from "../adapters/module-loader.js";
import { HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS, getCreateSteppers } from "../test/lib.js";
import TestSteps from "../test/TestSteps.js";
import TestStepsWithOptions from "../test/TestStepsWithOptions.js";
import { OK } from "../domains/protocol.js";
import { IHasOptions, StepperKinds } from "../steps/domains/stepper.js";
import { AStepper } from "../steps/domains/stepper.js";
import { constructorName } from "../domains/constructor-name.js";
import { itemAt } from "../domains/item-at.js";
import { TEST_STEP } from "../test/test-step.js";
import { declareSteps } from "../steps/domains/stepper.js";

describe("findStepperFromOptions", () => {
	const TestOptionsStepper = class TestOptionsStepper extends AStepper implements IHasOptions {
		description = "A stepper with options A and B.";
		options = { A: { desc: "A exists", parse: (input: string) => util.stringOrError(input) }, B: { desc: "B exists", parse: (input: string) => util.stringOrError(input) } };
		steps = declareSteps({ test: { description: TEST_STEP, exact: "have a stepper option", action: async () => await Promise.resolve(OK) } });
	};

	it("finds from single option", async () => {
		const ts = new TestOptionsStepper();
		const steppers = await getCreateSteppers([], [TestOptionsStepper]);
		const options = { [util.getStepperOptionName(ts, "A")]: "TestOptionsStepper" };
		const s = util.findStepperFromOption(steppers, ts, options, "A");
		expect(s).toBeDefined();
	});
	it("finds from last multiple options", async () => {
		const ts = new TestOptionsStepper();
		const steppers = await getCreateSteppers([], [TestOptionsStepper]);
		const options = { [util.getStepperOptionName(ts, "B")]: "TestOptionsStepper" };
		const s = await util.findStepperFromOption(steppers, ts, options, "A", "B");
		expect(s).toBeDefined();
	});
	it("finds from first multiple options", async () => {
		const ts = new TestOptionsStepper();
		const steppers = await getCreateSteppers([], [TestSteps, TestOptionsStepper]);
		const options = { [util.getStepperOptionName(ts, "optionA")]: "TestSteps", [util.getStepperOptionName(ts, "B")]: "TestOptionsStepper" };
		const s = util.findStepperFromOption(steppers, ts, options, "optionA", "optionB");
		expect(s).toBeDefined();
		expect(constructorName(<AStepper>s)).toBe("TestSteps");
	});
	it("throws for not found stepper", async () => {
		const ts = itemAt(util.createSteppers([TestOptionsStepper]), 0);
		const steppers = await getCreateSteppers([], [TestOptionsStepper]);
		const options = {};
		expect(() => util.findStepperFromOption(steppers, ts, options, "S")).toThrow;
	});
});

describe("findStepperFromOptionOrKind", () => {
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
		options = { [StepperKinds.STORAGE]: { desc: "Storage stepper to use", parse: (input: string) => util.stringOrError(input) } };
		steps = declareSteps({ test: { description: TEST_STEP, exact: "consumer step", action: async () => await Promise.resolve(OK) } });
	};

	it("finds single stepper by kind when an option isn't specified", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, ConsumerStepper]);
		const moduleOptions = {};

		const found = util.findStepperFromOptionOrKind(steppers, consumer, moduleOptions, StepperKinds.STORAGE);

		expect(found).toBeDefined();
		expect(constructorName(<AStepper>found)).toBe("StorageStepper");
	});

	it("finds stepper by option when specified", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, AlternativeStorageStepper, ConsumerStepper]);
		const moduleOptions = { [util.getStepperOptionName(consumer, StepperKinds.STORAGE)]: "AlternativeStorageStepper" };

		const found = util.findStepperFromOptionOrKind(steppers, consumer, moduleOptions, StepperKinds.STORAGE);

		expect(found).toBeDefined();
		expect(constructorName(<AStepper>found)).toBe("AlternativeStorageStepper");
	});

	it("throws when multiple steppers of kind exist and an option isn't specified", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [StorageStepper, AlternativeStorageStepper, ConsumerStepper]);
		const moduleOptions = {};

		expect(() => util.findStepperFromOptionOrKind(steppers, consumer, moduleOptions, StepperKinds.STORAGE)).toThrow(
			util.multipleKindRefusal(StepperKinds.STORAGE, ["StorageStepper", "AlternativeStorageStepper"], util.getStepperOptionName(consumer, StepperKinds.STORAGE)),
		);
	});

	it("throws when a stepper of kind doesn't exist", async () => {
		const consumer = new ConsumerStepper();
		const steppers = await getCreateSteppers([], [ConsumerStepper]); // Doesn't include a storage stepper
		const moduleOptions = {};

		expect(() => util.findStepperFromOptionOrKind(steppers, consumer, moduleOptions, StepperKinds.STORAGE)).toThrow(
			util.kindNotLoadedRefusal(util.stepperOptionNotFoundError(consumer, [StepperKinds.STORAGE], moduleOptions), StepperKinds.STORAGE),
		);
	});
});

describe("verifyRequiredOptions", () => {
	class TestOptionsStepperWithRequired extends AStepper implements IHasOptions {
		description = "A stepper with a required option and its alternative source.";
		options = {
			A: { required: true, altSource: "B", desc: "A is an option", parse: (input: string) => util.stringOrError(input) },
			B: { desc: "B is an altsource", parse: (input: string) => util.stringOrError(input) },
		};
		steps = declareSteps({ test: { description: TEST_STEP, exact: "have a stepper option", action: async () => await Promise.resolve(OK) } });
	}
	it("has option", () => {
		const toswq = new TestOptionsStepperWithRequired();
		const options = { [util.getStepperOptionName(toswq, "A")]: "TestSteps" };
		expect(() => util.verifyRequiredOptions([TestOptionsStepperWithRequired], options)).not.toThrow();
	});
	it("throws for missing option", () => {
		expect(() => util.verifyRequiredOptions([TestOptionsStepperWithRequired], {})).toThrow();
	});
	it("uses altSource", () => {
		const options = { [util.getStepperOptionName(new TestOptionsStepperWithRequired(), "B")]: "TestSteps" };
		expect(() => util.verifyRequiredOptions([TestOptionsStepperWithRequired], options)).not.toThrow();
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
			options = { KEY: { desc: "a key", parse: (result: string) => ({ result }) }, PORT: { desc: "a port", parse: () => ({ parseError: "not a port" }) } };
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
