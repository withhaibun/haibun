import { describe, expect, it } from "vitest";
import { Access, type AccessLevel } from "../../domains/resources.js";
import { ACCESS_KIND, ACCESS_SCOPE, type TAccessEntry } from "../domains/access-ring.js";
import { AccessRing } from "./access-ring.js";

const entry = (kind: "read" | "write", id: string, at: number, accessLevel: AccessLevel = Access.private): TAccessEntry => ({ kind, label: "Note", id, accessLevel, at });

describe("AccessRing", () => {
	it("returns newest entries first and wraps cleanly past capacity", () => {
		const ring = new AccessRing(3);
		ring.record(entry(ACCESS_KIND.write, "n-1", 100));
		ring.record(entry(ACCESS_KIND.read, "n-2", 200));
		ring.record(entry(ACCESS_KIND.write, "n-3", 300));
		ring.record(entry(ACCESS_KIND.read, "n-4", 400));

		const all = ring.recent({ limit: 10, scope: ACCESS_SCOPE.both, seeing: [Access.private] });
		expect(all.map((e) => e.id)).toEqual(["n-4", "n-3", "n-2"]);
		expect(ring.recent({ limit: 2, scope: ACCESS_SCOPE.both, seeing: [Access.private] }).map((e) => e.id)).toEqual(["n-4", "n-3"]);
	});

	it("counts each level's accesses apart, so a public reader reads nothing of how many private ones there are", () => {
		const ring = new AccessRing(5);
		for (const [id, level] of [
			["pub-1", Access.public],
			["priv", Access.private],
			["pub-2", Access.public],
		] as const)
			ring.record(entry(ACCESS_KIND.read, id, 100, level));
		expect(ring.recent({ limit: 5, scope: ACCESS_SCOPE.both, seeing: [Access.public] }).map(({ id, serial }) => ({ id, serial }))).toEqual([
			{ id: "pub-2", serial: 1 },
			{ id: "pub-1", serial: 0 },
		]);
	});

	it("filters by seeing levels, since timestamp, and read/write scope", () => {
		const ring = new AccessRing(5);
		ring.record(entry(ACCESS_KIND.write, "priv", 100, Access.private));
		ring.record(entry(ACCESS_KIND.read, "open-old", 150, Access.opened));
		ring.record(entry(ACCESS_KIND.write, "pub", 200, Access.public));
		ring.record(entry(ACCESS_KIND.read, "open-new", 250, Access.opened));

		expect(ring.recent({ limit: 10, scope: ACCESS_SCOPE.both, seeing: [Access.public] }).map((e) => e.id)).toEqual(["pub"]);
		expect(ring.recent({ limit: 10, since: 200, scope: ACCESS_SCOPE.both, seeing: [Access.private, Access.opened, Access.public] }).map((e) => e.id)).toEqual(["open-new", "pub"]);
		expect(ring.recent({ limit: 10, scope: ACCESS_SCOPE.reads, seeing: [Access.private, Access.opened, Access.public] }).map((e) => e.id)).toEqual(["open-new", "open-old"]);
		expect(ring.recent({ limit: 10, scope: ACCESS_SCOPE.writes, seeing: [Access.private, Access.opened, Access.public] }).map((e) => e.id)).toEqual(["pub", "priv"]);
	});
});
