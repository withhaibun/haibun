import { it, expect, describe } from "vitest";

import { DEFAULT_DEST } from "@haibun/core/lib/domains/protocol.js";
import { BaseOptions, processBaseEnvToOptionsAndErrors } from "./base-options.js";

const defaultEnv = { DEST: DEFAULT_DEST };

describe("apply ENV", () => {
	it("creates env", () => {
		const res = BaseOptions.options.ENV.parse("a=1", defaultEnv);
		expect(res.parseError).not.toBeDefined();
		expect(res.env).toEqual({ ...defaultEnv, a: "1" });
	});
	it("refuses a variable that is already defined", () => {
		const p = { a: "1" };
		const res = BaseOptions.options.ENV.parse("a=1", p);
		expect(res.parseError).toBe("ENV a is already defined: define each variable once");
	});
	it("refuses a variable without a value", () => {
		expect(BaseOptions.options.ENV.parse("a", {}).parseError).toBe("ENV a doesn't have a value: write a=value");
	});
});

describe("the site key", () => {
	it("is read from HAIBUN_SITE_KEY", () => {
		expect(processBaseEnvToOptionsAndErrors({ HAIBUN_SITE_KEY: "did:web:127.0.0.1%3A8411" }, { steppers: [] }).options.SITE_KEY).toBe("did:web:127.0.0.1%3A8411");
	});
});

describe("the variables a run's features read", () => {
	it("are the bare names of the .env files it read, which the config's env block and an ENV option hold over", () => {
		const specl = { steppers: [], env: { NC_USER: "from-config" } };
		expect(processBaseEnvToOptionsAndErrors({}, specl, { NC_URL: "https://cloud.test", NC_USER: "from-file", NC_PASS: "secret" }).options.envVariables).toMatchObject({
			NC_URL: "https://cloud.test",
			NC_USER: "from-config",
			NC_PASS: "secret",
		});
		expect(processBaseEnvToOptionsAndErrors({ HAIBUN_ENV: "NC_PASS=from-option" }, { steppers: [] }, { NC_PASS: "from-file" }).options.envVariables).toMatchObject({
			NC_PASS: "from-option",
		});
	});

	it("leave out the HAIBUN_ prefixed names a .env file states, which reach a module option instead", () => {
		const origins = "https://cloud.test";
		const { options, moduleOptions } = processBaseEnvToOptionsAndErrors(
			{ HAIBUN_O_WEBSERVERSTEPPER_ORIGINS: origins },
			{ steppers: [] },
			{ HAIBUN_O_WEBSERVERSTEPPER_ORIGINS: origins, NC_USER: "tester" },
		);
		expect(options.envVariables).toMatchObject({ NC_USER: "tester" });
		expect(Object.keys(options.envVariables ?? {})).not.toContain("HAIBUN_O_WEBSERVERSTEPPER_ORIGINS");
		expect(moduleOptions.HAIBUN_O_WEBSERVERSTEPPER_ORIGINS).toBe(origins);
	});

	it("are unstated for a bare name the shell holds and no .env file or config states", () => {
		expect(processBaseEnvToOptionsAndErrors({ NC_PASS: "from-shell" }, { steppers: [] }).options.envVariables).toEqual({});
	});
});
