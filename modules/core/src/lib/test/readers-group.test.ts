import { describe, expect, it } from "vitest";
import { Access } from "../domains/access-levels.js";
import { readAction } from "../domains/actions.js";
import { listsReadersGroup } from "./readers-group.js";

const GROUP = { stepper: "reads-every-surface", allowedOption: "ALLOWED" };
const config = (allowed?: string, steppers = [GROUP.stepper]) => ({ steppers, moduleOptions: allowed === undefined ? {} : { [GROUP.allowedOption]: allowed } });
const OTHER = config(undefined, ["another"]);

describe("a suite's group that reads every surface", () => {
	it("is a config whose instance allows a caller without a proof nothing, or the read of unrestricted records alone", () => {
		for (const allowed of [undefined, readAction(Access.unrestricted)]) expect(listsReadersGroup([OTHER, config(allowed)], GROUP), String(allowed)).toBe(true);
	});

	it("isn't listed by a suite without its stepper, or whose instance allows such a caller every read or an action beside a read", () => {
		for (const configs of [[], [OTHER], [config(readAction(Access.confidential))], [config("*")], [config(`${readAction(Access.unrestricted)},Note:write`)]])
			expect(listsReadersGroup(configs, GROUP), JSON.stringify(configs)).toBe(false);
	});
});
