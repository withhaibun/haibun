import { describe, it, expect } from "vitest";
import * as z from "zod";
import { declareBlips, blipDeclarations, BlipRollup, alreadyDeclaredBlipRefusal } from "./blips.js";
import { recordBlip, undeclaredBlipRefusal } from "../pipelines/record-blip.js";
import { NAMES_WITHOUT_BLIP_KIND } from "../steps/pipelines/event-logger.js";
import { eventHubOfTest } from "../test/lib.js";
import type { THaibunEvent } from "./protocol.js";
import type { TWorld } from "../actuality/domains/world.js";
import { inCall, inStep, runInCall } from "./capability-context.js";

/** A world whose clock reads the time `at` holds. */
const make = (at: { now: number }) => {
	const eventLogger = eventHubOfTest();
	const world = { runtime: {}, eventLogger, clock: { now: () => at.now } } as unknown as TWorld;
	return { eventLogger, world };
};
const SCROLL = {
	name: "haibun.test.blips.scroll_adjust",
	instrument: "span-event" as const,
	description: "A view moved by itself after its scroll settled.",
	unit: "px",
	attributes: z.object({ view: z.string() }),
	dimensions: ["view"] as const,
};

describe("blips: fine-grained occurrences that actuality doesn't retain", () => {
	it("doesn't emit an event where the blip kind doesn't have a subscriber, so a caller can record on every frame", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		const narrated: THaibunEvent[] = [];
		// A subscriber without a kinds filter receives actuality's narration. It isn't a blip subscriber, so recording returns before any lookup.
		eventLogger.subscribe((e) => narrated.push(e));
		expect(() => recordBlip(world, "haibun.test.never.declared", 1)).not.toThrow();
		expect(narrated).toHaveLength(0);
	});

	it("delivers a recording to every blip subscriber with the seqPath of the step in flight", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		const seen: THaibunEvent[] = [];
		eventLogger.subscribe((e) => seen.push(e), { kinds: ["blip"] });
		runInCall(inStep(inCall(), { seqPath: "0.1.2.3", reportsAt: undefined }), () => recordBlip(world, SCROLL.name, 1, { view: "shu-document-column" }));
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({ kind: "blip", name: SCROLL.name, seqPath: "0.1.2.3", value: 1, attributes: { view: "shu-document-column" } });
	});

	it("doesn't reach a subscriber without a kinds filter, since blips share the event bus and not its subscribers", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		const narrated: THaibunEvent[] = [];
		const blips: THaibunEvent[] = [];
		eventLogger.subscribe((e) => narrated.push(e));
		eventLogger.subscribe((e) => blips.push(e), { kinds: ["blip"] });
		recordBlip(world, SCROLL.name, 1, { view: "a" });
		eventLogger.info("narration");
		expect(blips.map((e) => e.kind)).toEqual(["blip"]);
		expect(narrated.map((e) => e.kind)).toEqual(["log"]);
	});

	it("delivers only the names a subscriber's filter matches, by exact name or by dotted namespace", () => {
		const HTTP = { name: "haibun.test.blips-http.request", instrument: "span-event" as const, description: "An observed request completed." };
		declareBlips(SCROLL, HTTP);
		const { world, eventLogger } = make({ now: 0 });
		const seen: THaibunEvent[] = [];
		eventLogger.subscribe((e) => seen.push(e), { kinds: ["blip"], names: ["haibun.test.blips-http"] });
		recordBlip(world, SCROLL.name, 1, { view: "a" });
		recordBlip(world, HTTP.name);
		expect(seen.map((e) => (e.kind === "blip" ? e.name : e.kind))).toEqual([HTTP.name]);
	});

	it("returns before any lookup where a filter doesn't match the name, so recording an unwatched name runs one check", () => {
		const { world, eventLogger } = make({ now: 0 });
		eventLogger.subscribe(() => undefined, { kinds: ["blip"], names: ["haibun.test.blips-http"] });
		// The name is undeclared and doesn't match the filter, so recording returns before the declaration check.
		expect(() => recordBlip(world, "haibun.test.never.declared", 1)).not.toThrow();
	});

	it("refuses a names filter without the blip kind, since that subscriber wouldn't receive a blip", () => {
		const { eventLogger } = make({ now: 0 });
		expect(() => eventLogger.subscribe(() => undefined, { names: ["haibun.test.blips-http"] })).toThrow(NAMES_WITHOUT_BLIP_KIND);
	});

	it("refuses a name that isn't declared, so a call site doesn't add a name to the vocabulary", () => {
		const { world, eventLogger } = make({ now: 0 });
		eventLogger.subscribe(() => undefined, { kinds: ["blip"] });
		expect(() => recordBlip(world, "haibun.test.undeclared", 1)).toThrow(undeclaredBlipRefusal("haibun.test.undeclared"));
	});

	it("refuses attributes that don't match the declaration, so a misspelled attribute name fails at the call site", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		eventLogger.subscribe(() => undefined, { kinds: ["blip"] });
		expect(() => recordBlip(world, SCROLL.name, 1, { viewe: "typo" })).toThrow();
	});

	it("emits only the attributes the declaration names, so an undeclared key doesn't reach a subscriber", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		const seen: THaibunEvent[] = [];
		eventLogger.subscribe((e) => seen.push(e), { kinds: ["blip"] });
		recordBlip(world, SCROLL.name, 1, { view: "a", stray: "a whole response body" });
		const [blip] = seen;
		expect(blip?.kind === "blip" && blip.attributes).toEqual({ view: "a" });
	});

	it("refuses a recording that omits attributes the declaration requires", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		eventLogger.subscribe(() => undefined, { kinds: ["blip"] });
		expect(() => recordBlip(world, SCROLL.name, 1)).toThrow();
	});

	it("refuses to redeclare one name as two different declarations", () => {
		declareBlips(SCROLL);
		expect(() => declareBlips({ ...SCROLL, instrument: "counter", unit: "1" })).toThrow(alreadyDeclaredBlipRefusal(SCROLL.name));
		expect(() => declareBlips(SCROLL)).not.toThrow(); // the same shape again is the same declaration
	});

	it("refuses a second attribute schema under one name, since that schema would drop or reject the first caller's attributes", () => {
		declareBlips(SCROLL);
		// Every other field matches. Only the schema differs, and the schema determines which attributes are emitted.
		expect(() => declareBlips({ ...SCROLL, attributes: z.object({ view: z.string(), extra: z.string() }) })).toThrow(alreadyDeclaredBlipRefusal(SCROLL.name));
	});

	it("accepts an equivalent schema written twice, since the two produce the same JSON Schema", () => {
		declareBlips(SCROLL);
		expect(() => declareBlips({ ...SCROLL, attributes: z.object({ view: z.string() }) })).not.toThrow();
	});

	it("refuses a second schema that JSON Schema can't represent, since the two declarations can't be compared", () => {
		const opaque = { ...SCROLL, name: "haibun.test.opaque", attributes: z.string().transform((s) => ({ length: s.length })) };
		declareBlips(opaque);
		expect(() => declareBlips({ ...opaque, attributes: z.string().transform((s) => ({ length: s.length })) })).toThrow(alreadyDeclaredBlipRefusal(opaque.name));
		expect(() => declareBlips(opaque)).not.toThrow(); // the same schema is still the same declaration
	});

	it("publishes its declarations, so an exporter builds instruments and a reader lists what actuality records", () => {
		declareBlips(SCROLL);
		const found = blipDeclarations().find((d) => d.name === SCROLL.name);
		expect(found).toMatchObject({ instrument: "span-event", unit: "px", dimensions: ["view"] });
	});

	it("carries the declaring site of a declaration that sets origin, and keeps it through a same-shape redeclaration", () => {
		declareBlips({ ...SCROLL, name: "haibun.test.with.origin", origin: true });
		declareBlips(SCROLL);
		const traced = blipDeclarations().find((d) => d.name === "haibun.test.with.origin");
		// The declaring site is this test file, and a reader passes that path to a source tool.
		expect(traced?.declaredAt).toMatch(/blips\.test\.[jt]s:\d+$/);
		declareBlips({ ...SCROLL, name: "haibun.test.with.origin", origin: true });
		expect(blipDeclarations().find((d) => d.name === "haibun.test.with.origin")?.declaredAt).toBe(traced?.declaredAt);
		expect(blipDeclarations().find((d) => d.name === SCROLL.name)?.declaredAt).toBeUndefined();
	});

	it("stops delivering to a subscriber once it detaches", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		const seen: THaibunEvent[] = [];
		const cb = (e: THaibunEvent) => seen.push(e);
		eventLogger.subscribe(cb, { kinds: ["blip"] });
		recordBlip(world, SCROLL.name, 1, { view: "a" });
		eventLogger.unsubscribe(cb);
		recordBlip(world, SCROLL.name, 2, { view: "a" });
		expect(seen.map((e) => (e.kind === "blip" ? e.value : undefined))).toEqual([1]);
	});
});

describe("blip rollup: the aggregating listener", () => {
	const HTTP = { name: "haibun.test.blips-http.request", instrument: "span-event" as const, description: "An observed request completed." };

	it("counts occurrences per name while attached, as the blips domain's members", () => {
		declareBlips(SCROLL, HTTP);
		const { world, eventLogger } = make({ now: 0 });
		const rollup = new BlipRollup();
		rollup.attach(eventLogger);
		recordBlip(world, SCROLL.name, 1, { view: "a" });
		recordBlip(world, SCROLL.name, 2, { view: "a" });
		recordBlip(world, HTTP.name);
		expect(rollup.members(0)).toEqual([
			{ id: SCROLL.name, count: 2 },
			{ id: HTTP.name, count: 1 },
		]);
	});

	it("returns the names first recorded at or before the quantifier's start", () => {
		declareBlips(SCROLL, HTTP);
		const at = { now: 10 };
		const { world, eventLogger } = make(at);
		const rollup = new BlipRollup();
		rollup.attach(eventLogger);
		recordBlip(world, SCROLL.name, 1, { view: "a" });
		at.now = 20;
		recordBlip(world, HTTP.name);
		recordBlip(world, SCROLL.name, 2, { view: "a" });
		expect(rollup.members(10)).toEqual([{ id: SCROLL.name, count: 2 }]);
		expect(rollup.members(9)).toEqual([]);
	});

	it("subscribes to the logger it is given and unsubscribes from the earlier one, so an actuality that didn't detach doesn't stop the next one's counts", () => {
		declareBlips(SCROLL);
		const first = make({ now: 0 });
		const rollup = new BlipRollup();
		rollup.attach(first.eventLogger);
		recordBlip(first.world, SCROLL.name, 1, { view: "a" });
		// The actuality ends without detaching, as a throw out of the feature loop would leave it.
		const second = make({ now: 0 });
		rollup.attach(second.eventLogger);
		expect(first.eventLogger.hasSubscribers("blip")).toBe(false);
		expect(rollup.members(0)).toEqual([]); // the counts start empty and don't include the previous actuality's counts
		recordBlip(second.world, SCROLL.name, 1, { view: "a" });
		expect(rollup.members(0)).toEqual([{ id: SCROLL.name, count: 1 }]);
	});

	it("clears on reset and stops counting on detach, so recording returns after one check again", () => {
		declareBlips(SCROLL);
		const { world, eventLogger } = make({ now: 0 });
		const rollup = new BlipRollup();
		rollup.attach(eventLogger);
		recordBlip(world, SCROLL.name, 1, { view: "a" });
		expect(rollup.members(0)).toEqual([{ id: SCROLL.name, count: 1 }]);
		rollup.reset();
		expect(rollup.members(0)).toEqual([]);
		rollup.detach();
		expect(eventLogger.hasSubscribers("blip")).toBe(false);
		recordBlip(world, SCROLL.name, 2, { view: "a" });
		expect(rollup.members(0)).toEqual([]);
	});
});
