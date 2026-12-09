import { describe, expect, it } from "vitest";
import { addressesServer, admitsHost, isLoopback } from "./web-server.js";

const SERVER = { origins: ["https://service.example"], port: 8350 };

describe("addressesServer", () => {
	it.each([
		["one of the origins the server is reached at", "https://service.example/vp-response", true],
		["localhost at the server's port", "http://localhost:8350/token", true],
		["an IPv4 loopback address at the server's port", "http://127.0.0.1:8350/credential", true],
		["the IPv6 loopback address at the server's port", "http://[::1]:8350/vp-response", true],
		["a loopback address at another port", "http://localhost:8351/token", false],
		["a loopback address that omits its port", "http://localhost/token", false],
		["another host at the server's port", "http://issuer.example:8350/token", false],
		["another origin of the same host name", "http://service.example/vp-response", false],
		["text that isn't a URL", "not a url", false],
	])("%s, %s, addresses it: %s", (_case, url, addressed) => {
		expect(addressesServer(url, SERVER)).toBe(addressed);
	});
});

describe("admitsHost", () => {
	it.each([
		["a named origin's host, from another machine", "service.example", false, true],
		["a loopback name, from this machine", "localhost:8350", true, true],
		["a loopback name, from another machine that names it", "localhost:8350", false, false],
		["a name that rebinds to this machine, from this machine", "rebound.example", true, false],
	])("in development, a request addressed to %s is served: %s", (_, host, fromThisMachine, served) => {
		expect(admitsHost(SERVER.origins, host, fromThisMachine)).toBe(served);
	});
	it("reads a peer's IPv4 loopback address mapped into IPv6 as loopback, and no other mapped address", () => {
		expect([isLoopback("::ffff:127.0.0.1"), isLoopback("::ffff:192.168.1.5")]).toEqual([true, false]);
	});
});
