/** What a shared cache may keep of a response, and what a change drops from it, over a cache that holds what it is sent as RFC 9875 states. */
import { beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { CLASS_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { DOMAIN_LABEL } from "@haibun/core/lib/records/domains/domain-record.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { inStep, readerAt, runInCall, verifiedCallerAt, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import {
	DECLARED_GROUP,
	droppedByQuads,
	MOST_GROUPS,
	groupsOfRecords,
	instanceGroup,
	recordGroup,
	TYPES_GROUP,
	typeGroup,
} from "@haibun/core/lib/records/derivations/cache-groups.js";
import { CHANGES_ANNOUNCED, quadObservations, removalObservation, type TQuad } from "@haibun/core/lib/steps/domains/quad-types.js";
import { ORIGIN_HEADER } from "@haibun/core/lib/request-context.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { CACHED, CACHE_FIELD, KEPT_BY_SHARED_CACHES, SERVED_WITHOUT_INSTANCE_S, SHARED_LIFETIME_S, groupsField } from "../domains/cache-fields.js";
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
	/** How long a cache may hold a response, the time it serves one while the instance doesn't respond included. */
	const HELD_MS = (SHARED_LIFETIME_S + SERVED_WITHOUT_INSTANCE_S) * 1000;
	const LETTERS_GROUP = [recordGroup(LETTER)];

	it("lets it keep what every reader may read, under the groups it was made from, and asks the reader's own cache to ask again", async () => {
		const kept = await respond(LETTERS_GROUP);
		expect(kept).toMatchObject({ [CACHE_FIELD.control]: CACHED.revalidated, [CACHE_FIELD.shared]: KEPT_BY_SHARED_CACHES });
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

	it("has a cache ask again where a proxy's header names another host than the request does, since a cache keeps a response by the request's own host", async () => {
		const forwarded = (host: string) => ({ headers: { [ORIGIN_HEADER.host]: "example.org", [ORIGIN_HEADER.forwardedHost]: host } });
		expect(await respond(LETTERS_GROUP, forwarded("other.example"))).toEqual({ [CACHE_FIELD.control]: CACHED.revalidated });
		expect(await respond(LETTERS_GROUP, forwarded("example.org"))).toHaveProperty([CACHE_FIELD.shared]);
	});

	it("drops what states a changed record, what lists its type and what it newly links, and nothing where no cache holds a response of it", async () => {
		await stepThat(() => change(quad({})));
		expect(drops, "nothing was kept").toEqual([]);
		for (const groups of [[recordGroup(LETTER)], [typeGroup(LETTER.label)], [TYPES_GROUP], [recordGroup(OTHER)]]) await respond(groups);
		await stepThat(() => change(quad({ predicate: "inReplyTo", object: OTHER.id, objectType: OTHER.label })));
		expect(drops).toEqual([groupsField([recordGroup(LETTER), typeGroup(LETTER.label), TYPES_GROUP, recordGroup(OTHER)])]);
		await stepThat(() => change(quad({})));
		expect(drops.length, "what was dropped isn't dropped again").toBe(1);
		await respond(LETTERS_GROUP);
		now += HELD_MS;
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

	it("drops a response for as long as the cache may serve it, which begins as the cache receives it", async () => {
		sent = Promise.withResolvers();
		await respond(LETTERS_GROUP);
		now += HELD_MS;
		sent.resolve();
		await sent.promise;
		now += HELD_MS - 1;
		await stepThat(() => change(quad({})));
		expect(drops).toEqual([groupsField(LETTERS_GROUP)]);
	});

	it("tells the step that made a record confidential which cache didn't confirm, and logs one that missed another change, which its lifetime bounds", async () => {
		refuses = "it responded 500";
		const said = unconfirmedDropSaid(CACHE, refuses);
		await respond(LETTERS_GROUP);
		expect(await stepThat(() => change(quad({})))).toBeUndefined();
		expect(warned).toEqual([said]);
	});

	it("lets no cache keep a response while one hasn't confirmed a drop, and asks it again as a reader reads", async () => {
		await respond(LETTERS_GROUP);
		refuses = "it responded 500";
		expect(await stepThat(withdrawal)).toBe(unconfirmedDropSaid(CACHE, refuses));
		refuses = undefined;
		expect(await respond([recordGroup(OTHER)])).toEqual({ [CACHE_FIELD.control]: CACHED.revalidated });
		expect(drops.at(-1), "the drop is asked for again").toBe(groupsField(LETTERS_GROUP));
		expect(await respond([recordGroup(OTHER)])).toHaveProperty([CACHE_FIELD.shared]);
	});

	it("drops no list for a change of a confidential record, since a list asked for again would tell every reader of it, and drops each that named a record made confidential", async () => {
		const list = [typeGroup(LETTER.label), recordGroup(LETTER)];
		await respond(list);
		await stepThat(() => change(quad({ subject: OTHER.id, accessLevel: Access.confidential })));
		expect(drops).toEqual([]);
		await stepThat(withdrawal);
		expect(drops).toEqual([groupsField(LETTERS_GROUP)]);
	});

	it("drops every response once what every reader may read changes, and keeps none that was made while it changed", async () => {
		const [letter, other] = [recordGroup(LETTER), recordGroup(OTHER)];
		await respond([letter]);
		await respond([other]);
		caches.readersChanged();
		await caches.confirmed();
		expect(drops).toEqual([groupsField([instanceGroup("https://example.org")])]);
		expect(await respond([letter], { during: () => caches.readersChanged() })).toEqual({ [CACHE_FIELD.control]: CACHED.revalidated });
	});

	it("drops what an earlier process of the instance sent as it starts, and logs a cache that didn't confirm it", async () => {
		const [, instance] = String((await respond(LETTERS_GROUP))[CACHE_FIELD.groups]).split(", ");
		refuses = "it responded 500";
		await over([CACHE]).start();
		expect([drops, warned]).toEqual([[instance], [unconfirmedStartSaid(CACHE, refuses)]]);
	});
});

describe("the groups of a response", () => {
	const always = () => CHANGES_ANNOUNCED.each;
	const letters = (count: number) => Array.from({ length: count }, (_, at) => ({ label: "Letter", id: `l-${at}` }));
	it("names each record and the type of a list, and none where a type's changes aren't announced or the response states more than it may name", () => {
		expect(groupsOfRecords([LETTER, LETTER, OTHER], always)).toEqual([recordGroup(LETTER), recordGroup(OTHER)]);
		expect(groupsOfRecords([LETTER], always, { listed: "Letter" })).toEqual([typeGroup("Letter"), recordGroup(LETTER)]);
		expect(groupsOfRecords(letters(MOST_GROUPS + 1), always)).toBeUndefined();
		expect(groupsOfRecords([LETTER, { label: "Log", id: "1" }], (label) => (label === "Log" ? undefined : always()))).toBeUndefined();
	});

	it("names the records derived from the declarations as one group, beside that of the record the response is of, which a declaration drops", () => {
		const classes = letters(MOST_GROUPS + 1).map(({ id }) => ({ label: CLASS_LABEL, id }));
		const declaring = () => CHANGES_ANNOUNCED.declaring;
		expect(groupsOfRecords(classes, declaring, { listed: CLASS_LABEL })).toEqual([DECLARED_GROUP]);
		expect(groupsOfRecords(classes, declaring, { of: classes[0] })).toEqual([recordGroup({ label: CLASS_LABEL, id: "l-0" }), DECLARED_GROUP]);
		const declared = { subject: "recipe", predicate: LinkRelations.NAME.rel, object: "recipe", namedGraph: DOMAIN_LABEL, accessLevel: Access.unrestricted, timestamp: 0 };
		expect(droppedByQuads([declared]).groups.has(DECLARED_GROUP)).toBe(true);
	});
});
