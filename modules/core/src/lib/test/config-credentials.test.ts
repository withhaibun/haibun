import { describe, expect, it } from "vitest";
import { statedCredentials } from "./config-credentials.js";

describe("a credential a config states", () => {
	it("finds a value under a secret's name, at any depth, by its path", () => {
		const config = {
			moduleOptions: { HAIBUN_O_NEXTCLOUD_APP_PASSWORD: "abc-123", HAIBUN_O_CREDENTIALSSTEPPER_ENDPOINTS: "true" },
			accounts: [{ name: "example", password: "hunter2" }],
			clientSecret: 42,
		};
		expect(statedCredentials(config)).toEqual(["moduleOptions.HAIBUN_O_NEXTCLOUD_APP_PASSWORD", "accounts.0.password", "clientSecret"]);
	});

	it("holds a secret's name with an empty value, which the environment sets", () => {
		expect(statedCredentials({ moduleOptions: { HAIBUN_O_NEXTCLOUD_APP_PASSWORD: "" }, secrets: { token: "" } })).toEqual([]);
	});
});
