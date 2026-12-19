import { describe, expect, it } from "vitest";
import { eventHubOfTest } from "@haibun/core/lib/test/lib.js";
import { systemClock } from "@haibun/core/lib/actuality/adapters/system-clock.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { ServerHono, unrecordedRoutesRefusal } from "./server-hono.js";

const refusing = { merge: () => Promise.reject(new Error("the store is closed")) } as unknown as IQuadStore;
const settings = { origins: [], allowedWithoutDelegation: [], admitted: [], originalUrlSecret: undefined };

describe("the Endpoint of each route a server mounts", () => {
	it("is stated at close where the store refused to record it", async () => {
		const server = new ServerHono(
			eventHubOfTest(),
			"/tmp",
			() => refusing,
			systemClock,
			settings,
			(component: string): never => {
				throw new Error(`${component} isn't served here`);
			},
		);
		server.addRoute("get", "/a", { description: "a route" }, (c) => c.text("a"));
		await new Promise((settled) => setImmediate(settled));
		await expect(server.close()).rejects.toThrow(unrecordedRoutesRefusal(1, "get /a: the store is closed"));
	});
});
