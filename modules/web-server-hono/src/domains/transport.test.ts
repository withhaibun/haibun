import { describe, expect, it } from "vitest";
import { audienceScopeOf, routeParameters } from "./transport.js";

const ROUTE = "/federation/actors/:identifier";
const ORIGIN = "https://a.example";

describe("a scoped path's audience", () => {
	it("reads a route's parameters from a path of the route, and refuses another path", () => {
		expect(routeParameters(ROUTE, "/federation/actors/circle")).toEqual({ identifier: "circle" });
		expect(routeParameters(ROUTE, "/federation/actors/two%20words")).toEqual({ identifier: "two words" });
		expect(routeParameters(ROUTE, "/federation/actors/circle/rpc"), "a longer path").toBeUndefined();
		expect(routeParameters(ROUTE, "/federation/groups/circle"), "another path").toBeUndefined();
		expect(routeParameters(ROUTE, "/federation/actors/%FF"), "an escape that isn't text in UTF-8").toBeUndefined();
	});

	it("names a capability target as an audience where it is the audience the scope names for its path", () => {
		const scope = audienceScopeOf(ROUTE, ({ identifier }) => `${ORIGIN}/federation/actors/${String(identifier)}`);
		expect(scope(`${ORIGIN}/federation/actors/circle`)).toBe(`${ORIGIN}/federation/actors/circle`);
		expect(scope("https://b.example/federation/actors/circle"), "the same path at another origin").toBeUndefined();
		expect(scope(`${ORIGIN}/federation/actors/circle/rpc/GroupStepper-post`), "a path under the audience").toBeUndefined();
		expect(scope(`${ORIGIN}/reports`), "a path a capability narrows to").toBeUndefined();
	});
});
