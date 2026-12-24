/** The commands of a narrated capture run with the environment the shell gave this process, so what a launcher handed this process alone doesn't reach them. */
import { afterEach, expect, it, vi } from "vitest";
import { holdShellEnvironment } from "../../lib/actuality/domains/held-module-options.js";
import { speech } from "./speech.js";

const SHELL = { ...process.env };
afterEach(() => {
	vi.unstubAllEnvs();
	holdShellEnvironment(SHELL);
});

it("runs a command without a variable this process holds and its shell didn't give it", () => {
	holdShellEnvironment({ ...SHELL, FROM_THE_SHELL: "true" });
	vi.stubEnv("FROM_A_LAUNCHER", "true");
	const command = { executable: process.execPath, args: ["-p", "[process.env.FROM_THE_SHELL, process.env.FROM_A_LAUNCHER].join()"] };
	expect(speech.exec(command, true)).toBe("true,");
});
