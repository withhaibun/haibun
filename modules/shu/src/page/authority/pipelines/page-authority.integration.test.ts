/**
 * What a reader's page holds, and what it sends. The page keeps one key, whose private half is never readable material,
 * and holds what was delegated to it here, so what proves a request is a signature over that request under a
 * delegation to the page's key, rather than possession of anything that could be copied out of the page.
 */
import { Access } from "@haibun/core/lib/domains/resources.js";
import { SIGNATURE_HEADER } from "@haibun/core/lib/domains/signature-header.js";
import { ActionSchema, DELEGATION_PURPOSE, ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { DELEGATION_BEFORE_READ_REFUSAL, delegationToOtherKeyRefusal } from "../pipelines/page-authority.js";
import { insecureContextRefusal } from "../adapters/key-store.js";
import {
	forgetPageAuthority,
	holdGiven,
	invokesWithOwnRoot,
	openPageAuthority,
	pageAuthority,
	pageAuthorityReady,
	pageHolds,
	pageMay,
	pageWriter,
	signedHeaders,
	authorityPort,
	pageDelegator,
} from "../controllers/page-authority-controller.js";
import { heldOwnRootActions, requirementsOfCall } from "../../controllers/registry-controller.js";
import { DELEGATIONS_READ_ACTION, DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { holdInvocationSigner } from "../root.js";
import { httpInvocationSigner } from "../adapters/invocation-signer.js";
import { CLIENT_LOG_METHOD, RECORD_BLIPS_METHOD } from "../../domains/page-calls.js";
import { SHU_APPS_METHOD } from "../../../domains/shu-apps.js";

// The test stands for the composition that opens the page, which holds its invocation signer.
holdInvocationSigner(httpInvocationSigner);

const SITE = "http://localhost:8123";
const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(SITE)}`;
const delegatedAll = { id: "urn:uuid:owner", parentCapability: ROOT, invocationTarget: SITE, allowedAction: ["*"], expires: "2099-01-01T00:00:00Z" };
const delegatedReading = { id: "urn:uuid:reader", parentCapability: ROOT, invocationTarget: SITE, allowedAction: [`Read:${Access.confidential}`], expires: "2099-01-01T00:00:00Z" };

/** Where the deployment records each delegation. */
const records = { [delegatedReading.id]: { persistedAs: "Capability", accessLevel: Access.confidential } };

/** Open the page's authority as a deployment that delegated `delegations` to its key and allows `withoutDelegation` to anyone. */
const opened = (delegations: Record<string, unknown>[], withoutDelegation: string[] = []) => openPageAuthority(() => Promise.resolve({ delegations, records }), withoutDelegation);

const call = (action: string, method = "POST") => ({
	url: `${SITE}/rpc/ShuStepper-showShuApps`,
	method,
	headers: { host: "localhost:8123", ...(method === "POST" ? { "content-type": "application/json" } : {}) },
	...(method === "POST" ? { body: JSON.stringify({ jsonrpc: "2.0", id: "1", method: SHU_APPS_METHOD, params: {} }) } : {}),
	step: { capability: ActionSchema.parse(action) },
});

afterEach(() => forgetPageAuthority());

/** The type of a key that Web Crypto states for the private half of a pair (https://www.w3.org/TR/WebCryptoAPI/#dfn-KeyType). */
const KEY_TYPE = { private: "private" } as const;

describe("the key a page controls", () => {
	it("is named as a did:key of a P-256 key, which is what a holder delegates to", async () => {
		const { controller } = await opened([]);
		expect(controller, "a P-256 did:key, which resolves from its own identifier").toMatch(/^did:key:zDn[1-9A-HJ-NP-Za-km-z]+$/);
	});

	it("is the same key after a reload, so a delegation to it goes on holding", async () => {
		const { controller: before } = await opened([]);
		forgetPageAuthority();
		const { controller: after } = await opened([]);
		expect(after).toBe(before);
	});

	it("writes as the person that the record of its latest delegation to a person names, and otherwise as its key", async () => {
		const [ada, ben] = ["did:key:zDnaeAda", "did:key:zDnaeBen"];
		const pairedBy = (person: string) => ({ persistedAs: "Capability", accessLevel: Access.confidential, person });
		const given = { ...delegatedReading, id: "urn:uuid:agent" };
		const { controller } = await opened([delegatedReading]);
		expect(await pageWriter(), "a delegation whose record names no person").toBe(controller);
		await openPageAuthority(
			() => Promise.resolve({ delegations: [given, delegatedReading, delegatedAll], records: { [delegatedReading.id]: pairedBy(ben), [delegatedAll.id]: pairedBy(ada) } }),
			[],
		);
		expect(await pageWriter()).toBe(ben);
		forgetPageAuthority();
		expect(await pageWriter(), "a page whose authority was refused goes on writing as the person that paired it").toBe(ben);
		await opened([]);
		expect(await pageWriter()).toBe(controller);
	});

	it("isn't exported by a script of the page that reads every store the browser keeps", async () => {
		await opened([]);
		const settled = <T>(asked: IDBRequest<T>): Promise<T> =>
			new Promise((resolve, reject) => {
				asked.onsuccess = () => resolve(asked.result);
				asked.onerror = () => reject(asked.error);
			});
		const kept: unknown[] = [];
		for (const { name = "" } of await indexedDB.databases()) {
			const db = await settled(indexedDB.open(name));
			for (const store of db.objectStoreNames) kept.push(...(await settled(db.transaction(store).objectStore(store).getAll())));
			db.close();
		}
		const keys = kept
			.flatMap((value) => (typeof value === "object" && value !== null ? Object.values(value) : []))
			.filter((value): value is CryptoKey => value instanceof CryptoKey);
		const secret = keys.filter(({ type }) => type === KEY_TYPE.private);
		expect(secret, "the private half the page signs with").toHaveLength(1);
		for (const key of secret)
			for (const format of ["jwk", "pkcs8"] as const) await expect(crypto.subtle.exportKey(format, key), format).rejects.toMatchObject({ name: "InvalidAccessError" });
	});

	it("proves its key alone while it reads its delegations, and holds those delegations beside the actions that don't need one", async () => {
		let proof: Record<string, string> | undefined;
		const authority = await openPageAuthority(async () => {
			const request = { url: `${SITE}/rpc/${DELEGATIONS_READ_METHOD}`, method: "POST", headers: { host: "localhost:8123" }, body: "{}" };
			proof = await authorityPort().prove(requirementsOfCall(DELEGATIONS_READ_METHOD), heldOwnRootActions())(request);
			return { delegations: [delegatedReading], records };
		}, [`Read:${Access.unrestricted}`]);
		expect(proof?.["capability-invocation"], "an invocation of a root, which the deployment resolves as the signer's own").toContain('zcap id="urn:zcap:root:');
		expect(proof?.["capability-invocation"], "for the one action such a root allows").toContain('action="Authority:readOwnDelegations"');
		expect(proof?.[SIGNATURE_HEADER], "signed by the page's key").toContain(authority.controller);
		expect(pageHolds()).toEqual([`Read:${Access.unrestricted}`, `Read:${Access.confidential}`]);
		expect(pageMay(`Read:${Access.unrestricted}`), "a confidential read allows a narrower one").toBe(true);
		expect(pageMay("ResourcesStepper:note"), "and doesn't allow a call it wasn't given").toBe(false);
		expect(pageAuthority()?.records, "and where each delegation is recorded").toEqual(records);
	});

	it("names the nearest key of its delegation's chain that can delegate an action the page lacks, and none before it holds a delegation that states one", async () => {
		const root = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(SITE)}`;
		const signedBy = (key: string, capabilityChain: unknown[]) => ({ proofPurpose: DELEGATION_PURPOSE, verificationMethod: `${key}#keys-1`, capabilityChain });
		const owner = { ...delegatedAll, parentCapability: root, allowedAction: ["Pool:*"], proof: signedBy("did:key:zSite", [root]) };
		expect(pageDelegator("Pool:drain")).toBeUndefined();
		await opened([delegatedReading, { ...delegatedReading, parentCapability: owner.id, proof: signedBy("did:key:zOwner", [root, owner]) }]);
		expect(["Pool:drain", "Gym:enter"].map(pageDelegator)).toEqual(["did:key:zOwner", "did:key:zSite"]);
	});

	it("signs a diagnostic and a batch of occurrences once it holds its delegations, before it reads actuality's steps, as after a reload (TX20)", async () => {
		const { controller } = await opened([delegatedAll]);
		for (const method of [CLIENT_LOG_METHOD, RECORD_BLIPS_METHOD]) {
			const request = { url: `${SITE}/rpc/${method}`, method: "POST", headers: { host: "localhost:8123" }, body: "{}" };
			const headers = await authorityPort().prove(requirementsOfCall(method), heldOwnRootActions())(request);
			expect(headers[SIGNATURE_HEADER], `${method} is signed by the page's key`).toContain(controller);
		}
	});

	it("proves with its key's own root an action a key invokes so, such as an invite's redemption, before it holds a delegation", async () => {
		const REDEEM = "FederationStepper:redeemGroupInvite";
		const proof = await authorityPort().proveOwnRoot(REDEEM)({ url: `${SITE}/federation/join`, method: "POST", headers: { host: "localhost:8123" }, body: "{}" });
		expect(proof["capability-invocation"], "an invocation of the key's own root").toContain('zcap id="urn:zcap:root:');
		expect(proof["capability-invocation"], "for the action it names").toContain(`action="${REDEEM}"`);
		expect(pageAuthority(), "a proof of its own root leaves what was delegated unread").toBeUndefined();
	});

	it("loads its key store where the browser declares no key at all, as over plain http, so the page can draw why it can't sign", async () => {
		vi.resetModules();
		const declared = Object.getOwnPropertyDescriptor(globalThis, "CryptoKey");
		if (declared === undefined) throw new Error("The test removes the browser's CryptoKey, and this environment declares none.");
		Reflect.deleteProperty(globalThis, "CryptoKey");
		vi.stubGlobal("crypto", {});
		try {
			const { browserKeyStore } = await import("../adapters/key-store.js");
			await expect(browserKeyStore().keyPair()).rejects.toThrow(insecureContextRefusal("location" in globalThis ? globalThis.location.origin : undefined).error);
		} finally {
			vi.unstubAllGlobals();
			Object.defineProperty(globalThis, "CryptoKey", declared);
		}
	});

	it("reports why where the browser withholds its key store, which is how a page served over plain http is reached", async () => {
		const held = globalThis.crypto;
		Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
		try {
			await expect(opened([])).rejects.toThrow(insecureContextRefusal("location" in globalThis ? globalThis.location.origin : undefined).error);
		} finally {
			Object.defineProperty(globalThis, "crypto", { value: held, configurable: true });
		}
	});
});

describe("what a page sends", () => {
	it("signs a call under a delegation that allows it, invoking the action the delegation names", async () => {
		const { controller } = await opened([delegatedReading, delegatedAll]);
		const headers = await signedHeaders(call("ShuStepper:showShuApps"));
		expect(headers?.["capability-invocation"], "a delegation is matched on what it lists, so the action is its own").toContain('action="*"');
		expect(headers?.[SIGNATURE_HEADER], "and the signature names the page's key").toContain(controller);
		expect(headers?.digest, "which covers the body as well, so a different body fails the proof").toBeTruthy();
	});

	it("signs a call under the one delegation that holds each action it requires, whichever it was given first, and otherwise under the first that allows the call's own action", async () => {
		const NOTE = ActionSchema.parse("ResourcesStepper:note");
		const step = { capability: NOTE, readsAt: Access.confidential };
		const [alone, whole] = [
			[`Read:${Access.unrestricted}`, NOTE],
			[`Read:${Access.confidential}`, NOTE],
		].map((allowedAction, at) => ({ ...delegatedReading, id: `urn:uuid:note-${at}`, allowedAction }));
		if (alone === undefined || whole === undefined) throw new Error("two delegations are given");
		const under = async () => (await signedHeaders({ ...call(NOTE), step }))?.["capability-invocation"];
		await opened([delegatedReading, alone, whole]);
		const signedWhole = await under();
		expect([signedWhole === undefined, authorityPort().lacksUnderOne(step)]).toEqual([false, undefined]);
		await opened([whole]);
		expect(signedWhole, "the delegation that holds both actions").toBe(await under());
		await opened([delegatedReading, alone]);
		expect(authorityPort().lacksUnderOne(step), "the read is held, by another delegation than the call presents").toBe(`Read:${Access.confidential}`);
	});

	it("signs a request without a body without a digest, as a read of actuality's stream is", async () => {
		await opened([delegatedReading]);
		const headers = await signedHeaders(call(`Read:${Access.confidential}`, "GET"));
		expect(headers?.["capability-invocation"]).toContain(`action="Read:${Access.confidential}"`);
		expect(headers?.digest).toBeUndefined();
	});

	it("doesn't sign where the delegations don't allow the call, which is sent unsigned, and the deployment may allow it without a delegation", async () => {
		await opened([delegatedReading], ["ResourcesStepper:note"]);
		expect(await signedHeaders(call("ResourcesStepper:note"))).toBeUndefined();
		expect(await signedHeaders({ ...call(`Read:${Access.confidential}`), url: "http://elsewhere.example/rpc/x" }), "nor a call to another instance").toBeUndefined();
	});

	it("doesn't sign a request before the page has read what it holds", async () => {
		expect(await signedHeaders(call("ShuStepper:showShuApps"))).toBeUndefined();
	});
});

describe("what a page reads again", () => {
	it("holds an action its key invokes with its own root, without a delegation", async () => {
		await opened([]);
		invokesWithOwnRoot(() => ["Groups:redeem"]);
		expect([pageMay("Groups:redeem"), pageMay("Groups:revoke")]).toEqual([true, false]);
		invokesWithOwnRoot(heldOwnRootActions);
	});

	it("holds an action until the delegation of it expires, as it signs under it until then", async () => {
		await opened([{ ...delegatedReading, expires: "2001-01-01T00:00:00Z" }]);
		expect([pageMay(`Read:${Access.confidential}`), pageHolds(), await signedHeaders(call(`Read:${Access.confidential}`))]).toEqual([false, [], undefined]);
	});

	it("holds what was delegated since, shares one read among those that ask for it, and keeps a delegation another page gave", async () => {
		const { controller } = await opened([]);
		const given = { ...delegatedAll, id: "urn:uuid:given", controller };
		holdGiven(given, undefined);
		let reads = 0;
		const again = () =>
			authorityPort().readAgain(() => {
				reads++;
				return opened([delegatedReading]);
			});
		await Promise.all([again(), again()]);
		expect([reads, pageAuthority()?.delegations]).toEqual([1, [given, delegatedReading]]);
	});

	it("keeps what the page held, and signs with it, where the read fails", async () => {
		await opened([delegatedReading]);
		await expect(authorityPort().readAgain(() => openPageAuthority(() => Promise.reject(new Error("unreachable")), []))).rejects.toThrow("unreachable");
		expect(pageMay(`Read:${Access.confidential}`)).toBe(true);
		expect(await pageAuthorityReady()).toMatchObject({ delegations: [delegatedReading] });
		expect(await signedHeaders(call(`Read:${Access.confidential}`))).toBeDefined();
	});
});

describe("a delegation another page gives", () => {
	const given = (controller: string, id: string) => ({ ...delegatedReading, id, controller });

	it("holds a delegation to its key in place of the one given before, and signs with it", async () => {
		const { controller } = await opened([]);
		const first = given(controller, "urn:uuid:given-first");
		holdGiven(first, undefined);
		const renewed = given(controller, "urn:uuid:given-renewed");
		holdGiven(renewed, first);
		expect((await pageAuthorityReady())?.delegations, "what a later read of the page's authority returns").toEqual([renewed]);
		expect(pageMay(`Read:${Access.confidential}`)).toBe(true);
		expect(await signedHeaders(call(`Read:${Access.confidential}`))).toBeDefined();
	});

	it("signs under a held delegation for an own-root action when the page holds one, and falls back to its own root when it doesn't", async () => {
		const CHALLENGE = "DelegationStepper:requestChallenge";
		const challengeRequest = { url: `${SITE}/rpc/DelegationStepper-requestChallenge`, method: "POST", headers: { host: "localhost:8123" }, body: "{}" };
		const delegationsRequest = { url: `${SITE}/rpc/${DELEGATIONS_READ_METHOD}`, method: "POST", headers: { host: "localhost:8123" }, body: "{}" };
		const preOpenDelegations = await authorityPort().prove({ capability: ActionSchema.parse(DELEGATIONS_READ_ACTION) }, [DELEGATIONS_READ_ACTION])(delegationsRequest);
		expect(preOpenDelegations["capability-invocation"], "reading delegations uses own root before authority is opened").toContain('zcap id="urn:zcap:root:');
		await opened([]);
		const withoutDelegation = await authorityPort().prove({ capability: ActionSchema.parse(CHALLENGE) }, [CHALLENGE])(challengeRequest);
		expect(withoutDelegation["capability-invocation"], "falls back to own root when no delegation allows the action").toContain('zcap id="urn:zcap:root:');
		forgetPageAuthority();
		await opened([{ ...delegatedAll, parentCapability: `urn:zcap:root:${encodeURIComponent(SITE)}` }]);
		const withDelegation = await authorityPort().prove({ capability: ActionSchema.parse(CHALLENGE) }, [CHALLENGE])(challengeRequest);
		expect(withDelegation["capability-invocation"], "prefers held delegation over own root when one allows the action").toContain('capability="');
	});

	it("refuses a delegation to another key, and one given before the page read what it holds", async () => {
		expect(() => holdGiven(given("did:key:zDnOther", "urn:uuid:early"), undefined), "before the page read what it holds").toThrow(DELEGATION_BEFORE_READ_REFUSAL);
		const { controller } = await opened([]);
		expect(() => holdGiven(given("did:key:zDnOther", "urn:uuid:other"), undefined)).toThrow(delegationToOtherKeyRefusal("did:key:zDnOther", controller));
		expect(pageHolds()).toEqual([]);
	});
});
