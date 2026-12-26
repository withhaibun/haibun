import { describe, expect, it } from "vitest";
import { LOOPBACK_HOSTS, namesHost, readHost, readHostEntry } from "./read-hosts.js";

/** Whether one entry holds the host `host`, reached at `port` where the case states one. */
const held = (entry: string, host: string, port?: number): boolean => namesHost([entry], host, port);

describe("the grammar of a host a config names", () => {
	it("holds the host it names, by any port, whatever the case or the trailing dot", () => {
		expect(held("nextcloud.example", "nextcloud.example", 443)).toBe(true);
		expect(held("nextcloud.example", "NextCloud.Example")).toBe(true);
		expect(held("nextcloud.example", "nextcloud.example.", 8443)).toBe(true);
		expect(held("localhost", "localhost")).toBe(true);
		expect(held("nextcloud.example", "other.example", 443), "a name entry holds no other name").toBe(false);
		expect(held("nextcloud.example", "next.example"), "a name entry holds no part of its name").toBe(false);
	});

	it("holds only the port an entry states, and every port one doesn't", () => {
		expect(held("nextcloud.example:443", "nextcloud.example", 443)).toBe(true);
		expect(held("nextcloud.example:443", "nextcloud.example", 8080), "the entry states one port").toBe(false);
		expect(held("nextcloud.example:443", "nextcloud.example"), "a lookup states no port, so the host alone is held").toBe(true);
		expect(readHostEntry("nextcloud.example:443")).toEqual({ kind: "host", host: "nextcloud.example", port: 443 });
	});

	it("holds an address, with an IPv6 address in brackets, and reads a mapped one as its IPv4", () => {
		expect(held("192.0.2.1", "192.0.2.1")).toBe(true);
		expect(held("192.0.2.1", "192.0.2.2"), "an address entry holds no other address").toBe(false);
		expect(held("[2001:db8::1]", "2001:db8::1")).toBe(true);
		expect(held("[2001:db8::1]", "[2001:DB8::1]", 8080)).toBe(true);
		expect(held("[2001:db8::1]", "2001:db8::2")).toBe(false);
		expect(held("[::ffff:192.0.2.1]", "192.0.2.1"), "an IPv4-mapped address is the IPv4 address it is").toBe(true);
		expect(held("::ffff:192.0.2.1", "192.0.2.1"), "an entry states an IPv6 address in brackets").toBe(false);
		expect(held("[2001:db8::1]", "nextcloud.example"), "an address entry holds no name").toBe(false);
		expect(held("nextcloud.example", "192.0.2.1"), "a name entry holds no address").toBe(false);
	});

	it("reads a zone from an IPv6 address alone, so a name that holds a percent sign isn't read as the name before it", () => {
		expect(namesHost(["[fe80::1]"], "fe80::1%eth0")).toBe(true);
		for (const name of ["localhost%.attacker.example", "localhost%a:b"]) expect(namesHost(LOOPBACK_HOSTS, name), name).toBe(false);
	});

	it("holds every address of a CIDR range, and none outside it", () => {
		expect(held("10.0.0.0/8", "10.42.7.9")).toBe(true);
		expect(held("10.0.0.0/8", "10.0.0.0")).toBe(true);
		expect(held("10.0.0.0/8", "11.0.0.1"), "the range holds 10/8 alone").toBe(false);
		expect(held("192.168.1.0/24:443", "192.168.1.200", 443)).toBe(true);
		expect(held("192.168.1.0/24:443", "192.168.1.200", 80), "the range states one port").toBe(false);
		expect(held("[2001:db8::/32]", "2001:db8:99::7")).toBe(true);
		expect(held("[2001:db8::/32]", "2001:db9::1")).toBe(false);
		expect(held("[2001:db8::1/32]", "2001:db8::77"), "a range holds its prefix whatever its host bits state").toBe(true);
	});

	it("holds a name below a wildcard's apex at any depth, and not the apex itself", () => {
		expect(held("*.example.com", "api.example.com")).toBe(true);
		expect(held("*.example.com.", "api.example.com"), "a wildcard's trailing dot means nothing").toBe(true);
		expect(readHostEntry("*.example.com.")).toEqual({ kind: "wildcard", apex: "example.com" });
		expect(held("*.example.com", "a.b.c.example.com"), "a wildcard holds at any depth (RFC 4592)").toBe(true);
		expect(held("*.example.com", "example.com"), "a wildcard holds no apex").toBe(false);
		expect(held("*.example.com", "api.example.com.evil.test"), "a wildcard holds no name that only ends like its apex").toBe(false);
		expect(held("*.example.com:443", "api.example.com", 443)).toBe(true);
		expect(held("*.example.com", "other.test")).toBe(false);
	});

	it("reads the entries it holds as the grammar's five shapes, and refuses the shapes it isn't", () => {
		expect(readHostEntry("*.example.com")).toEqual({ kind: "wildcard", apex: "example.com" });
		expect(readHostEntry("10.0.0.0/8")).toMatchObject({ kind: "network", width: 32, bits: 8 });
		expect(readHostEntry("[2001:db8::1]")).toMatchObject({ kind: "network", width: 128, bits: 128 });
		expect(readHost("127.0.0.1")).toBe("127.0.0.1");
		for (const notAnEntry of [
			"",
			"  ",
			"https://nextcloud.example",
			"nextcloud.example/path",
			"nextcloud.example:",
			"nextcloud.example:0",
			"nextcloud.example:70000",
			"*example.com",
			"*.",
			"10.0.0.0/33",
			"10.0.0.256",
			"2001:db8::1",
			"1:2:3:4:5:6:7:8:9",
			"[1::2::3]",
			"[12345::]",
			"-nextcloud.example",
		])
			expect(readHostEntry(notAnEntry), `${notAnEntry} isn't an entry of the grammar`).toBeUndefined();
	});

	it("reads an entry that doesn't parse as holding nothing, since a check can't guess a host from it", () => {
		expect(namesHost(["not a host", "10.0.0.0/8"], "10.1.2.3")).toBe(true);
		expect(namesHost(["not a host"], "10.1.2.3")).toBe(false);
	});

	it("holds this machine's loopback, which a run reaches for the instance and store of its own", () => {
		expect(namesHost(LOOPBACK_HOSTS, "localhost", 8727)).toBe(true);
		expect(namesHost(LOOPBACK_HOSTS, "127.0.0.1")).toBe(true);
		expect(namesHost(LOOPBACK_HOSTS, "127.4.5.6"), "the whole loopback range is this machine").toBe(true);
		expect(namesHost(LOOPBACK_HOSTS, "::1")).toBe(true);
		expect(namesHost(LOOPBACK_HOSTS, "reader.localhost", 8727), "a name below localhost is this machine").toBe(true);
		expect(namesHost(LOOPBACK_HOSTS, "localhost.example.com")).toBe(false);
		expect(namesHost(LOOPBACK_HOSTS, "192.168.4.20"), "another machine on the network isn't this one").toBe(false);
		expect(namesHost(LOOPBACK_HOSTS, "c2.zooid.org")).toBe(false);
	});
});
