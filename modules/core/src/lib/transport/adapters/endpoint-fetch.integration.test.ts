import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { admittedDestinationClause, EgressRefused, withinEgressZone } from "../../adapters/egress-gate.js";
import { listenHttpOn, type THttpListener } from "../../adapters/listen.js";
import { CAVEATED_ACTION } from "../../domains/caveats.js";
import { destinationText, endpointAt } from "../../domains/egress.js";
import { LOOPBACK_INTERFACE } from "../../domains/local-origin.js";
import { caveatRefusal, ELSEWHERE_AT, ELSEWHERE_URL, LOOPBACK_CAVEAT, underCaveat } from "../../test/lib.js";
import { endpointFetch, statedFetch } from "./endpoint-fetch.js";

/** The option a test's endpoint names. */
const OPTION = "a test's endpoint";
const listening: THttpListener[] = [];
afterEach(() => Promise.all(listening.splice(0).map(({ close }) => close())));
/** The origin of a server that responds to each request with `handle`, and the count of the requests it received. */
async function serving(handle: (request: IncomingMessage, response: ServerResponse) => void) {
	const received = { count: 0 };
	const listener = await listenHttpOn("a test's endpoint", 0, LOOPBACK_INTERFACE, (request, response) => {
		received.count += 1;
		handle(request, response);
	});
	listening.push(listener);
	return { origin: `http://${LOOPBACK_INTERFACE}:${listener.port}`, received };
}
const reached = (_request: IncomingMessage, response: ServerResponse) => response.end("reached");

describe("the fetch of an endpoint", () => {
	it("reaches its endpoint in the zone, and refuses another address, naming the option that states the endpoint", async () => {
		const { origin } = await serving(reached);
		await withinEgressZone(async () => {
			const fetched = endpointFetch(origin, OPTION);
			expect(await (await fetched(`${origin}/path`)).text()).toBe("reached");
			const elsewhere = await fetched("http://127.0.0.1:1/").catch((err: unknown) => err);
			expect(elsewhere).toBeInstanceOf(EgressRefused);
			expect(String(elsewhere)).toContain(admittedDestinationClause(destinationText(endpointAt(origin, OPTION))));
		});
	});

	it("refuses a redirect to another port as the gate's refusal, where a connection to that port is already open through its own exit too", async () => {
		const another = await serving(reached);
		const { origin } = await serving((_request, response) => response.writeHead(302, { location: `${another.origin}/` }).end());
		const refusedAt = async () => await withinEgressZone(() => endpointFetch(origin, OPTION)(origin)).catch((err: unknown) => err);
		expect(await refusedAt(), "no connection to the other port is open").toBeInstanceOf(EgressRefused);
		expect(await (await endpointFetch(another.origin, OPTION)(another.origin)).text()).toBe("reached");
		expect(await refusedAt(), "a kept-alive connection to the other port is open").toBeInstanceOf(EgressRefused);
		expect(another.received.count, "the other port received the request of its own exit alone").toBe(1);
	});
});

describe("the fetch of an address a step states", () => {
	it("is refused where a host caveat of the call doesn't admit the address, and is the endpoint's fetch where it does", async () => {
		const stated = (address: string) => async () => statedFetch(address, OPTION);
		await expect(underCaveat(LOOPBACK_CAVEAT, [], stated(ELSEWHERE_URL))).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, ELSEWHERE_AT));
		const { origin } = await serving(reached);
		const fetched = await underCaveat(LOOPBACK_CAVEAT, [], stated(origin));
		expect(await (await fetched(origin)).text()).toBe("reached");
	});
});
