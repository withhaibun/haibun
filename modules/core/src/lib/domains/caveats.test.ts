import { describe, expect, it } from "vitest";
import { requestRemedy } from "../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "./refusal.js";
import { admitOpening, callerAt, confinedCall, openingOutsideCaveatRefusal, runInCall } from "./capability-context.js";
import {
	CAVEAT_CLASS_OF,
	CAVEAT_TYPE,
	CAVEATED_ACTION,
	CaveatsSchema,
	chainHolder,
	exercises,
	HOLDER_KIND,
	holderCaveat,
	restatedCaveatsOf,
	provenByOf,
	refusingCaveat,
	useLimitsOf,
	type TCaveat,
	type TOpeningCaveat,
	type TPresenceRead,
} from "./caveats.js";

const LOOPBACK: TOpeningCaveat = { type: CAVEAT_TYPE.host, host: ["127.0.0.1"] };
const PORTS: TOpeningCaveat = { type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 };
const NODE: TOpeningCaveat = { type: CAVEAT_TYPE.executable, executable: ["node"] };
const CAVEATS = [LOOPBACK, PORTS, NODE];

describe("a caveat of a capability (review C2)", () => {
	it("admits a bind on the host and in the ports it names, and refuses one outside them", () => {
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.listen, what: "a server", host: "127.0.0.1", port: 8080 })).toBeUndefined();
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.listen, what: "a server", host: "0.0.0.0", port: 8080 })).toEqual({
			caveat: LOOPBACK,
			stated: "0.0.0.0:8080",
			held: "127.0.0.1",
		});
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.listen, what: "a server", host: "127.0.0.1", port: 9000 })).toEqual({
			caveat: PORTS,
			stated: "9000",
			held: "8000 to 8099",
		});
	});

	it("checks a process start's executable by its name, and leaves a bind's check to the kinds a bind exercises", () => {
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.spawn, what: "an instance", executable: "/usr/local/bin/node" })).toBeUndefined();
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.spawn, what: "a container", executable: "docker" })).toEqual({ caveat: NODE, stated: "docker", held: "node" });
		expect(refusingCaveat([NODE], { action: CAVEATED_ACTION.listen, what: "a server", host: "0.0.0.0", port: 1 }), "an executable caveat doesn't bear on a bind").toBeUndefined();
	});

	it("reads a host caveat's origin with its port", () => {
		const origin: TOpeningCaveat = { type: CAVEAT_TYPE.host, host: ["https://peer.example:8443"] };
		expect(refusingCaveat([origin], { action: CAVEATED_ACTION.egress, what: "a fetch", host: "peer.example", port: 8443 })).toBeUndefined();
		expect(refusingCaveat([origin], { action: CAVEATED_ACTION.egress, what: "a fetch", host: "peer.example", port: 443 })).toMatchObject({
			caveat: origin,
			stated: "peer.example:443",
		});
	});

	it("reads an origin without a port at its scheme's default port, an IPv6 host with or without its brackets, and an entry that isn't an address as a host", () => {
		const admitted = (entry: string, host: string, port: number) =>
			refusingCaveat([{ type: CAVEAT_TYPE.host, host: [entry] }], { action: CAVEATED_ACTION.egress, what: "a fetch", host, port }) === undefined;
		expect([443, 5432].map((port) => admitted("https://peer.example", "peer.example", port))).toEqual([true, false]);
		for (const entry of ["http://[::1]:8080", "[::1]", "::1"]) expect(admitted(entry, "::1", 8080), entry).toBe(true);
		expect(
			[8080, 80].map((port) => admitted("Peer.example", "peer.example", port)),
			"a host names each of its ports",
		).toEqual([true, true]);
		expect(
			[8080, 80].map((port) => admitted("peer.example:8080", "peer.example", port)),
			"a host with a port names that port, as an entry of READS_HOSTS does",
		).toEqual([true, false]);
		expect([admitted("10.0.0.0/8", "10.1.2.3", 80), admitted("10.0.0.0/8", "11.1.2.3", 80)], "a range names the addresses within it").toEqual([true, false]);
		expect(admitted("not a host", "peer.example", 80), "an entry that isn't a host names none").toBe(false);
	});

	it("reads one caveat or a list, refuses an unknown type or a range whose ends cross, and states which kinds an action exercises", () => {
		expect(CaveatsSchema.parse(LOOPBACK)).toEqual([LOOPBACK]);
		expect(CaveatsSchema.safeParse([{ type: "ValidWhileTrue" }]).success).toBe(false);
		expect(CaveatsSchema.safeParse({ type: CAVEAT_TYPE.portRange, from: 9000, to: 8000 }).success).toBe(false);
		expect(exercises(["read"], CAVEAT_TYPE.host)).toBe(false);
		expect(exercises([CAVEATED_ACTION.spawn], CAVEAT_TYPE.executable)).toBe(true);
	});

	it("refuses an opening inside a call whose caveats don't admit it, with the caveat as the bound it exceeds and a request of the action as its remedy", () => {
		const opening = { action: CAVEATED_ACTION.listen, what: "the web server for a test", host: "0.0.0.0", port: 8080 };
		expect(() => admitOpening(opening)).not.toThrow();
		const caveated = callerAt({ held: [CAVEATED_ACTION.listen], principal: "did:key:holder", caveats: [LOOPBACK] });
		const refused = { cause: REFUSAL_CAUSE.exceeds, bound: CAVEAT_TYPE.host, stated: "0.0.0.0:8080", held: "127.0.0.1" };
		expect(() => runInCall(caveated, () => admitOpening(opening))).toThrow(expect.objectContaining({ refused, remedy: requestRemedy(CAVEATED_ACTION.listen) }));
		expect(() => runInCall(caveated, () => admitOpening(opening))).toThrow(openingOutsideCaveatRefusal(opening, LOOPBACK));
	});

	it("applies a caveat of the enclosing call and one of a capability presented inside it, each refusing what it doesn't admit", () => {
		const within = confinedCall(callerAt({ held: [CAVEATED_ACTION.listen], principal: "did:key:holder", caveats: [LOOPBACK] }), {
			held: [CAVEATED_ACTION.listen],
			caveats: [PORTS],
		});
		if ("refused" in within) throw new Error(within.refused);
		const listen = (host: string, port: number) => () => runInCall(within, () => admitOpening({ action: CAVEATED_ACTION.listen, what: "a server", host, port }));
		expect(listen("127.0.0.1", 8080)).not.toThrow();
		expect(listen("0.0.0.0", 8080), "the enclosing call's host caveat").toThrow(
			openingOutsideCaveatRefusal({ action: CAVEATED_ACTION.listen, what: "a server", host: "0.0.0.0", port: 8080 }, LOOPBACK),
		);
		expect(listen("127.0.0.1", 9000), "the presented capability's port caveat").toThrow(
			openingOutsideCaveatRefusal({ action: CAVEATED_ACTION.listen, what: "a server", host: "127.0.0.1", port: 9000 }, PORTS),
		);
	});
});

describe("a caveat that limits a use", () => {
	const steps = (...step: string[]) => ({ type: CAVEAT_TYPE.step, step });
	const partOf = (whole: string) => ({ type: CAVEAT_TYPE.partOf, partOf: whole });
	const [READS, WRITES, LISTS] = ["Notes-read", "Notes-write", "Notes-list"];
	const [CONVERSATION, TURN] = ["https://own.example/records/Conversation/c1", "https://own.example/records/Turn/t1"];

	it("leaves the steps that every step caveat of the chain names, and each whole that a use is part of", () => {
		expect(useLimitsOf([])).toBeUndefined();
		expect(useLimitsOf([steps(READS, WRITES), steps(WRITES, LISTS)])).toEqual({ steps: [WRITES] });
		expect(useLimitsOf([steps(READS), steps(WRITES)]), "two that name no step in common allow none").toEqual({ steps: [] });
		expect(useLimitsOf([partOf(CONVERSATION), partOf(TURN), partOf(CONVERSATION)])).toEqual({ partOf: [CONVERSATION, TURN] });
	});

	it("bears on every action, and a delegation restates it with the caveats of what a step opens", () => {
		for (const type of [CAVEAT_TYPE.step, CAVEAT_TYPE.partOf]) expect(exercises(["read"], type), type).toBe(true);
		const caveat = [steps(READS), LOOPBACK, holderCaveat(HOLDER_KIND.agent), partOf(TURN)];
		expect(restatedCaveatsOf({ caveat })).toEqual([steps(READS), LOOPBACK, partOf(TURN)]);
	});

	it("is refused where it names no step or no whole", () => {
		expect(CaveatsSchema.safeParse(steps()).success).toBe(false);
		expect(CaveatsSchema.safeParse(partOf("")).success).toBe(false);
	});
});

describe("the kind of agent that holds a chain", () => {
	const PASSKEY = "did:key:zDnaePasskey";
	const PAGE = "did:key:zDnaePage";
	const ASSERTION = "urn:webauthn:assertion:page";
	const PERSON: TCaveat = { type: CAVEAT_TYPE.holder, holder: HOLDER_KIND.person, provenBy: ASSERTION };
	const AGENT = holderCaveat(HOLDER_KIND.agent);
	const link = (id: string, controller: string, ...caveats: TCaveat[]) => ({ id, controller, caveats });
	const VERIFIED = new Map<string, TPresenceRead>([[ASSERTION, { person: PASSKEY, controller: PAGE }]]);

	it("is a person's where each delegation states a person whose assertion verifies now for the key it names", () => {
		expect(provenByOf([link("urn:cap:page", PAGE, PERSON)])).toEqual([ASSERTION]);
		expect(chainHolder([link("urn:cap:page", PAGE, PERSON)], VERIFIED), "a page paired with a passkey").toEqual({
			holder: HOLDER_KIND.person,
			person: PASSKEY,
			provenBy: ASSERTION,
		});
	});

	it("is a software agent's, stating why, where a person's assertion doesn't verify now or bound another key", () => {
		const revoked = new Map<string, TPresenceRead>([[ASSERTION, { unproven: "whose credential was revoked" }]]);
		expect(chainHolder([link("urn:cap:page", PAGE, PERSON)], revoked), "a revoked credential").toEqual({
			holder: HOLDER_KIND.agent,
			unproven: `capability urn:cap:page states a person proven by ${ASSERTION}, whose credential was revoked`,
		});
		expect(chainHolder([link("urn:cap:other", "did:key:zDnaeOther", PERSON)], VERIFIED), "a delegation to a key the assertion didn't bind").toEqual({
			holder: HOLDER_KIND.agent,
			unproven: `capability urn:cap:other names did:key:zDnaeOther, and the assertion ${ASSERTION} bound ${PAGE}`,
		});
		expect(chainHolder([link("urn:cap:page", PAGE, PERSON)], new Map()), "a proof that wasn't read").toMatchObject({ holder: HOLDER_KIND.agent });
	});

	it("is a software agent's where a delegation doesn't state a holder, where the chain doesn't hold a delegation, or where a delegation states software", () => {
		expect(chainHolder([link("urn:cap:unstated", PAGE)], VERIFIED), "a delegation that doesn't state a holder").toEqual({ holder: HOLDER_KIND.agent });
		expect(chainHolder([link("urn:cap:unstated", PAGE), link("urn:cap:device", PAGE, PERSON)], VERIFIED), "a person beneath one that doesn't state one").toEqual({
			holder: HOLDER_KIND.agent,
		});
		expect(chainHolder([], VERIFIED), "a key's own root").toEqual({ holder: HOLDER_KIND.agent });
		expect(chainHolder([link("urn:cap:page", PAGE, PERSON), link("urn:cap:turn", "did:key:turn", AGENT)], VERIFIED), "a turn's key beneath a person's").toEqual({
			holder: HOLDER_KIND.agent,
		});
		expect(chainHolder([link("urn:cap:instance", PAGE, AGENT)], VERIFIED), "the instance's own key").toEqual({ holder: HOLDER_KIND.agent });
	});

	it("refuses a chain where a delegation states a person beneath a software agent, or one delegation states both", () => {
		expect(chainHolder([link("urn:cap:page", PAGE, PERSON), link("urn:cap:turn", "did:key:turn", AGENT), link("urn:cap:again", PAGE, PERSON)], VERIFIED)).toEqual({
			refused:
				"capability urn:cap:again gives a person as its holder, but it is delegated from urn:cap:turn, whose holder is a software agent. A delegation can only narrow its parent",
		});
		expect(chainHolder([link("urn:cap:both", PAGE, PERSON, AGENT)], VERIFIED)).toEqual({
			refused: "capability urn:cap:both gives both a person and a software agent as its holder, and a delegation can have only one kind of holder",
		});
	});

	it("restates no caveat of a capability that has none, and refuses one with a caveat this module can't read", () => {
		expect(restatedCaveatsOf({})).toEqual([]);
		expect(() => restatedCaveatsOf({ caveat: [LOOPBACK, { type: "ValidWhileTrue" }] })).toThrow();
	});

	it("reads a holder's caveat under every action, and refuses a person without the proof of an assertion", () => {
		expect(exercises(["read"], CAVEAT_TYPE.holder)).toBe(true);
		expect(exercises(["read"], CAVEAT_TYPE.action), "as a caveat of the actions a holder may take does").toBe(true);
		const stated = {
			caveat: [
				{ type: CAVEAT_TYPE.action, action: ["read"] },
				{ type: CAVEAT_TYPE.host, host: ["a.example"] },
			],
		};
		expect(restatedCaveatsOf(stated), "and it isn't a caveat of what a step opens, so a delegation doesn't restate it as one").toEqual([
			{ type: CAVEAT_TYPE.host, host: ["a.example"] },
		]);
		expect(Object.keys(CAVEAT_CLASS_OF).sort(), "each type of caveat states its class").toEqual(Object.values(CAVEAT_TYPE).sort());
		expect(CaveatsSchema.parse([PERSON])).toEqual([PERSON]);
		expect(CaveatsSchema.safeParse({ type: CAVEAT_TYPE.holder, holder: HOLDER_KIND.person }).success, "a person stated without a proof").toBe(false);
		expect(CaveatsSchema.safeParse({ type: CAVEAT_TYPE.holder, holder: "prov:Organization" }).success).toBe(false);
	});
});
