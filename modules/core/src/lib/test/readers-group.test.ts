import { describe, expect, it } from "vitest";
import { listsReadersGroup } from "./readers-group.js";

const GROUP = { stepper: "reads-every-surface", allowedOption: "ALLOWED" };
const config = (allowed?: string, steppers = [GROUP.stepper]) => ({ steppers, moduleOptions: allowed === undefined ? {} : { [GROUP.allowedOption]: allowed } });
const OTHER = config(undefined, ["another"]);

describe("a suite's group that reads every surface", () => {
	it("is a config whose instance allows a caller without a proof nothing, or a read below private alone", () => {
		for (const allowed of [undefined, "Read:public", "Read:opened"]) expect(listsReadersGroup([OTHER, config(allowed)], GROUP), String(allowed)).toBe(true);
	});

	it("isn't listed by a suite without its stepper, or whose instance allows such a caller every read or an action beside a read", () => {
		for (const configs of [[], [OTHER], [config("Read:private")], [config("*")], [config("Read:public,Note:write")]])
			expect(listsReadersGroup(configs, GROUP), JSON.stringify(configs)).toBe(false);
	});
});
