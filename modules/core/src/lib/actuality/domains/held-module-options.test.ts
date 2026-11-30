import { describe, expect, it } from "vitest";
import { holdPortOffset, movedPort, holdShellEnvironment, shellEnvironment, holdEnvironment, heldEnvironment } from "./held-module-options.js";

describe("a port a feature states", () => {
	it("moves by the PORT_OFFSET the process holds, and stays as stated where the process doesn't hold one", () => {
		expect(movedPort(8301)).toBe(8301);
		holdPortOffset(4000);
		expect(movedPort(8301)).toBe(12301);
		holdPortOffset(0);
	});
});

describe("the environment the shell gave the process", () => {
	it("is the one the command line holds, apart from what a config adds to the environment", () => {
		holdShellEnvironment({ SHELL_ONLY: "from the shell" });
		holdEnvironment({ SHELL_ONLY: "from the shell", FROM_CONFIG: "from the config" });
		expect(shellEnvironment()).toEqual({ SHELL_ONLY: "from the shell" });
		expect(heldEnvironment().FROM_CONFIG).toBe("from the config");
	});
});
