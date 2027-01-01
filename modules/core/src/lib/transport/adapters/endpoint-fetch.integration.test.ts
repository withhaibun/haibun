import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { admittedDestinationClause, EgressRefused, withinEgressZone } from "../../adapters/egress-gate.js";
import { listenHttpOn, type THttpListener } from "../../adapters/listen.js";
import { CAVEATED_ACTION } from "../../domains/caveats.js";
import { destinationText, endpointAt } from "../../domains/egress.js";
import { LOOPBACK_INTERFACE } from "../../domains/local-origin.js";
import { LOCALHOST } from "../../domains/read-hosts.js";
import { caveatRefusal, ELSEWHERE, ELSEWHERE_AT, ELSEWHERE_URL, inPrivateTurn, LOOPBACK_CAVEAT, turnRefusalFrom, underCaveat } from "../../test/lib.js";
import { endpointFetch, limitedRequest, statedFetch } from "./endpoint-fetch.js";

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

	it("is refused in a model's turn that reads above unrestricted, naming the host and not what the address holds, since the model wrote the address", async () => {
		const stated = async () => statedFetch(`http://reader:held-password@${ELSEWHERE_AT}/?private-words`, OPTION);
		const refusal: unknown = await inPrivateTurn(stated).catch((err: unknown) => err);
		expect(refusal).toMatchObject({ ...turnRefusalFrom(ELSEWHERE) });
		expect(String(refusal)).not.toMatch(/held-password|private-words/);
	});

	it("reaches this instance's own origins in such a turn, and refuses a redirect from one to another host", async () => {
		const another = await serving(reached);
		const own = await serving((request, response) =>
			request.url === "/away" ? response.writeHead(302, { location: `${another.origin}/?private-words` }).end() : reached(request, response),
		);
		const fetching = (address: string) => inPrivateTurn(async () => await statedFetch(address, OPTION)(address), ["https://records.example", own.origin]);
		expect(await (await fetching(own.origin)).text()).toBe("reached");
		await expect(fetching(another.origin), "another port of this machine is another receiver").rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		await expect(fetching(`${own.origin}/away`)).rejects.toBeInstanceOf(EgressRefused);
		expect(another.received.count).toBe(0);
	});

	it("reaches, in such a turn, a host and port that the deployment states its operator runs, and no other port, name or redirect's target", async () => {
		const another = await serving(reached);
		const run = await serving((request, response) =>
			request.url === "/away" ? response.writeHead(302, { location: `${another.origin}/?private-words` }).end() : reached(request, response),
		);
		const stated = [new URL(run.origin).host, "elsewhere.example"];
		const fetching = (address: string, operatorRuns: readonly string[] = stated) => inPrivateTurn(async () => await statedFetch(address, OPTION)(address), [], operatorRuns);
		expect(await (await fetching(run.origin)).text(), "the stated host receives what the turn reads").toBe("reached");
		await expect(fetching(run.origin, []), "a deployment that states nothing").rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		await expect(fetching(another.origin), "another port of the stated address").rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		await expect(fetching(run.origin.replace(LOOPBACK_INTERFACE, LOCALHOST)), "another name of the stated address").rejects.toMatchObject({ ...turnRefusalFrom(LOCALHOST) });
		await expect(fetching(`${run.origin}/away`), "a redirect from the stated host to another").rejects.toBeInstanceOf(EgressRefused);
		expect(another.received.count).toBe(0);
	});
});

describe("a request that states its limits", () => {
	const LIMITS = { withinMs: 30_000, mostBytes: 8 };
	const requested = (origin: string, limits = LIMITS) => limitedRequest(endpointFetch(origin, OPTION), `${origin}/path`, { method: "POST", body: "sent" }, limits);

	it("returns what the response states and its body, where the body holds at most the bytes stated", async () => {
		const { origin } = await serving((request, response) => response.writeHead(201, { "x-method": request.method }).end("reached!"));
		const { status, ok, headers, body } = await requested(origin);
		expect([status, ok, headers.get("x-method"), new TextDecoder().decode(body)]).toEqual([201, true, "POST", "reached!"]);
	});

	it("doesn't read whole a body of more bytes: one whose length is stated, and one that arrives piece by piece without an end", async () => {
		const stated = await serving((_request, response) => response.end("more than eight"));
		expect((await requested(stated.origin)).body).toBeUndefined();
		const closed = Promise.withResolvers<void>();
		const endless = await serving((_request, response) => {
			// Each piece is written after the last one left, in a turn of its own, so the close of the connection is read between two pieces.
			const piece = () => void (response.destroyed || response.write("piece", () => setImmediate(piece)));
			response.on("close", closed.resolve);
			piece();
		});
		expect((await requested(endless.origin)).body).toBeUndefined();
		await closed.promise;
	});

	it("ends at its time limit where the response's body doesn't end", async () => {
		const { origin } = await serving((_request, response) => void response.write("begun"));
		await expect(requested(origin, { withinMs: 50, mostBytes: 1024 })).rejects.toMatchObject({ name: "TimeoutError" });
	});
});
