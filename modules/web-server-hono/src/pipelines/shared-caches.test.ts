/** What a shared cache may keep of a response, and what a change drops from it, over a cache that holds what it is sent as RFC 9875 states. */
import { beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { inStep, readerAt, runInCall, verifiedCallerAt, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import { MOST_GROUPS, groupsOfRecords, recordGroup, typeGroup } from "@haibun/core/lib/records/derivations/cache-groups.js";
import { quadObservations, removalObservation, type TQuad } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { CACHED, CACHE_FIELD, SHARED_LIFETIME_S, groupsField } from "../domains/cache-fields.js";
import { SharedCaches, unconfirmedDropSaid, unconfirmedStartSaid } from "./shared-caches.js";

const CACHE = "http://cache:8081";
const LETTER = { label: "Letter", id: "l-1" };
const OTHER = { label: "Letter", id: "l-2" };
const ANYONE = readerAt(Access.unrestricted);
const signedBy = (principal: string): TCallContext => {
	const held = [readAction(Access.unrestricted)];
	return verifiedCallerAt({ held, capabilityAction: held, principal });
};

describe("what a shared cache may keep", () => {
	let now = 0;
	let drops: string[];
	let refuses: string | undefined;
	let warned: string[];
	let follow: (event: THaibunEvent) => void;
	let sent: PromiseWithResolvers<void>;
	let caches: SharedCaches;

	const over = (at: readonly string[]) =>
		new SharedCaches(
			at,
			(_cache, field) => {
				drops.push(field);
				return Promise.resolve(refuses);
			},
			{ now: () => now },
			{ subscribe: (callback) => void (follow = callback), unsubscribe: () => undefined, warn: (said) => void warned.push(said) },
			"https://example.org",
		);
	beforeEach(async () => {
		[now, drops, refuses, warned] = [1_000, [], undefined, []];
		sent = Promise.withResolvers();
		sent.resolve();
		caches = over([CACHE]);
		await caches.start();
		drops.length = 0;
	});

	/** The response of a request to `from`, read in the call `call`, made from `groups` after `during` runs. */
	const respond = async (
		groups: readonly string[] | undefined,
		{
			call = ANYONE,
			headers = {},
			during = () => undefined,
			from = caches,
		}: { call?: TCallContext; headers?: Record<string, string>; during?: () => void; from?: SharedCaches } = {},
	) => {
		const app = new Hono().get("/", (c) =>
			runInCall(call, () =>
				from.serving(
					c,
					() => sent.promise,
					(keeps) => {
						during();
						return Promise.resolve(c.text("", 200, { ...keeps(groups) }));
					},
				),
			),
		);
		const response = await app.request("/", { headers });
		return Object.fromEntries(Object.values(CACHE_FIELD).flatMap((field) => (response.headers.has(field) ? [[field, response.headers.get(field)]] : [])));
	};
	const quad = (stated: Partial<TQuad>): TQuad => ({
		subject: LETTER.id,
		namedGraph: LETTER.label,
		predicate: "name",
		object: "a",
		timestamp: 1,
		accessLevel: Access.unrestricted,
		...stated,
	});
	const change = (...quads: TQuad[]): void => quadObservations("unit", 1, quads).forEach((event) => follow(event));
	const withdrawal = () => change(quad({ predicate: LinkRelations.ACCESS_LEVEL.rel, object: Access.confidential, accessLevel: Access.confidential }));
	/** What a step that makes `made` is told once the caches confirmed. */
	const stepThat = (made: () => void): Promise<string | undefined> =>
		runInCall(inStep(ANYONE, { seqPath: "1.1", reportsAt: undefined }), async () => {
			made();
			return await caches.confirmed();
		});
	const LETTERS_GROUP = [recordGroup(LETTER)];

	it("lets it keep what every reader may read, under the groups it was made from, and asks the reader's own cache to ask again", async () => {
		const kept = await respond(LETTERS_GROUP);
		expect(kept).toMatchObject({ [CACHE_FIELD.control]: CACHED.revalidated, [CACHE_FIELD.shared]: `max-age=${SHARED_LIFETIME_S}` });
		expect(kept[CACHE_FIELD.groups]).toContain(groupsField(LETTERS_GROUP));
	});

	it.each([
		["a request that proved who sent it", { call: signedBy("did:key:z6Mk") }],
		["a request that signed in by HTTP basic auth", { headers: { authorization: "Basic a" } }],
		["a request without a proof, where the deployment allows every caller a confidential read", { call: readerAt(Access.confidential) }],
	])("lets no cache keep the response to %s", async (_which, request) => {
		expect(await respond(LETTERS_GROUP, request)).toEqual({ [CACHE_FIELD.control]: CACHED.unkept });
	});

	it("has a cache ask again where nothing would drop the response: no group covers it, or no cache is named", async () => {
		const asksAgain = { [CACHE_FIELD.control]: CACHED.revalidated };
		expect(await respond(undefined)).toEqual(asksAgain);
		expect(await respond(LETTERS_GROUP, { from: over([]) })).toEqual(asksAgain);
	});

	it("drops what states a changed record, what lists its type and what it newly links, and nothing where no cache holds a response of it", async () => {
		await stepThat(() => change(quad({})));
		expect(drops, "nothing was kept").toEqual([]);
		for (const groups of [[recordGroup(LETTER)], [typeGroup(LETTER.label)], [recordGroup(OTHER)]]) await respond(groups);
		await stepThat(() => change(quad({ predicate: "inReplyTo", object: OTHER.id, objectType: OTHER.label })));
		expect(drops).toEqual([groupsField([recordGroup(LETTER), typeGroup(LETTER.label), recordGroup(OTHER)])]);
		await stepThat(() => change(quad({})));
		expect(drops.length, "what was dropped isn't dropped again").toBe(1);
		await respond(LETTERS_GROUP);
		now += SHARED_LIFETIME_S * 1000;
		await stepThat(() => change(quad({})));
		expect(drops.length, "what the cache no longer holds isn't dropped").toBe(1);
	});

	it("drops a removed record", async () => {
		await respond(LETTERS_GROUP);
		await stepThat(() => follow(removalObservation("removal", 1, [LETTER])));
		expect(drops).toEqual([groupsField(LETTERS_GROUP)]);
	});

	it("doesn't let it keep a response made while a record it states changed, since it may state the record as it was", async () => {
		expect(await respond(LETTERS_GROUP, { during: withdrawal })).toEqual({ [CACHE_FIELD.control]: CACHED.revalidated });
	});

	it("drops a response once it is sent, since a drop doesn't reach one the cache hasn't received", async () => {
		sent = Promise.withResolvers();
		await respond(LETTERS_GROUP);
		const done = stepThat(withdrawal);
		await Promise.resolve();
		expect(drops).toEqual([]);
		sent.resolve();
		await done;
		expect(drops).toEqual([groupsField(LETTERS_GROUP)]);
	});

	it("drops a response for its whole lifetime in the cache, which begins as the cache receives it", async () => {
		sent = Promise.withResolvers();
		await respond(LETTERS_GROUP);
		now += SHARED_LIFETIME_S * 1000;
		sent.resolve();
		await sent.promise;
		now += SHARED_LIFETIME_S * 1000 - 1;
		await stepThat(() => change(quad({})));
		expect(drops).toEqual([groupsField(LETTERS_GROUP)]);
	});

	it("tells the step that made a record confidential which cache didn't confirm, and logs one that missed another change, which its lifetime bounds", async () => {
		refuses = "it responded 500";
		const said = unconfirmedDropSaid(CACHE, refuses);
		await respond(LETTERS_GROUP);
		expect(await stepThat(() => change(quad({})))).toBeUndefined();
		expect(warned).toEqual([said]);
		await respond(LETTERS_GROUP);
		expect(await stepThat(withdrawal)).toBe(said);
	});

	it("drops what an earlier process of the instance sent as it starts, and logs a cache that didn't confirm it", async () => {
		const [, instance] = String((await respond(LETTERS_GROUP))[CACHE_FIELD.groups]).split(", ");
		refuses = "it responded 500";
		await over([CACHE]).start();
		expect([drops, warned]).toEqual([[instance], [unconfirmedStartSaid(CACHE, refuses)]]);
	});
});

describe("the groups of a response", () => {
	const always = () => true;
	const letters = (count: number) => Array.from({ length: count }, (_, at) => ({ label: "Letter", id: `l-${at}` }));
	it("names each record, the type of those past what a response may name, and none where a type's changes aren't announced", () => {
		expect(groupsOfRecords([LETTER, LETTER, OTHER], always)).toEqual([recordGroup(LETTER), recordGroup(OTHER)]);
		expect(groupsOfRecords(letters(MOST_GROUPS + 1), always)).toEqual([typeGroup("Letter")]);
		expect(groupsOfRecords([LETTER, { label: "Log", id: "1" }], (label) => label !== "Log")).toBeUndefined();
	});
});
