import { describe, expect, it } from "vitest";
import { CONTAINER_LABEL, CONTAINER_READY } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";
import { addressInUseRefusal, commandIn, containerNameTakenRefusal, containerNotReadyRefusal, containerStoppedRefusal, removeContainers, startContainer } from "./containers.js";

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
		await startContainer(ports, SPEC);
		expect(calls).toEqual([["start", { name: SPEC.name, image: SPEC.image, environment: SPEC.environment, ready: SPEC.ready }]]);
		expect(reads(), "a GET until one succeeds").toBe(4);
	});

	it("logs its start and how long the container took to serve", async () => {
		const waits = 10;
		const { ports, logged } = recorded(waits);
		await startContainer(ports, SPEC);
		expect(logged).toEqual([
			`starting the container ${SPEC.name} from ${SPEC.image}, which is pulled first when this host doesn't have it, and waiting for a GET of ${SPEC.ready} to succeed`,
			`the container ${SPEC.name} is ready at ${SPEC.ready}, ${Math.round((waits * CONTAINER_READY.everyMs) / 1000)} s after it started`,
		]);
	});

	it("is removed, and the start fails naming its address, where each GET of the address fails until the time runs out", async () => {
		const { ports, calls } = recorded(Number.POSITIVE_INFINITY);
		await expect(startContainer(ports, SPEC)).rejects.toThrow(containerNotReadyRefusal(SPEC.name, SPEC.image, SPEC.ready, CONTAINER_READY.withinMs));
		expect(calls.at(-1)).toEqual(["remove", SPEC.name]);
	});

	it("removes the container of its name that an earlier process left, and refuses to start over one another process started", async () => {
		const left = recorded(0, { [CONTAINER_LABEL]: SPEC.name });
		await startContainer(left.ports, SPEC);
		expect(left.calls.map(([call]) => call)).toEqual(["remove", "start"]);
		const another = recorded(0, null);
		await expect(startContainer(another.ports, SPEC)).rejects.toThrow(containerNameTakenRefusal(SPEC.name));
		expect(another.calls).toEqual([]);
	});

	it("doesn't start where another process already responds at its address, so that process isn't taken for the container", async () => {
		const { ports, calls } = recorded(0, undefined, false, true);
		await expect(startContainer(ports, SPEC)).rejects.toThrow(addressInUseRefusal(SPEC.name, SPEC.ready));
		expect(calls).toEqual([]);
	});

	it("fails as soon as the container stops, before its address succeeds", async () => {
		const { ports, reads } = recorded(Number.POSITIVE_INFINITY, undefined, true);
		await expect(startContainer(ports, SPEC)).rejects.toThrow(containerStoppedRefusal(SPEC.name, SPEC.image, SPEC.ready));
		expect(reads(), "one GET, then the container's absence").toBe(1);
	});

	it("runs a command as its arguments, and is removed with each other container the feature started", async () => {
		const { ports, calls } = recorded(0);
		expect(await commandIn(ports, SPEC.name, ["admin", "account", "list"])).toEqual({ stdout: "done" });
		await removeContainers(ports, new Set([SPEC.name, "another"]));
		expect(calls).toEqual([
			["exec", SPEC.name, ["admin", "account", "list"]],
			["remove", SPEC.name],
			["remove", "another"],
		]);
	});
});
