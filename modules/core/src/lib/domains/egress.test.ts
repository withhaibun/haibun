import { describe, expect, it } from "vitest";
import { admits, connectionOf, DESTINATION_KIND, destinationText, endpointAt, HTTPS_PORT, partyAt, storeAt } from "./egress.js";

describe("the destination a connection leaves for", () => {
	it("reads the host and port an address states, and the port of its scheme where it doesn't state one", () => {
		expect(connectionOf("http://Example.com:8080/path")).toEqual({ host: "example.com", port: 8080 });
		expect(connectionOf("https://example.com/")).toEqual({ host: "example.com", port: HTTPS_PORT });
		expect(connectionOf("http://[::1]:9000/")).toEqual({ host: "::1", port: 9000 });
		expect(storeAt("postgres://reader:secret@db.internal/graph")).toEqual({ kind: DESTINATION_KIND.store, host: "db.internal", port: 5432 });
	});

	it("refuses an address that doesn't state a port under a scheme without one, naming the address", () => {
		expect(() => connectionOf("imap://mail.example.com/")).toThrow(/imap:\/\/mail\.example\.com\/ doesn't state a port, and its scheme isn't one of http:/);
	});

	it("admits a connection to its host and port alone", () => {
		const destination = partyAt("https://peer.example/status");
		expect(admits(destination, { host: "PEER.example", port: HTTPS_PORT })).toBe(true);
		expect(admits(destination, { host: "peer.example", port: 8443 })).toBe(false);
		expect(admits(destination, { host: "other.example", port: HTTPS_PORT })).toBe(false);
	});

	it("names an endpoint by the option that states it", () => {
		expect(destinationText(endpointAt("http://localhost:11434", "HAIBUN_O_LLMSTEPPER_OPENAI_BASE_URL"))).toBe("endpoint localhost:11434 (HAIBUN_O_LLMSTEPPER_OPENAI_BASE_URL)");
	});
});
