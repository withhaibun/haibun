import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admittedDestinationClause, EgressRefused, withinEgressZone } from "../../adapters/egress-gate.js";
import { destinationText, endpointAt } from "../../domains/egress.js";
import { endpointFetch } from "./endpoint-fetch.js";

/** The option a test's endpoint names. */
const OPTION = "a test's endpoint";
let server: Server;
let origin: string;

beforeAll(async () => {
	server = createServer((_, response) => response.end("reached"));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (address === null || typeof address === "string") throw new Error("the test's server didn't listen on a port");
	origin = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("the fetch of an endpoint", () => {
	it("reaches its endpoint in the zone, and refuses another address, naming the option that states the endpoint", async () => {
		await withinEgressZone(async () => {
			const fetched = endpointFetch(origin, OPTION);
			expect(await (await fetched(`${origin}/path`)).text()).toBe("reached");
			const elsewhere = await fetched("http://127.0.0.1:1/").catch((err: unknown) => err);
			expect(elsewhere).toBeInstanceOf(EgressRefused);
			expect(String(elsewhere)).toContain(admittedDestinationClause(destinationText(endpointAt(origin, OPTION))));
		});
	});
});
