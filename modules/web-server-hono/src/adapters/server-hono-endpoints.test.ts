import { describe, expect, it } from "vitest";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { serverOfTest } from "../test/server-of-test.js";
import { unrecordedRoutesRefusal } from "./server-hono.js";

const refusing = { merge: () => Promise.reject(new Error("the store is closed")) } as unknown as IQuadStore;

describe("the Endpoint of each route a server mounts", () => {
	it("is stated at close where the store refused to record it", async () => {
		const server = serverOfTest(refusing);
		server.addRoute("get", "/a", { description: "a route" }, (c) => c.text("a"));
		await new Promise((settled) => setImmediate(settled));
		await expect(server.close()).rejects.toThrow(unrecordedRoutesRefusal(1, "get /a: the store is closed"));
	});
});
