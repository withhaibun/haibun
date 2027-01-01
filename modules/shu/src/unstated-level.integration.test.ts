/** What a caller that reads unrestricted records leaves behind of a file it reads: over the served instance, each record, event and artifact that an unrestricted reader then finds. */
import { rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AStepper, CycleWhen } from "@haibun/core/lib/astepper.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { OK, type THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { Access, AccessQuery, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { FACT_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { RPC_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import FakeAuthorityStepper, { FakeInvoker, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import { freePort, getTestWorldWithOptions, reachingFiles, testWithWorld } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import MonitorStepper from "./monitor-stepper.js";
import ShuStepper from "./shu-stepper.js";

const PORT = await freePort();
const [FILE, TEXT] = [`unstated-level-${PORT}.txt`, "the text of a file that states no level"];
const [HOLDER, METHOD, ACTION] = ["agent", "VariablesStepper-givenProducts", "VariablesStepper:givenProducts"];

/** The records of each type that hold the file's text, by what a reader at the level reads, once the feature ended. */
const held: Record<string, string[]> = {};
let status: number | undefined;

class ReadsFileStepper extends AStepper {
	description = "Sends the signed call of a caller that reads files and unrestricted records, and reads what the instance keeps of it.";
	cyclesWhen = { endFeature: CycleWhen.LAST };
	cycles = {
		endFeature: async () => {
			const holding = async (label: string, accessLevel: AccessQueryLevel) =>
				(await readUpTo(this.getWorld().shared.getStore(), { accessLevel, label }, MAX_PAGE_ROWS)).filter((record) => JSON.stringify(record).includes(TEXT)).map(() => label);
			for (const level of [AccessQuery.unrestricted, AccessQuery.confidential]) held[level] = [...(await holding(FACT_LABEL, level)), ...(await holding(SEQ_PATH_LABEL, level))];
		},
	};
	steps = declareSteps({
		readFile: {
			description: TEST_STEP,
			gwta: "send the call that reads the file",
			action: async () => {
				const params = { what: "words", statement: `read file "${FILE}"` };
				const body = JSON.stringify({ jsonrpc: "2.0", id: "1", method: METHOD, params, actualityId: this.getWorld().runtime.actualityId });
				const request = { method: "POST", url: `${localOrigin(PORT)}${RPC_ROUTE}${METHOD}`, headers: { "content-type": MEDIA_TYPE.json }, body };
				status = (await fetch(request.url, { ...request, headers: await new FakeInvoker(HOLDER).sign(request, ACTION, SIGNING_AS_ITSELF) })).status;
				return OK;
			},
		},
	});
}

describe("a file read beneath a recorded step by a caller that reads unrestricted records alone", () => {
	it("is kept at confidential, and no unrestricted record, event or artifact holds its text", { timeout: 60_000 }, async () => {
		writeFileSync(FILE, TEXT);
		try {
			const world = getTestWorldWithOptions({
				options: reachingFiles({ read: ["."] }),
				moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(PORT), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
			});
			const announced: THaibunEvent[] = [];
			world.eventLogger.subscribe((event) => void announced.push(event));
			const lines = [
				"Feature: A file read by a caller that reads unrestricted records",
				'webserver is listening for "unstated-level"',
				`accept authority from "${HOLDER}" for "${ACTION},Storage:files.read,Read:${Access.unrestricted}"`,
				"send the call that reads the file",
			];
			const steppers = [
				Haibun,
				ResourcesStepper,
				WebServerStepper,
				ShuStepper,
				MonitorStepper,
				GraphSourceStepper,
				StorageFS,
				AuthorityStepper,
				FakeAuthorityStepper,
				VariablesStepper,
			];
			const result = await testWithWorld(world, [{ path: "/features/a.feature", content: lines.join("\n") }], [...steppers, ReadsFileStepper]);
			expect(result.ok, JSON.stringify(result.failure)).toBe(true);
			expect(status, "the caller's own call reads the file").toBe(200);
			expect(held).toEqual({ [AccessQuery.unrestricted]: [], [AccessQuery.confidential]: [FACT_LABEL] });
			expect(announced.filter((event) => event.accessLevel !== Access.confidential && JSON.stringify(event).includes(TEXT)).map(({ kind }) => kind)).toEqual([]);
		} finally {
			rmSync(FILE);
		}
	});
});
