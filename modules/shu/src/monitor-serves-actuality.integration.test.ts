import { readFileSync } from "node:fs";
import EveryCallerStepper, { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { describe, expect, it } from "vitest";
import { artifactFileOf } from "@haibun/core/lib/domains/capture-locator.js";
import { freePort, getTestWorldWithOptions, testWithWorld, DEF_PROTO_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper, CycleWhen } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { findStepper, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { ARTIFACT_POLICY, artifactAddress, RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL } from "@haibun/core/lib/domains/run-artifact.js";
import { HOST_CALL_TIMING, RpcClient } from "@haibun/core/lib/rpc-client.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { actualityFeatureOf } from "@haibun/core/lib/seq-path.js";
import { ClusteredQuadsSchema, type TClusteredQuads } from "@haibun/core/lib/quad-types.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { saveStepArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import { POLICY_HEADER, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import MonitorStepper, { MONITOR_PATH } from "./monitor-stepper.js";
import { MONITOR_OPENS_AT } from "./pipelines/monitor-report.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import ShuStepper from "./shu-stepper.js";
import { RPC_METHOD } from "./domains/elements.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

const PORT = await freePort();
const MONITOR = localOrigin(PORT);

/** What the monitor served while the second feature ran: its page, and the records it read. */
let page: { status: number; body: string } | undefined;
let read: TClusteredQuads | undefined;
/** The report of the feature that ended last, read by the address its record gives it. */
let report: { status: number; body: string; path: string } | undefined;
/** The policy an HTML artifact a step saved is served with, read by its address. */
let artifactPolicy: string | null | undefined;

class ReadsTheMonitorStepper extends AStepper {
	description = "Reads the monitor's page and the records it serves, as a reader's browser does.";
	private steppers: AStepper[] = [];
	/** It reads the report once the monitor has written it, which is as the feature ends. */
	cyclesWhen = { endFeature: CycleWhen.LAST };
	cycles = {
		endFeature: async () => {
			const produced = await readUpTo(this.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: RUN_ARTIFACT_LABEL }, MAX_PAGE_ROWS);
			const path = produced.map((record) => String(record[RUN_ARTIFACT_FIELD.path])).find((one) => one.endsWith("/shu.html"));
			const served = await fetch(`${MONITOR}${artifactAddress(String(path))}`);
			report = { status: served.status, body: await served.text(), path: String(path) };
		},
	};
	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}
	steps = declareSteps({
		readTheMonitor: {
			description: TEST_STEP,
			gwta: "read the monitor",
			action: async (_args, { seqPath }) => {
				const response = await fetch(`${MONITOR}${MONITOR_PATH}`);
				page = { status: response.status, body: await response.text() };
				const reader = new RpcClient({ baseUrl: MONITOR, timing: { ...HOST_CALL_TIMING, timeoutMs: 5_000, maxAttempts: 1 }, fetchImpl: fetch });
				read = await reader.call(RPC_METHOD.CLUSTERED_QUADS, { perTypeLimit: 100 }, ClusteredQuadsSchema, undefined);
				const capture = { artifactType: "html", filename: "saved.html", contents: "<script>document.title = 'ran'</script>", mimetype: MEDIA_TYPE.html } as const;
				const saved = await saveStepArtifact(this.getWorld(), findStepper<StorageFS>(this.steppers, "StorageFS"), seqPath, capture);
				artifactPolicy = (await fetch(`${MONITOR}${artifactAddress(saved.path)}`)).headers.get(POLICY_HEADER);
				return OK;
			},
		},
	});
}

describe("the monitor serves the shu views of actuality on its own port", () => {
	it("serves the app and actuality's records from before the first feature to its end, and stops serving when it ends", { timeout: 60_000 }, async () => {
		const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, moduleOptions: { [getStepperOptionName(MonitorStepper, "PORT")]: String(PORT) } });
		const features = [
			{ path: "/features/a.feature", content: 'Feature: The first feature\ngiven first as "one"' },
			{ path: "/features/b.feature", content: `Feature: The second feature\n${everyCallerMay(EVERY_ACTION)}\nread the monitor` },
		];
		const result = await testWithWorld(world, features, [
			Haibun,
			VariablesStepper,
			ResourcesStepper,
			WebServerStepper,
			ShuStepper,
			MonitorStepper,
			GraphSourceStepper,
			StorageFS,
			ReadsTheMonitorStepper,
			EveryCallerStepper,
			LogicStepper,
		]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);

		expect(page?.status).toBe(200);
		expect(page?.body).toContain(world.runtime.actualityId);
		expect(page?.body, "a reader who arrives without an address is shown the monitor beside the actualities this device holds").toContain(`"viewHash":"${MONITOR_OPENS_AT}"`);
		// The monitor's server started before the first feature and outlasts it: the second feature's reader reaches it, and
		// reads that feature's steps through it.
		const steps = read?.quads.filter((quad) => quad.namedGraph === SEQ_PATH_LABEL).map((quad) => String(quad.subject)) ?? [];
		expect(steps.some((id) => id.startsWith(`${actualityFeatureOf({ ...world.tag, featureNum: 2 })}.`))).toBe(true);

		// The report of a feature is an artifact with a record, so a reader of the record opens it.
		expect(report?.status).toBe(200);
		expect(report?.body).toBe(readFileSync(String(artifactFileOf(world.options, String(report?.path))), "utf-8"));

		// An artifact opened by its address doesn't run a script here, as one in a frame of the page doesn't.
		expect(artifactPolicy).toBe([ARTIFACT_POLICY, reachPolicy([])].join(", "));

		await expect(fetch(`${MONITOR}${MONITOR_PATH}`)).rejects.toThrow();
	});
});
