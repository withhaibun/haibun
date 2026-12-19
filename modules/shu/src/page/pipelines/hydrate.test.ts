// @vitest-environment jsdom
/**
 * A served page and a page that carries a record of actuality both hold a hydration element. The record distinguishes them:
 * a page that carries one isn't served by a site, and a served page states the settings its deployment wrote.
 */
import { HYDRATION_ID } from "../../domains/elements.js";
import { describe, it, expect, beforeEach } from "vitest";
import { HYDRATION_MISMATCH_SAID, SETTINGS_NOT_SERVED_REFUSAL } from "./hydrate.js";
import {
	deploymentAskToolLimit,
	deploymentEmbedderOrigin,
	deploymentStreamReconnectMs,
	hydrateFromDom,
	isOffline,
	responseTimeoutMs,
	pageBuild,
} from "../controllers/hydration-controller.js";
import { hydrate, PAGE_ACTUALITY, SERVED_SETTINGS, servedWith } from "../../test/setup.js";
import { HydrationSchema, RESPONSE_TIMEOUT_MS } from "../../domains/hydration.js";
import { CACHE_SHAPE } from "../client-cache/ports.js";
import { measureResponse, statedAgainst } from "@haibun/core/lib/test/response-size.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { type TQuad } from "@haibun/core/lib/quad-types.js";

/** A refusal of a hydration whose schema refuses `field`, which errorDetail states after the statement of the mismatch. */
const refusingField = (field: string) => expect.objectContaining({ message: expect.stringMatching(new RegExp(`${HYDRATION_MISMATCH_SAID}: .*${field}`)) });

/** A record of actuality a test page carries. */
const CARRIED = { shape: CACHE_SHAPE, actuality: "r1", quads: [] };

function setHydration(payload: unknown): void {
	document.head.innerHTML = "";
	document.body.innerHTML = "";
	hydrate(payload);
}

describe("a page that carries a record of actuality doesn't have a site behind it", () => {
	beforeEach(() => {
		document.head.innerHTML = "";
		document.body.innerHTML = "";
	});

	it("reports so where the page carries a record", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, cache: CARRIED });
		hydrateFromDom();
		expect(isOffline()).toBe(true);
	});

	it("doesn't report so for a page a site served", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, settings: SERVED_SETTINGS });
		hydrateFromDom();
		expect(isOffline()).toBe(false);
	});

	it("doesn't report so where the page doesn't hold a hydration element", () => {
		hydrateFromDom();
		expect(isOffline()).toBe(false);
	});

	// The element holds the whole record as one string. Parsing it is its one reader, so the text goes: left in the
	// document it would hold a second copy of actuality beside the objects parsed from it.
	it("doesn't keep the record in the document once it parses it", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, cache: CARRIED });
		hydrateFromDom();
		expect(document.getElementById(HYDRATION_ID)?.textContent).toBe("");
		expect(isOffline()).toBe(true);
	});

	it("refuses a hydration its schema refuses, and names each field", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, cache: { shape: "run-indexed-events/1", run: "r1", events: [] } });
		expect(() => hydrateFromDom()).toThrow(refusingField("cache"));
		setHydration({ actualityId: PAGE_ACTUALITY, settings: servedWith({ streamReconnectAfterMs: 0 }) });
		expect(() => hydrateFromDom(), "a timing the page can't apply is refused at the page's start").toThrow(refusingField("streamReconnectAfterMs"));
		setHydration({ actualityId: PAGE_ACTUALITY, settings: { responseTimeoutMs: 250 } });
		expect(() => hydrateFromDom(), "a served page states every setting a deployment writes").toThrow(refusingField("allowedWithoutDelegation"));
	});
});

// Each hydration is the whole element's text, so its bytes are what a page is sent before it reads a call. The bound is the
// measurement of 2026-12-11 with 22% and 17% headroom: a page a site serves is sent 262 bytes, and a page that carries a record
// of actuality of two records and one view's product is sent 1,022. Neither states a shared document: the page reads the
// `@context` at its own address, as docs/hypermedia-design.md, "What a response carries", states.
const HYDRATION_BOUND = { served: { bytes: 320, repeats: 0 }, carried: { bytes: 1_200, repeats: 0 } };
/** The quads of the record of actuality a page carries in this file's bound: two records, each with its fields. */
const CARRIED_QUADS: TQuad[] = [
	{ accessLevel: Access.private, subject: "c-1", predicate: "id", object: "c-1", namedGraph: "Note", timestamp: 1 },
	{ accessLevel: Access.private, subject: "c-1", predicate: "content", object: "a note the page holds", namedGraph: "Note", timestamp: 1 },
	{ accessLevel: Access.private, subject: "c-1", predicate: "generatedAtTime", object: "2026-01-01T00:00:00.000Z", namedGraph: "Note", timestamp: 1 },
	{ accessLevel: Access.private, subject: "m-1", predicate: "id", object: "m-1@example.com", namedGraph: "Email", timestamp: 1 },
	{ accessLevel: Access.private, subject: "m-1", predicate: "subject", object: "the message the page holds", namedGraph: "Email", timestamp: 1 },
	{ accessLevel: Access.private, subject: "m-1", predicate: "generatedAtTime", object: "2026-01-01T00:00:00.000Z", namedGraph: "Email", timestamp: 1 },
];

describe("what the page's hydration element sends", () => {
	it("states its bytes and the shared documents it repeats, within the bound of the page it is served into", () => {
		const served = HydrationSchema.parse({ actualityId: PAGE_ACTUALITY, settings: SERVED_SETTINGS });
		const carried = HydrationSchema.parse({
			actualityId: PAGE_ACTUALITY,
			cache: { shape: CACHE_SHAPE, actuality: "r1", registry: { steps: [] }, quads: CARRIED_QUADS },
			viewProducts: { "GraphSourceStepper-getClusteredQuads": { quads: [], clusters: [], site: null } },
		});
		for (const [page, hydration, bound] of [
			["a page a site served", served, HYDRATION_BOUND.served],
			["a page that carries a record of actuality", carried, HYDRATION_BOUND.carried],
		] as const) {
			const stated = statedAgainst(`${page}'s hydration element`, measureResponse(hydration), bound);
			expect(stated.bytes, stated.message).toBeLessThanOrEqual(bound.bytes);
			expect(stated.repeats, stated.message).toBeLessThanOrEqual(bound.repeats);
		}
	});
});

describe("what a deployment sets", () => {
	beforeEach(() => {
		document.head.innerHTML = "";
		document.body.innerHTML = "";
	});

	it("returns the timings, the embedding page's origin and the rounds an ask starts with, as the deployment set them", () => {
		setHydration({
			actualityId: PAGE_ACTUALITY,
			settings: servedWith({ streamReconnectAfterMs: 500, responseTimeoutMs: 250, embedderOrigin: "chrome-extension://abcdefghijklmnop", askToolLimit: 7 }),
		});
		hydrateFromDom();
		expect(deploymentStreamReconnectMs()).toBe(500);
		expect(responseTimeoutMs()).toBe(250);
		expect(deploymentEmbedderOrigin()).toBe("chrome-extension://abcdefghijklmnop");
		expect(deploymentAskToolLimit()).toBe(7);
	});

	it("returns undefined for the embedding page's origin where the deployment doesn't let a page embed shu", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, settings: SERVED_SETTINGS });
		hydrateFromDom();
		expect(deploymentEmbedderOrigin()).toBeUndefined();
	});

	it("states the build the page's code is from, which a page that didn't start shows", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, settings: servedWith({ build: { version: "4.0.0", builtAt: "2026-09-30T12:00:00.000Z" } }) });
		hydrateFromDom();
		expect(pageBuild()).toBe("haibun 4.0.0, page code built 2026-09-30T12:00:00.000Z");
	});

	it("throws for a setting of a page a site didn't serve, and names what writes the settings", () => {
		setHydration({ actualityId: PAGE_ACTUALITY, cache: CARRIED });
		hydrateFromDom();
		expect(() => responseTimeoutMs()).toThrow(SETTINGS_NOT_SERVED_REFUSAL);
	});

	it("allows far more than a read takes, which is what makes a timeout a sign of a site that stopped responding", () => {
		// Measured: a page read over eight thousand messages takes 10ms on average and 64ms at the ninety-fifth percentile,
		// the consumer holds its queries to 200ms, and the slowest read either repository measures takes 727ms.
		expect(RESPONSE_TIMEOUT_MS).toBeGreaterThan(727 * 10);
	});
});
