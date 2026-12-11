/** The JSON schema a config's `$schema` names is the schema of SpeclSchema, which the package holds beside its build. */
import { describe, expect, it } from "vitest";
import { SpeclSchema } from "./actuality.js";

describe("the config's JSON schema", () => {
	it("is SpeclSchema's, so an editor checks a config as a run reads it", async () => {
		const schema = `${JSON.stringify(SpeclSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}`;
		await expect(schema).toMatchFileSnapshot("../../../../haibun-core-specl.schema.json");
	});

	it("takes a host a run reaches by its bare name alone, since a shape the grant can't read is a shape that grants every host", () => {
		const named = (hosts: string[]) => SpeclSchema.safeParse({ steppers: [], readsHosts: hosts }).success;
		expect(named(["nextcloud.example", "127.0.0.1", "[::1]"])).toBe(true);
		expect(named(["https://nextcloud.example"]), "a scheme is not a host").toBe(false);
		expect(named(["nextcloud.example:443"]), "a port is not a host").toBe(false);
		expect(named(["*.example"]), "a wildcard is not a host").toBe(false);
		expect(named(["localhost"]), "a lone name is a host, the one a run reaches beside itself").toBe(true);
		expect(named([""]), "nothing is not a host").toBe(false);
	});
});
