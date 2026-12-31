import { it, expect, describe } from "vitest";

import { DEFAULT_DEST } from "./protocol.js";
import { READ_HOST_GRAMMAR } from "./read-hosts.js";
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

describe("the variables a config declares", () => {
	it("take the environment's value over the config's, and no variable that the config doesn't declare is read", () => {
		const read = processBaseEnvToOptionsAndErrors(
			{ SPEECH_ENDPOINT: "http://speech.example", UNDECLARED: "x" },
			{ steppers: [], env: { SPEECH_ENDPOINT: "", PICTURES: "http://pictures.example" } },
		);
		expect(read.options.envVariables).toEqual({ SPEECH_ENDPOINT: "http://speech.example", PICTURES: "http://pictures.example" });
	});
});

describe("the hosts the operator runs", () => {
	it("are those OPERATOR_HOSTS states, in the environment over the config's options, and none where neither states it", () => {
		const stated = (env: Record<string, string>, options?: Record<string, string>) => processBaseEnvToOptionsAndErrors(env, { steppers: [], options }).options.OPERATOR_HOSTS;
		expect(stated({})).toBeUndefined();
		expect(stated({}, { OPERATOR_HOSTS: "localhost:8188, 127.0.0.1:8301" })).toEqual(["localhost:8188", "127.0.0.1:8301"]);
		expect(stated({ HAIBUN_OPERATOR_HOSTS: "speech.example" }, { OPERATOR_HOSTS: "localhost:8188" })).toEqual(["speech.example"]);
	});
	it("refuses an entry that isn't a host, such as an address", () => {
		expect(() => processBaseEnvToOptionsAndErrors({ HAIBUN_OPERATOR_HOSTS: "http://127.0.0.1:8301" }, { steppers: [] })).toThrow(READ_HOST_GRAMMAR);
	});
});
