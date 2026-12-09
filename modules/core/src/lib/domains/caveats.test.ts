import { describe, expect, it } from "vitest";
import { RefusedCall } from "../transport/domains/rpc-wire.js";
import { admitOpening, callerAt, confinedCall, runInCall } from "./capability-context.js";
import { CAVEAT_TYPE, CAVEATED_ACTION, CaveatsSchema, chainHolder, exercises, HOLDER_KIND, holderCaveat, refusingCaveat, type TCaveat, type TOpeningCaveat } from "./caveats.js";

const LOOPBACK: TOpeningCaveat = { type: CAVEAT_TYPE.host, host: ["127.0.0.1"] };
const PORTS: TOpeningCaveat = { type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 };
const NODE: TOpeningCaveat = { type: CAVEAT_TYPE.executable, executable: ["node"] };
const CAVEATS = [LOOPBACK, PORTS, NODE];

describe("a caveat of a capability (review C2)", () => {
	it("admits a bind on the host and in the ports it names, and refuses one outside them", () => {
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.listen, what: "a server", host: "127.0.0.1", port: 8080 })).toBeUndefined();
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.listen, what: "a server", host: "0.0.0.0", port: 8080 })).toEqual(LOOPBACK);
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.listen, what: "a server", host: "127.0.0.1", port: 9000 })).toEqual(PORTS);
	});

	it("checks a process start's executable by its name, and leaves a bind's check to the kinds a bind exercises", () => {
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.spawn, what: "an instance", executable: "/usr/local/bin/node" })).toBeUndefined();
		expect(refusingCaveat(CAVEATS, { action: CAVEATED_ACTION.spawn, what: "a container", executable: "docker" })).toEqual(NODE);
		expect(refusingCaveat([NODE], { action: CAVEATED_ACTION.listen, what: "a server", host: "0.0.0.0", port: 1 }), "an executable caveat doesn't bear on a bind").toBeUndefined();
	});

	it("reads a host caveat's origin with its port", () => {
		const origin: TOpeningCaveat = { type: CAVEAT_TYPE.host, host: ["https://peer.example:8443"] };
		expect(refusingCaveat([origin], { action: CAVEATED_ACTION.egress, what: "a fetch", host: "peer.example", port: 8443 })).toBeUndefined();
		expect(refusingCaveat([origin], { action: CAVEATED_ACTION.egress, what: "a fetch", host: "peer.example", port: 443 })).toEqual(origin);
	});

	it("reads one caveat or a list, refuses an unknown type or a range whose ends cross, and states which kinds an action exercises", () => {
		expect(CaveatsSchema.parse(LOOPBACK)).toEqual([LOOPBACK]);
		expect(CaveatsSchema.safeParse([{ type: "ValidWhileTrue" }]).success).toBe(false);
		expect(CaveatsSchema.safeParse({ type: CAVEAT_TYPE.portRange, from: 9000, to: 8000 }).success).toBe(false);
		expect(exercises(["read"], CAVEAT_TYPE.host)).toBe(false);
		expect(exercises([CAVEATED_ACTION.spawn], CAVEAT_TYPE.executable)).toBe(true);
	});

	it("refuses an opening inside a call whose caveats don't admit it, naming the caveat, and admits it outside a caveated call", () => {
		const opening = { action: CAVEATED_ACTION.listen, what: "the web server for a test", host: "0.0.0.0", port: 8080 };
		expect(() => admitOpening(opening)).not.toThrow();
		const caveated = callerAt({ held: [CAVEATED_ACTION.listen], principal: "did:key:holder", caveats: [LOOPBACK] });
		expect(() => runInCall(caveated, () => admitOpening(opening))).toThrow(RefusedCall);
		expect(() => runInCall(caveated, () => admitOpening(opening))).toThrow(
			"the web server for a test (Listen of host 0.0.0.0, port 8080) is refused by the capability's HostCaveat",
		);
	});

	it("applies a caveat of the enclosing call and one of a capability presented inside it, each refusing what it doesn't admit", () => {
		const within = confinedCall(callerAt({ held: [CAVEATED_ACTION.listen], principal: "did:key:holder", caveats: [LOOPBACK] }), { caveats: [PORTS] });
		if ("refused" in within) throw new Error(within.refused);
		const listen = (host: string, port: number) => () => runInCall(within, () => admitOpening({ action: CAVEATED_ACTION.listen, what: "a server", host, port }));
		expect(listen("127.0.0.1", 8080)).not.toThrow();
		expect(listen("0.0.0.0", 8080), "the enclosing call's host caveat").toThrow("HostCaveat");
		expect(listen("127.0.0.1", 9000), "the presented capability's port caveat").toThrow("PortRangeCaveat");
	});
});

describe("the kind of agent that holds a chain", () => {
	const PERSON = holderCaveat(HOLDER_KIND.person);
	const AGENT = holderCaveat(HOLDER_KIND.agent);
	const link = (id: string, ...caveats: TCaveat[]) => ({ id, caveats });

	it("is a person's key where each delegation states a person, as a paired page key, an owner key and a second device's key do", () => {
		expect(chainHolder([link("urn:cap:page", PERSON)]), "a paired page key or an owner key").toEqual({ holder: HOLDER_KIND.person });
		expect(chainHolder([link("urn:cap:owner", PERSON), link("urn:cap:second-device", PERSON, LOOPBACK)]), "a second device beneath a person's key").toEqual({
			holder: HOLDER_KIND.person,
		});
	});

	it("is a software agent's where a delegation doesn't state a holder, where the chain doesn't hold a delegation, or where a delegation states software", () => {
		expect(chainHolder([link("urn:cap:unstated")]), "a delegation that doesn't state a holder").toEqual({ holder: HOLDER_KIND.agent });
		expect(chainHolder([link("urn:cap:unstated"), link("urn:cap:device", PERSON)]), "a person beneath a delegation that doesn't state one").toEqual({ holder: HOLDER_KIND.agent });
		expect(chainHolder([]), "a key's own root").toEqual({ holder: HOLDER_KIND.agent });
		expect(chainHolder([link("urn:cap:page", PERSON), link("urn:cap:turn", AGENT)]), "a turn's key beneath a person's key").toEqual({ holder: HOLDER_KIND.agent });
		expect(chainHolder([link("urn:cap:instance", AGENT)]), "the instance's own key").toEqual({ holder: HOLDER_KIND.agent });
	});

	it("refuses a chain where a delegation states a person beneath a software agent, or one delegation states both", () => {
		expect(chainHolder([link("urn:cap:page", PERSON), link("urn:cap:turn", AGENT), link("urn:cap:again", PERSON)])).toEqual({
			refused: "capability urn:cap:again states a person as its holder beneath urn:cap:turn, which states a software agent, and a delegation only narrows",
		});
		expect(chainHolder([link("urn:cap:both", PERSON, AGENT)])).toEqual({
			refused: "capability urn:cap:both states both a person and a software agent as its holder, and a delegation states one",
		});
	});

	it("reads a holder's caveat under every action", () => {
		expect(exercises(["read"], CAVEAT_TYPE.holder)).toBe(true);
		expect(CaveatsSchema.parse([PERSON])).toEqual([PERSON]);
		expect(CaveatsSchema.safeParse({ type: CAVEAT_TYPE.holder, holder: "prov:Organization" }).success).toBe(false);
	});
});
