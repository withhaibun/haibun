import { VERDICT, verdictOf } from "@haibun/core/lib/domains/protocol.js";
import { describe, expect, it } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import ContainerStepper from "./container-stepper.js";
import type { TContainerPorts } from "./ports.js";
import type { TEndFeature } from "@haibun/core/lib/astepper.js";

const PEER = { name: "peer", image: "example/peer:1.0.0", environment: { PEER_PORT: "8090" }, ready: "http://127.0.0.1:8090/ready" };

/** The end of a feature that closes. */
const CLOSED: TEndFeature = { featurePath: "/features/peer.feature", shouldClose: true, isLast: true, okSoFar: true, continueAfterError: false, thisFeatureOK: true };

/** A ContainerStepper over ports that hold each call, whose address responds once a container is started. */
class HeldContainers extends ContainerStepper {
	readonly calls: unknown[] = [];
	engineDown = false;
	protected override ports: TContainerPorts = {
		containers: {
			start: async ({ name }) => void this.calls.push(["start", name]),
			exec: async (name, command) => (this.calls.push(["exec", name, command]), { stdout: command.join(" ") }),
			remove: async (name) => void this.calls.push(["remove", name]),
			labelsOf: async () => undefined,
			succeeds: async () => this.calls.length > 0,
			engineVersion: async () => (this.engineDown ? Promise.reject(new Error("the engine is down")) : "29.0.0"),
		},
		clock: { now: () => 0, wait: async () => undefined },
		logged: () => undefined,
	};
}

describe("the containers a feature starts", () => {
	it("runs a command in a container the feature started, refuses one in another, and removes its containers as the feature closes", async () => {
		const stepper = new HeldContainers();
		await stepper.setWorld(getDefaultWorld(), [stepper]);
		expect((await stepper.steps.startContainer.action(PEER)).ok).toBe(true);
		const ran = await stepper.steps.runInContainer.action({ command: ["admin", "account", "list"], name: PEER.name });
		expect(ran).toMatchObject({ ok: true, products: { stdout: "admin account list" } });
		const elsewhere = await stepper.steps.runInContainer.action({ command: ["admin", "account", "list"], name: "another" });
		expect(elsewhere.ok, "a container this feature didn't start").toBe(false);
		await stepper.cycles.endFeature?.(CLOSED);
		expect(stepper.calls).toEqual([
			["start", PEER.name],
			["exec", PEER.name, ["admin", "account", "list"]],
			["remove", PEER.name],
		]);
	});

	it("reads that the engine responds, and is unknown with the cause where it doesn't", async () => {
		const stepper = new HeldContainers();
		await stepper.setWorld(getDefaultWorld(), [stepper]);
		expect((await stepper.steps.engineResponds.action()).ok).toBe(true);
		stepper.engineDown = true;
		const down = await stepper.steps.engineResponds.action();
		expect(down).toMatchObject({ ok: false, untested: true, errorMessage: "the engine is down" });
		expect(verdictOf(down)).toBe(VERDICT.unknown);
	});
});
