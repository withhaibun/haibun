import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { describe, expect, it } from "vitest";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { intOrError } from "@haibun/core/lib/domains/util.js";
import { declaredPorts, offsetPorts, opensAPort, optionNotAPortRefusal } from "./listening-ports.js";

/** A stepper with a port it opens unset, a port it doesn't open unset, and an option that isn't a port. */
class ListeningStepper extends AStepper {
	description = "opens ports";
	options = {
		PORT: { base: OPTION_CATEGORY.run, desc: "its port", port: { unset: 8100 }, parse: (input: string) => intOrError(input) },
		PEER_PORT: { base: OPTION_CATEGORY.run, desc: "a peer's port", port: {}, parse: (input: string) => intOrError(input) },
		LIMIT: { base: OPTION_CATEGORY.run, desc: "not a port", parse: (input: string) => intOrError(input) },
	};
	steps = declareSteps({});
}

/** A stepper that opens no port: an option it reads, and none declared as a port. */
class SilentStepper extends AStepper {
	description = "opens no port";
	options = { LIMIT: { base: OPTION_CATEGORY.run, desc: "not a port", parse: (input: string) => intOrError(input) } };
	steps = declareSteps({});
}

const declared = declaredPorts([ListeningStepper]);

describe("the ports a run's steppers open", () => {
	it("are the options a stepper declares as a port, with the port it opens unset", () => {
		expect(declared).toEqual([
			{ option: "HAIBUN_O_LISTENINGSTEPPER_PORT", unset: 8100 },
			{ option: "HAIBUN_O_LISTENINGSTEPPER_PEER_PORT", unset: undefined },
		]);
	});

	it("move by an offset, a stated port and the port a stepper opens unset, and leave other options as they are", () => {
		expect(offsetPorts({ HAIBUN_O_LISTENINGSTEPPER_PEER_PORT: "8200", HAIBUN_O_LISTENINGSTEPPER_LIMIT: "5" }, declared, 4000)).toEqual({
			HAIBUN_O_LISTENINGSTEPPER_PORT: "12100",
			HAIBUN_O_LISTENINGSTEPPER_PEER_PORT: "12200",
			HAIBUN_O_LISTENINGSTEPPER_LIMIT: "5",
		});
		expect(offsetPorts({}, declared, 4000), "a port that isn't opened unset stays unset").toEqual({ HAIBUN_O_LISTENINGSTEPPER_PORT: "12100" });
	});

	it("refuses a port option that doesn't state a port", () => {
		expect(() => offsetPorts({ HAIBUN_O_LISTENINGSTEPPER_PORT: "self" }, declared, 4000)).toThrow(optionNotAPortRefusal("HAIBUN_O_LISTENINGSTEPPER_PORT", "self"));
	});

	it("mark an actuality that states one as serving, and leave one that states none unserved", () => {
		expect(opensAPort([ListeningStepper]), "a stepper that declares a port opens one, whether its option is set or not").toBe(true);
		expect(opensAPort([SilentStepper]), "a stepper that declares no port opens none").toBe(false);
		expect(opensAPort([]), "a run that loads no stepper serves nothing").toBe(false);
	});
});
