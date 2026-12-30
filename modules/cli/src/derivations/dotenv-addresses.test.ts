import { describe, expect, it } from "vitest";
import { dotenvAddresses } from "./dotenv-addresses.js";

describe("the addresses of a .env file", () => {
	it("are those of other hosts, and neither loopback ones nor plain values", () => {
		const addresses = dotenvAddresses({
			NC_URL: "https://remote.example",
			HAIBUN_O_WEBSERVERSTEPPER_ORIGINS: "http://127.0.0.1:8727,http://192.168.0.200:8188,https://remote.example,http://localhost:3000,http://[::1]:4000",
			HAIBUN_O_LLMSTEPPER_MODEL: "gpt-4",
			EMPTY_VAL: "   ",
			HAIBUN_READS_HOSTS: "mail.example:993, 127.0.0.1, *.corp.example, [2001:db8::7]:443, [2001:db8::8]",
			HAIBUN_OPERATOR_HOSTS: "speech.example:8301, localhost:8188",
		});

		expect(addresses).toContain("https://remote.example");
		expect(addresses).toContain("remote.example");
		expect(addresses).toContain("http://192.168.0.200:8188");
		expect(addresses).toContain("192.168.0.200");

		expect(addresses, "each host that READS_HOSTS states, as a connection to it is written, and the name that a wildcard's hosts end with").toEqual(
			expect.arrayContaining(["mail.example", "corp.example", "2001:db8::7", "2001:db8::8"]),
		);
		expect(addresses, "and each host that OPERATOR_HOSTS states").toContain("speech.example");

		expect(addresses).not.toContain("http://127.0.0.1:8727");
		expect(addresses).not.toContain("127.0.0.1");
		expect(addresses).not.toContain("http://localhost:3000");
		expect(addresses).not.toContain("localhost");
		expect(addresses).not.toContain("http://[::1]:4000");
		expect(addresses).not.toContain("gpt-4");
	});
});
