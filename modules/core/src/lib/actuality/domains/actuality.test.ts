/** The JSON schema a config's `$schema` names is the schema of SpeclSchema, which the package holds beside its build. */
import { describe, expect, it } from "vitest";
import { SpeclSchema } from "./actuality.js";

describe("the config's JSON schema", () => {
	it("is SpeclSchema's, so an editor checks a config as a run reads it", async () => {
		const schema = `${JSON.stringify(SpeclSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}`;
		await expect(schema).toMatchFileSnapshot("../../../../haibun-core-specl.schema.json");
	});

	it("takes the hosts a run reaches by the grammar Node's scoped --allow-net states, and refuses what that grammar refuses", () => {
		const named = (hosts: string[]) => SpeclSchema.safeParse({ steppers: [], readsHosts: hosts }).success;
		expect(named(["nextcloud.example", "127.0.0.1", "[::1]", "10.0.0.0/8", "*.zooid.org", "nextcloud.example:8443"])).toBe(true);
		expect(named(["localhost"]), "a lone name is a host, the one a run reaches beside itself").toBe(true);
		expect(named(["https://nextcloud.example"]), "a scheme is not a host").toBe(false);
		expect(named(["nextcloud.example/path"]), "a path is not a host").toBe(false);
		expect(named(["nextcloud.example:0"]), "a port of nothing is no port").toBe(false);
		expect(named(["2001:db8::1"]), "an IPv6 address is bracketed").toBe(false);
		expect(named(["*example.com"]), "a wildcard is a label of its own").toBe(false);
		expect(named([""]), "nothing is not a host").toBe(false);
	});
});
