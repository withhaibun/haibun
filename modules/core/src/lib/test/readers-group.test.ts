import { describe, expect, it } from "vitest";
import { listsReadersGroup } from "./readers-group.js";

const GROUP = { stepper: "reads-every-surface", everyCaller: "lets-every-caller-act" };

describe("a suite's group that reads every surface", () => {
	it("is a config that loads its stepper, and whose instance lets a caller without a proof do no more than a visitor", () => {
		expect(listsReadersGroup([{ steppers: ["another"] }, { steppers: [GROUP.stepper] }], GROUP)).toBe(true);
		for (const configs of [[], [{ steppers: ["another"] }], [{ steppers: [GROUP.stepper, GROUP.everyCaller] }]])
			expect(listsReadersGroup(configs, GROUP), JSON.stringify(configs)).toBe(false);
	});
});
