import { describe, expect, it } from "vitest";
import { CONTAINER_LABEL, CONTAINER_READY } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";
import { commandIn, removeContainers, startContainer } from "./containers.js";

const SPEC = { name: "peer", image: "example/peer:1.0.0", environment: { PEER_PORT: "8090" }, ready: "http://127.0.0.1:8090/ready" };

/** Ports whose address returns a success status after `succeedsAfter` GETs, holding each call, on a clock whose wait moves its time. */
function recorded(succeedsAfter: number, labels?: Record<string, string> | null) {
	const calls: [string, ...unknown[]][] = [];
	let now = 0;
	let reads = 0;
	const ports: TContainerPorts = {
		containers: {
			start: async (spec) => void calls.push(["start", spec]),
			exec: async (name, command) => (calls.push(["exec", name, command]), { stdout: "done" }),
			remove: async (name) => void calls.push(["remove", name]),
			labelsOf: async () => labels,
			succeeds: async () => ++reads > succeedsAfter,
		},
		clock: { now: () => now, wait: async (ms) => void (now += ms) },
	};
	return { ports, calls, reads: () => reads };
}

describe("a container a feature starts", () => {
	it("starts from its image with its environment, and returns once a GET of its address succeeds", async () => {
		const { ports, calls, reads } = recorded(3);
		await startContainer(ports, SPEC);
		expect(calls).toEqual([["start", { name: SPEC.name, image: SPEC.image, environment: SPEC.environment, ready: SPEC.ready }]]);
		expect(reads(), "a GET until one succeeds").toBe(4);
	});

	it("is removed, and the start fails naming its address, where each GET of the address fails until the time runs out", async () => {
		const { ports, calls } = recorded(Number.POSITIVE_INFINITY);
		await expect(startContainer(ports, SPEC)).rejects.toThrow(`didn't return a success status at ${SPEC.ready} within ${CONTAINER_READY.withinMs} ms`);
		expect(calls.at(-1)).toEqual(["remove", SPEC.name]);
	});

	it("removes the container of its name that an earlier run left, and refuses to start over one another process started", async () => {
		const left = recorded(0, { [CONTAINER_LABEL]: SPEC.name });
		await startContainer(left.ports, SPEC);
		expect(left.calls.map(([call]) => call)).toEqual(["remove", "start"]);
		const another = recorded(0, null);
		await expect(startContainer(another.ports, SPEC)).rejects.toThrow("which a feature didn't start");
		expect(another.calls).toEqual([]);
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
