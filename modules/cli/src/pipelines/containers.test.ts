import { describe, expect, it } from "vitest";
import { CONTAINER_LABEL, CONTAINER_READY } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";
import { commandIn, removeContainers, startContainer } from "./containers.js";

const SPEC = { name: "peer", image: "example/peer:1.0.0", environment: { PEER_PORT: "8090" }, ready: "http://127.0.0.1:8090/ready" };

/** Ports whose address returns a success status after `succeedsAfter` GETs, holding each call and each line logged, on a clock whose
 *  wait moves its time. A name holds a container of `labels` before the start, and the started container until a removal or until it
 *  `stops`. The host holds the image where `imageHeld` states it. */
function recorded(succeedsAfter: number, labels?: Record<string, string> | null, stops = false, imageHeld = true) {
	const calls: [string, ...unknown[]][] = [];
	const logged: string[] = [];
	let now = 0;
	let reads = 0;
	let held = labels;
	const ports: TContainerPorts = {
		containers: {
			holds: async () => imageHeld,
			pull: async (image) => void calls.push(["pull", image]),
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
			succeeds: async () => ++reads > succeedsAfter,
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

	it("pulls an image the host doesn't hold before it starts, and logs each stage, with how long the wait has taken", async () => {
		const waits = CONTAINER_READY.reportEveryMs / CONTAINER_READY.everyMs;
		const { ports, calls, logged } = recorded(waits + 1, undefined, false, false);
		await startContainer(ports, SPEC);
		expect(calls.map(([call]) => call)).toEqual(["pull", "start"]);
		expect(logged).toEqual([
			`pulling ${SPEC.image}, which this host doesn't hold yet`,
			`starting the container ${SPEC.name} from ${SPEC.image}, and waiting for a GET of ${SPEC.ready} to succeed`,
			`waiting for ${SPEC.name} at ${SPEC.ready}: ${CONTAINER_READY.reportEveryMs / 1000} s of ${CONTAINER_READY.withinMs / 1000} s`,
			`the container ${SPEC.name} serves at ${SPEC.ready}, ${Math.round((CONTAINER_READY.reportEveryMs + CONTAINER_READY.everyMs) / 1000)} s after it started`,
		]);
	});

	it("is removed, and the start fails naming its address, where each GET of the address fails until the time runs out", async () => {
		const { ports, calls } = recorded(Number.POSITIVE_INFINITY);
		await expect(startContainer(ports, SPEC)).rejects.toThrow(`didn't return a success status at ${SPEC.ready} within ${CONTAINER_READY.withinMs} ms`);
		expect(calls.at(-1)).toEqual(["remove", SPEC.name]);
	});

	it("removes the container of its name that an earlier process left, and refuses to start over one another process started", async () => {
		const left = recorded(0, { [CONTAINER_LABEL]: SPEC.name });
		await startContainer(left.ports, SPEC);
		expect(left.calls.map(([call]) => call)).toEqual(["remove", "start"]);
		const another = recorded(0, null);
		await expect(startContainer(another.ports, SPEC)).rejects.toThrow("which a feature didn't start");
		expect(another.calls).toEqual([]);
	});

	it("fails as soon as the container stops, before its address succeeds", async () => {
		const { ports, reads } = recorded(Number.POSITIVE_INFINITY, undefined, true);
		await expect(startContainer(ports, SPEC)).rejects.toThrow("stopped before a GET");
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
