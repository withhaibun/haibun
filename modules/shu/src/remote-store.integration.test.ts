import { describe, expect, it } from "vitest";
import { freePort, getTestWorldWithOptions, testWithWorld, DEF_PROTO_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { HOST_CALL_TIMING, RpcCallFailed, RpcClient } from "@haibun/core/lib/rpc-client.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { rpcRefusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { BODY_LABEL, NOTE_LABEL, PRINCIPAL_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import * as z from "zod";
import { RecordsPageSchema, type TRecordsPage, pageBound } from "@haibun/core/lib/quad-types.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper, { FakeInvoker } from "@haibun/core/lib/test/fake-authority.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import InstanceStepper from "@haibun/cli/instance-stepper.js";
import MonitorStepper from "./monitor-stepper.js";
import ShuStepper from "./shu-stepper.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

/**
 * Live two-instance store delegation, in the federate-graph-reads pattern: a launched main instance
 * (the federate-peer fixture, which grants the satellite `store.read` and `store.write`), and this world
 * as the satellite mounting the main's store for its Principal records, signing each call. Writes travel
 * through; reads come back; the surface refuses a caller without the delegated capability. The peer only
 * exists for the feature, so every wire probe runs inside it (a capture stepper) and is asserted after.
 */
const SATELLITE = "satellite";
const PEER_PORT = await freePort();
let readBack: Record<string, unknown> | undefined;
let heldByMain: TRecordsPage["vertices"] | undefined;
let deniedRead: string | undefined;
let deniedWrite: string | undefined;
let routedApart: string | undefined;

/** Why the instance refused a call; a call it serves fails the probe. */
const reasonRefused = (call: Promise<unknown>): Promise<string> =>
	call.then(
		() => {
			throw new Error("the instance served a call from a caller without the grant");
		},
		(e: unknown) => {
			if (e instanceof RpcCallFailed) return e.reason;
			throw e;
		},
	);

/** Why the step refused to mount a store. */
const reasonMountRefused = (mounted: Promise<unknown>): Promise<string> =>
	mounted.then(
		() => {
			throw new Error("the step routed a type without the types that it owns or that own it");
		},
		(e: unknown) => String(e),
	);

class StoreDelegationProbeStepper extends AStepper {
	description = "Probes the delegated store surface of another instance, for the remote store test.";
	steps = declareSteps({
		probeDelegatedStore: {
			description: TEST_STEP,
			gwta: "probe the delegated store surface",
			action: async () => {
				readBack = await recordOf(this.getWorld().shared.getStore(), PRINCIPAL_LABEL, "did:site:0.1", AccessQuery.all);
				const asDelegate = new RpcClient({
					baseUrl: `http://localhost:${PEER_PORT}`,
					sign: new FakeInvoker(SATELLITE).signer,
					timing: { ...HOST_CALL_TIMING, timeoutMs: 2_000, maxAttempts: 1 },
					fetchImpl: fetch,
				});
				const held = await asDelegate.call(
					"store.readRecords",
					{ query: { label: PRINCIPAL_LABEL, accessLevel: AccessQuery.all, named: ["did:site:0.1"], bound: pageBound(1) } },
					z.object({ result: RecordsPageSchema }),
					undefined,
					{ action: "store.read" },
				);
				heldByMain = held.result.vertices;
				const stranger = new RpcClient({ baseUrl: `http://localhost:${PEER_PORT}`, timing: { ...HOST_CALL_TIMING, timeoutMs: 2_000, maxAttempts: 1 }, fetchImpl: fetch });
				deniedRead = await reasonRefused(
					stranger.call("store.readRecords", { query: { label: PRINCIPAL_LABEL, accessLevel: AccessQuery.all, bound: pageBound(1) } }, z.unknown(), undefined),
				);
				deniedWrite = await reasonRefused(stranger.call("store.write", { unit: { label: PRINCIPAL_LABEL, record: { id: "intruder" } } }, z.unknown(), undefined));
				const haibun = new Haibun();
				await haibun.setWorld(this.getWorld(), []);
				routedApart = await reasonMountRefused(haibun.steps.useStoreAt.action({ where: `http://localhost:${PEER_PORT}`, types: [NOTE_LABEL] }));
				return OK;
			},
		},
	});
}

describe("a satellite keeps records in the main instance's store over live RPC", () => {
	it("mounts the main's store, writes through, reads back, and the surface denies callers without the grant", { timeout: 60_000 }, async () => {
		const port = await freePort();
		const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port) } });
		const feature = {
			path: "/features/remote-store.feature",
			content: `
start a haibun instance from "modules/shu/tests/federate-peer" on port ${PEER_PORT} as host 7
present authority as "${SATELLITE}"
use the store of "http://localhost:${PEER_PORT}" for "Principal"
name a connecting site
probe the delegated store surface
`,
		};
		const result = await testWithWorld(
			world,
			[feature],
			[
				Haibun,
				WebServerStepper,
				ShuStepper,
				MonitorStepper,
				AuthorityStepper,
				FakeAuthorityStepper,
				ResourcesStepper,
				StorageFS,
				InstanceStepper,
				StoreDelegationProbeStepper,
				LogicStepper,
			],
		);
		if (!result.ok) throw new Error(JSON.stringify({ failure: result.failure, steps: result.featureResults.map((f) => f.stepResults.map((s) => [s.in, s.ok])) }, null, 2));

		// The satellite's naming persisted THROUGH the mounted store, and reading back through its own world store (routed to the main) finds it.
		expect(readBack?.controller).toBe("did:site:0.1");
		// The main itself holds the record, read directly under the satellite's delegation.
		expect(heldByMain).toHaveLength(1);
		// A Note's text is a Body, a part of it, so the step names the types to route together.
		expect(routedApart).toContain(BODY_LABEL);
		// Without a grant a caller doesn't have access: reads and writes are refused a caller that doesn't present one, and the refusal doesn't state more.
		expect(deniedRead).toBe(rpcRefusalSaid(refusal("store.readRecords", undefined, { delegate: undefined })));
		expect(deniedWrite).toBe(rpcRefusalSaid(refusal("store.write", undefined, { delegate: undefined })));
	});
});
