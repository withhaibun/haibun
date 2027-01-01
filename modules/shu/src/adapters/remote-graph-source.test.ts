import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { hostHandshake, HANDSHAKE_PATH } from "@haibun/core/lib/test/rpc-answer.js";
import { RemoteGraphSource } from "./remote-graph-source.js";
import { PEER_CALLS } from "../pipelines/graph-source.js";
import { RPC_METHOD } from "../domains/elements.js";
import { rpcAnswer } from "@haibun/core/lib/test/rpc-answer.js";
import { FakeInvoker } from "@haibun/core/lib/test/fake-authority.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { siteNotConnectedRefusal } from "@haibun/core/lib/rpc-client.js";

const PEER_URL = "http://peer:1";
const sign = new FakeInvoker("reader").signer;

/** A canned peer: action.begin self-reports the site; getClusteredQuads serves one Email cluster with one pre-stamped subject. */
const readRequests: Record<string, unknown>[] = [];
const peerFetch =
	(beginBody: Record<string, unknown>) =>
	(input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const url = String(input);
		if (url.endsWith(HANDSHAKE_PATH)) return Promise.resolve(rpcAnswer(beginBody, 200));
		if (url.endsWith(`/rpc/${RPC_METHOD.CLUSTERED_QUADS}`)) {
			readRequests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
			const body = {
				quads: [
					{ subject: "m-1", predicate: "name", object: "One", namedGraph: "Email", timestamp: 1, accessLevel: Access.confidential },
					{ subject: "m-2", predicate: "name", object: "Two", namedGraph: "Email", timestamp: 2, accessLevel: Access.confidential },
				],
				clusters: [
					{
						type: "Email",
						totalCount: 2,
						sampledCount: 2,
						omittedCount: 0,
						sampledSubjects: ["m-1", "m-2"],
						displayLabels: { "m-1": "One", "m-2": "Two" },
						sites: { "m-2": "did:site:deeper" },
					},
				],
				site: "did:site:remote",
			};
			return Promise.resolve(rpcAnswer(body, 200));
		}
		return Promise.resolve(rpcAnswer({ error: `unexpected ${url}` }, 422));
	};

describe("RemoteGraphSource", () => {
	it("handshakes the peer's site principal and refuses reads before connect", async () => {
		const source = new RemoteGraphSource({ url: PEER_URL, sign, calls: PEER_CALLS, fetchImpl: peerFetch(hostHandshake(7, "did:site:remote")) as typeof fetch });
		expect(() => source.site).toThrow(siteNotConnectedRefusal(PEER_URL));
		expect(await source.connect()).toBe("did:site:remote");
		expect(source.site).toBe("did:site:remote");
	});

	it("fails fast on a peer that predates federation (action.begin without a site)", async () => {
		const source = new RemoteGraphSource({ url: PEER_URL, sign, calls: PEER_CALLS, fetchImpl: peerFetch({ ...hostHandshake(7, ""), site: undefined }) as typeof fetch });
		await expect(source.connect()).rejects.toThrow(/site/);
	});

	it("requests the peer's own data (scope own, so a federation cycle cannot recurse) and stamps every sampled subject, keeping the stamps the peer set", async () => {
		const source = new RemoteGraphSource({ url: PEER_URL, sign, calls: PEER_CALLS, fetchImpl: peerFetch(hostHandshake(7, "did:site:remote")) as typeof fetch });
		await source.connect();
		const result = await runReadingAt(Access.unrestricted, () => source.getClusteredQuads({ perTypeLimit: 10, accessLevel: AccessQuery.unrestricted, records: "drawn" }));
		const last = readRequests.at(-1);
		const lastParams = last?.params as Record<string, unknown> | undefined;
		if (!lastParams) throw new Error("the peer didn't receive a request for its clustered quads");
		expect(lastParams.scope).toBe("own");
		expect(lastParams.selection, "the level the read states selects records").toEqual({ accessLevel: AccessQuery.unrestricted });
		expect(last?.readingAt, "and the envelope states the limit of the caller").toBe(Access.unrestricted);
		expect(result.site).toBe("did:site:remote");
		expect(itemAt(result.clusters, 0).sites).toEqual({ "m-1": "did:site:remote", "m-2": "did:site:deeper" });
	});

	it("sends the query that selects a type's records, since the ids it selected here name this instance's records and the peer selects its own", async () => {
		const source = new RemoteGraphSource({ url: PEER_URL, sign, calls: PEER_CALLS, fetchImpl: peerFetch(hostHandshake(7, "did:site:remote")) as typeof fetch });
		await source.connect();
		const only = { Email: { expression: "Email and (name value 'One')", ids: ["m-1"] } };
		await runReadingAt(Access.unrestricted, () => source.getClusteredQuads({ perTypeLimit: 10, accessLevel: AccessQuery.all, records: "drawn", only }));
		expect(readRequests.at(-1)?.params).toMatchObject({ selection: { queries: { Email: only.Email.expression } } });
	});

	it("sends the window the read states, so the peer samples the records of the window", async () => {
		const source = new RemoteGraphSource({ url: PEER_URL, sign, calls: PEER_CALLS, fetchImpl: peerFetch(hostHandshake(7, "did:site:remote")) as typeof fetch });
		await source.connect();
		const window = { by: WINDOW_BY.written, basis: TIME_BASIS.valid, from: "2026-01-20T00:00:00.000Z" } as const;
		await runReadingAt(Access.unrestricted, () => source.getClusteredQuads({ perTypeLimit: 10, accessLevel: AccessQuery.all, records: "drawn", window }));
		expect(readRequests.at(-1)?.params).toMatchObject({ selection: { window } });
	});
});
