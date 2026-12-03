import { describe, expect, it } from "vitest";
import { RefusedCall } from "../transport/domains/rpc-wire.js";
import { admitOpening, callerAt, runInCall } from "./capability-context.js";
import { CAVEAT_TYPE, CAVEATED_ACTION, CaveatsSchema, exercises, refusingCaveat, type TCaveat } from "./caveats.js";

const LOOPBACK: TCaveat = { type: CAVEAT_TYPE.host, host: ["127.0.0.1"] };
const PORTS: TCaveat = { type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 };
const NODE: TCaveat = { type: CAVEAT_TYPE.executable, executable: ["node"] };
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
		const origin: TCaveat = { type: CAVEAT_TYPE.host, host: ["https://peer.example:8443"] };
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
});
