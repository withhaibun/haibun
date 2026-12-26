import { describe, expect, it } from "vitest";
import { dotenvRedactions } from "./dotenv-redactions.js";

describe("dotenv redactions", () => {
	it("collects secret credentials and non-loopback deployment addresses while preserving loopback and plain flags", () => {
		const redactions = dotenvRedactions({
			NC_URL: "https://remote.example",
			NC_PASS: "top-secret-pw",
			API_TOKEN: "tok-123",
			OWNER_KEYS: "did:key:abc",
			HAIBUN_O_WEBSERVERSTEPPER_ORIGINS: "http://127.0.0.1:8727,http://192.168.0.200:8188,https://remote.example,http://localhost:3000,http://[::1]:4000",
			HAIBUN_O_LLMSTEPPER_MODEL: "gpt-4",
			EMPTY_VAL: "   ",
		});

		expect(redactions).toContain("top-secret-pw");
		expect(redactions).toContain("tok-123");
		expect(redactions).toContain("https://remote.example");
		expect(redactions).toContain("remote.example");
		expect(redactions).toContain("http://192.168.0.200:8188");
		expect(redactions).toContain("192.168.0.200");

		expect(redactions).not.toContain("http://127.0.0.1:8727");
		expect(redactions).not.toContain("127.0.0.1");
		expect(redactions).not.toContain("http://localhost:3000");
		expect(redactions).not.toContain("localhost");
		expect(redactions).not.toContain("http://[::1]:4000");
		expect(redactions).not.toContain("gpt-4");
		expect(redactions, "an owner's did:key is public").not.toContain("did:key:abc");
	});
});
