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
