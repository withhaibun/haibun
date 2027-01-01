import { describe, expect, it } from "vitest";
import { ACCESS_BROADEST_FIRST, Access, AccessQuery, type AccessLevel, type AccessQueryLevel } from "../../domains/resources.js";
import { ACCESS_KIND, ACCESS_SCOPE, type TAccessEntry } from "../domains/access-ring.js";
import { readableBy, type TReadBound } from "../../domains/readable.js";
import { AccessRing } from "./access-ring.js";

const EVERY = readableBy({ ceiling: undefined }, AccessQuery.all);
const PUBLIC = readableBy({ ceiling: Access.unrestricted }, AccessQuery.all);

const entry = (kind: "read" | "write", id: string, at: number, accessLevel: AccessLevel = Access.confidential): TAccessEntry => ({ kind, label: "Note", id, accessLevel, at });

describe("AccessRing", () => {
	it("returns newest entries first and wraps cleanly past capacity", () => {
		const ring = new AccessRing(3);
		ring.record(entry(ACCESS_KIND.write, "n-1", 100));
		ring.record(entry(ACCESS_KIND.read, "n-2", 200));
		ring.record(entry(ACCESS_KIND.write, "n-3", 300));
		ring.record(entry(ACCESS_KIND.read, "n-4", 400));

		const all = ring.recent({ limit: 10, scope: ACCESS_SCOPE.both, readable: EVERY });
		expect(all.map((e) => e.id)).toEqual(["n-4", "n-3", "n-2"]);
		expect(ring.recent({ limit: 2, scope: ACCESS_SCOPE.both, readable: EVERY }).map((e) => e.id)).toEqual(["n-4", "n-3"]);
	});

	it("counts each level's accesses apart, so an unrestricted reader reads nothing of how many confidential ones there are", () => {
		const ring = new AccessRing(5);
		for (const [id, level] of [
			["pub-1", Access.unrestricted],
			["priv", Access.confidential],
			["pub-2", Access.unrestricted],
		] as const)
			ring.record(entry(ACCESS_KIND.read, id, 100, level));
		expect(ring.recent({ limit: 5, scope: ACCESS_SCOPE.both, readable: PUBLIC }).map(({ id, serial }) => ({ id, serial }))).toEqual([
			{ id: "pub-2", serial: 1 },
			{ id: "pub-1", serial: 0 },
		]);
	});

	it("holds the accesses of each level apart, so confidential ones don't take the place of an unrestricted one, whose loss would tell an unrestricted reader how many there are", () => {
		const ring = new AccessRing(2);
		ring.record(entry(ACCESS_KIND.read, "pub", 100, Access.unrestricted));
		for (const id of ["priv-1", "priv-2", "priv-3"]) ring.record(entry(ACCESS_KIND.read, id, 200));
		expect(ring.recent({ limit: 5, scope: ACCESS_SCOPE.both, readable: PUBLIC }).map(({ id }) => id)).toEqual(["pub"]);
		expect(ring.recent({ limit: 5, scope: ACCESS_SCOPE.both, readable: EVERY }).map(({ id }) => id)).toEqual(["priv-3", "priv-2"]);
	});

	it("filters by the records its reader reads, since timestamp, and read/write scope", () => {
		const ring = new AccessRing(5);
		ring.record(entry(ACCESS_KIND.write, "priv", 100, Access.confidential));
		ring.record(entry(ACCESS_KIND.read, "open-old", 150, Access.disclosed));
		ring.record(entry(ACCESS_KIND.write, "pub", 200, Access.unrestricted));
		ring.record(entry(ACCESS_KIND.read, "open-new", 250, Access.disclosed));

		expect(ring.recent({ limit: 10, scope: ACCESS_SCOPE.both, readable: PUBLIC }).map((e) => e.id)).toEqual(["open-new", "pub", "open-old"]);
		expect(ring.recent({ limit: 10, since: 200, scope: ACCESS_SCOPE.both, readable: EVERY }).map((e) => e.id)).toEqual(["open-new", "pub"]);
		expect(ring.recent({ limit: 10, scope: ACCESS_SCOPE.reads, readable: EVERY }).map((e) => e.id)).toEqual(["open-new", "open-old"]);
		expect(ring.recent({ limit: 10, scope: ACCESS_SCOPE.writes, readable: EVERY }).map((e) => e.id)).toEqual(["pub", "priv"]);
	});

	it("returns to a read confined to types or to an audience the unrestricted and disclosed entries, and a confidential one only of the types", () => {
		const ring = new AccessRing(5);
		for (const level of ACCESS_BROADEST_FIRST) ring.record(entry(ACCESS_KIND.read, level, 100, level));
		const read = (bound: Omit<TReadBound, "ceiling">, stated: AccessQueryLevel = AccessQuery.all) =>
			ring.recent({ limit: 5, scope: ACCESS_SCOPE.both, readable: readableBy({ ceiling: Access.confidential, ...bound }, stated) }).map(({ id }) => id);
		expect(read({ reads: ["Note"] })).toEqual([Access.unrestricted, Access.disclosed, Access.confidential]);
		expect(read({ reads: ["Email"] })).toEqual([Access.unrestricted, Access.disclosed]);
		expect(read({ audience: "urn:group:a" }), "an entry doesn't state its record's audience").toEqual([Access.unrestricted, Access.disclosed]);
		expect(read({}, AccessQuery.confidential), "and a stated level returns its own entries alone").toEqual([Access.confidential]);
	});
});
