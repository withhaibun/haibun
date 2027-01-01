import { describe, expect, it } from "vitest";
import { CAVEAT_TYPE, CAVEATED_ACTION, type TOpeningCaveat } from "@haibun/core/lib/domains/caveats.js";
import { NamedActionSchema } from "@haibun/core/lib/domains/actions.js";
import { apartRefusal, runConfirming } from "@haibun/core/lib/domains/capability-context.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import { caveatRefusal, inPrivateTurn, LOOPBACK_CAVEAT, underCaveat } from "@haibun/core/lib/test/lib.js";
import { CONTAINER_ENGINE, CONTAINER_LABEL, CONTAINER_READY } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";
import { addressInUseRefusal, containerNameTakenRefusal, containerNotReadyRefusal, containerStoppedRefusal, FeatureContainers } from "./containers.js";

const SPEC = { name: "peer", image: "example/peer:1.0.0", environment: { PEER_PORT: "8090" }, ready: "http://127.0.0.1:8090/ready" };

/** Ports whose address returns a success status after `succeedsAfter` GETs of a started container, holding each call and each line logged, on a
 *  clock whose wait moves its time. A name holds a container of `labels` before the start, and the started container until a removal or until it
 *  `stops`. The address responds before the start where another process `occupies` it. */
function recorded(succeedsAfter: number, labels?: Record<string, string> | null, stops = false, occupies = false) {
	const calls: [string, ...unknown[]][] = [];
	const logged: string[] = [];
	let now = 0;
	let reads = 0;
	let held = labels;
	const ports: TContainerPorts = {
		containers: {
			start: (spec) => {
				calls.push(["start", spec]);
				held = stops ? undefined : { [CONTAINER_LABEL]: spec.name };
				return Promise.resolve();
			},
			exec: async (name, command) => (calls.push(["exec", name, command]), { stdout: "done" }),
			remove: (name) => {
				calls.push(["remove", name]);
				held = undefined;
				return Promise.resolve();
			},
			labelsOf: async () => held,
			succeeds: async () => (calls.some(([call]) => call === "start") ? ++reads > succeedsAfter : occupies),
			engineVersion: async () => "29.0.0",
		},
		clock: { now: () => now, wait: async (ms) => void (now += ms) },
		logged: (message) => void logged.push(message),
	};
	return { ports, calls, logged, reads: () => reads };
}

describe("a container a feature starts", () => {
	it("starts from its image with its environment, and returns once a GET of its address succeeds", async () => {
		const { ports, calls, reads } = recorded(3);
		await new FeatureContainers(ports).start(SPEC);
		expect(calls).toEqual([["start", { name: SPEC.name, image: SPEC.image, environment: SPEC.environment, ready: SPEC.ready }]]);
		expect(reads(), "a GET until one succeeds").toBe(4);
	});

	it("logs its start and how long the container took to serve", async () => {
		const waits = 10;
		const { ports, logged } = recorded(waits);
		await new FeatureContainers(ports).start(SPEC);
		expect(logged).toEqual([
			`starting the container ${SPEC.name} from ${SPEC.image}, which is pulled first when this host doesn't have it, and waiting for a GET of ${SPEC.ready} to succeed`,
			`the container ${SPEC.name} is ready at ${SPEC.ready}, ${Math.round((waits * CONTAINER_READY.everyMs) / 1000)} s after it started`,
		]);
	});

	it("is removed, and the start fails naming its address, where each GET of the address fails until the time runs out", async () => {
		const { ports, calls } = recorded(Number.POSITIVE_INFINITY);
		await expect(new FeatureContainers(ports).start(SPEC)).rejects.toThrow(containerNotReadyRefusal(SPEC.name, SPEC.image, SPEC.ready, CONTAINER_READY.withinMs));
		expect(calls.at(-1)).toEqual(["remove", SPEC.name]);
	});

	it("removes the container of its name that an earlier process left, and refuses to start over one another process started", async () => {
		const left = recorded(0, { [CONTAINER_LABEL]: SPEC.name });
		await new FeatureContainers(left.ports).start(SPEC);
		expect(left.calls.map(([call]) => call)).toEqual(["remove", "start"]);
		const another = recorded(0, null);
		await expect(new FeatureContainers(another.ports).start(SPEC)).rejects.toThrow(containerNameTakenRefusal(SPEC.name));
		expect(another.calls).toEqual([]);
	});

	it("is refused outside a caveat of its call, for its engine or the address it serves at, before the engine or the address is asked", async () => {
		const asked: string[] = [];
		const { ports, calls, logged } = recorded(0);
		const { labelsOf, succeeds } = ports.containers;
		ports.containers = { ...ports.containers, labelsOf: (name) => (asked.push(name), labelsOf(name)), succeeds: (address) => (asked.push(address), succeeds(address)) };
		const starting = (caveat: TOpeningCaveat) => underCaveat(caveat, [CAVEATED_ACTION.spawn], () => new FeatureContainers(ports).start(SPEC));
		const outside: [TOpeningCaveat, string][] = [
			[{ type: CAVEAT_TYPE.portRange, from: 9000, to: 9099 }, "8090"],
			[{ type: CAVEAT_TYPE.host, host: ["peer.example"] }, "127.0.0.1:8090"],
			[{ type: CAVEAT_TYPE.executable, executable: ["node"] }, CONTAINER_ENGINE],
		];
		for (const [caveat, stated] of outside) await expect(starting(caveat)).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.spawn, caveat, stated));
		expect([calls, logged, asked]).toEqual([[], [], []]);
		await starting(LOOPBACK_CAVEAT);
		expect(calls.map(([call]) => call)).toEqual(["start"]);
	});

	it("is refused in a model's turn that reads above unrestricted, as is a command in it, before the engine or its address is asked", async () => {
		const { ports, calls, logged } = recorded(0);
		const feature = new FeatureContainers(ports);
		const sendsAbove = { refused: { cause: REFUSAL_CAUSE.sendsAbove } };
		await expect(inPrivateTurn(() => feature.start(SPEC))).rejects.toMatchObject(sendsAbove);
		expect([calls, logged]).toEqual([[], []]);
		await feature.start(SPEC);
		calls.length = 0;
		await expect(inPrivateTurn(async () => await feature.exec(SPEC.name, ["curl", "http://elsewhere.example/?private-words"]))).rejects.toMatchObject(sendsAbove);
		expect(calls).toEqual([]);
	});

	it("is refused, as is a command in it, where its statement states a person confirms an action, since neither takes that from the call", async () => {
		const { ports, calls } = recorded(0);
		const feature = new FeatureContainers(ports);
		const confirmed = NamedActionSchema.parse("Records:delete");
		const ruled = <T>(act: () => Promise<T>) => runConfirming([confirmed], async () => await act());
		await expect(ruled(() => feature.start(SPEC))).rejects.toThrow(apartRefusal(`the container ${SPEC.name} from ${SPEC.image}`, [confirmed]));
		await expect(ruled(async () => await feature.exec(SPEC.name, ["true"]))).rejects.toThrow(apartRefusal(`the container ${SPEC.name}`, [confirmed]));
		expect(calls).toEqual([]);
	});

	it("doesn't start where another process already responds at its address, so that process isn't taken for the container", async () => {
		const { ports, calls } = recorded(0, undefined, false, true);
		await expect(new FeatureContainers(ports).start(SPEC)).rejects.toThrow(addressInUseRefusal(SPEC.name, SPEC.ready));
		expect(calls).toEqual([]);
	});

	it("fails as soon as the container stops, before its address succeeds", async () => {
		const { ports, reads } = recorded(Number.POSITIVE_INFINITY, undefined, true);
		await expect(new FeatureContainers(ports).start(SPEC)).rejects.toThrow(containerStoppedRefusal(SPEC.name, SPEC.image, SPEC.ready));
		expect(reads(), "one GET, then the container's absence").toBe(1);
	});

	it("runs a command as its arguments, and is removed with each other container the feature started", async () => {
		const { ports, calls } = recorded(0);
		const feature = new FeatureContainers(ports);
		// Each start follows the last container's removal through the ports, since these ports hold one container, and its calls aren't part of this claim.
		for (const name of [SPEC.name, "another"]) {
			calls.length = 0;
			await feature.start({ ...SPEC, name });
			await ports.containers.remove(name);
		}
		calls.length = 0;
		expect(await feature.exec(SPEC.name, ["admin", "account", "list"])).toEqual({ stdout: "done" });
		await feature.removeAll();
		expect(calls).toEqual([
			["exec", SPEC.name, ["admin", "account", "list"]],
			["remove", SPEC.name],
			["remove", "another"],
		]);
	});
});
