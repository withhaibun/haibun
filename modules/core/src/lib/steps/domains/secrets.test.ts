import { describe, expect, it } from "vitest";
import { isSecretName } from "./secrets.js";

describe("the name of a secret", () => {
	it.each(["password", "dbpassword", "SPOPG_READER_PASSWORD", "passwd", "ORIGINAL_URL_SECRET", "secretNumber", "NC_PASS", "nc_pass", "PASS", "DB_PWD"])(
		"is %s, which holds the word",
		(name) => {
			expect(isSecretName(name)).toBe(true);
		},
	);

	it.each(["token", "accessToken", "access_token", "RPC_ACCESS_TOKEN", "vpToken", "issued.accessToken", "test token"])("is %s, whose last word is token", (name) => {
		expect(isSecretName(name)).toBe(true);
	});

	it.each(["apiKey", "api_key", "OPENAI_API_KEY", "openaiAPIKey", "APIKEY", "ISSUER_PRIVATE_KEY", "accessKey", "signing key"])(
		"is %s, whose last word is a key that signs or gives access",
		(name) => {
			expect(isSecretName(name)).toBe(true);
		},
	);

	it.each([
		"OWNER_KEYS",
		"SITE_KEY",
		"publicKey",
		"KEY_DIRECTORY",
		"TURN_MAX_TOKENS",
		"token response",
		"token.expiresIn",
		"CREDENTIALSSTEPPER_ENDPOINTS",
		"firstPass",
		"PWD",
		"OLDPWD",
		"compass",
		"monkey",
	])("isn't %s, which states another value", (name) => {
		expect(isSecretName(name)).toBe(false);
	});
});
