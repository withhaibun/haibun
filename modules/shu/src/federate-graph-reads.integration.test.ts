import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { freePort, getTestWorldWithOptions, testWithWorld, DEF_PROTO_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { activeSitePrincipal, HAIBUN_SITE_KEY_ENV } from "@haibun/core/lib/domains/host-id.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { PRINCIPAL_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { hostHandshake, HANDSHAKE_PATH } from "@haibun/core/lib/test/rpc-answer.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import type { TClusteredQuads } from "@haibun/core/lib/quad-types.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper from "@haibun/core/lib/test/fake-authority.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import InstanceStepper from "@haibun/cli/instance-stepper.js";
import MonitorStepper from "./monitor-stepper.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import ShuStepper from "./shu-stepper.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

/**
 * Tests live federation over real RPC, as web-server-hono's rpc-dispatch.integration.test.ts does. One case's world serves the
 * web server and requests a name from its own endpoint, whose store already holds the Principal of that name. The others federate a separate instance that a haibun step starts, over a real
 * HTTP server: the handshake, the site-principal collision, the naming call, the adoption, the registration and the merged stamped read.
 */
let captured: TClusteredQuads | undefined;
let adoptedDuringRun: string | undefined;
function resetCaptures(): void {
	captured = undefined;
	adoptedDuringRun = undefined;
}

class FederationVerifyStepper extends AStepper {
	description = "Captures a clustered read federated from another instance for the federation test.";
	steps = declareSteps({
		captureFederatedRead: {
			description: TEST_STEP,
			gwta: "capture the federated clustered read",
			action: async () => {
				const world = this.getWorld();
				adoptedDuringRun = activeSitePrincipal(world);
				captured = await world.shared.getStore().getClusteredQuads({ perTypeLimit: 10, accessLevel: AccessQuery.all, records: "drawn" });
				return OK;
			},
		},
	});
}

describe("federate graph reads over live RPC", () => {
	const STEPPERS = [WebServerStepper, ShuStepper, MonitorStepper, GraphSourceStepper, AuthorityStepper, FakeAuthorityStepper, ResourcesStepper, StorageFS, LogicStepper];
	const servingWorld = (port: number) =>
		getTestWorldWithOptions({
			...DEF_PROTO_OPTIONS,
			moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
		});

	/** Runs a feature that starts a separate instance as `hostId`, federates it, and captures the merged read. Returns the captured cluster of Principals. */
	async function federatedWith(hostId: number) {
		resetCaptures();
		const [port, peerPort] = [await freePort(), await freePort()];
		const feature = {
			path: "/features/federate-two-instances.feature",
			content: `
webserver is listening for "federate-two"
present authority as "reader"
start a haibun instance from "modules/shu/tests/federate-peer" on port ${peerPort} as host ${hostId}
federate graph reads from "http://localhost:${peerPort}"
capture the federated clustered read
`,
		};
		const result = await testWithWorld(servingWorld(port), [feature], [...STEPPERS, InstanceStepper, FederationVerifyStepper]);
		if (!result.ok) throw new Error(JSON.stringify({ failure: result.failure, steps: result.featureResults.map((f) => f.stepResults.map((s) => [s.in, s.ok])) }, null, 2));
		return captured?.clusters.find((c) => c.type === PRINCIPAL_LABEL);
	}

	// The peer's serve feature runs `name a connecting site`, so it holds its own Principal and that of the first name it assigns.
	it("requests a name from a peer of the same site principal, and stamps each of the peer's subjects with the peer's site", { timeout: 60_000 }, async () => {
		const principals = await federatedWith(0);
		expect(adoptedDuringRun, "the second name that the peer assigns").toBe("did:site:0.2");
		expect(principals?.sampledSubjects).toEqual(expect.arrayContaining(["did:site:0", "did:site:0.1", "did:site:0.2"]));
		expect(principals?.sites?.["did:site:0.1"]).toBe("did:site:0");
	});

	it("takes no name whose Principal its own store holds, such as one that it assigned itself", async () => {
		const port = await freePort();
		const world = servingWorld(port);
		const feature = {
			path: "/features/federate-held-name.feature",
			content: `webserver is listening for "federate-held"\npresent authority as "reader"\naccept authority from "reader" for "Authority:name,Read:${Access.confidential},Write:${Access.unrestricted}"\nfederate graph reads from "http://localhost:${port}"\n`,
		};
		const result = await testWithWorld(world, [feature], STEPPERS);
		expect(result.ok).toBe(false);
		expect(JSON.stringify(result.failure)).toContain("did:site:0.1");
		expect(activeSitePrincipal(world)).toBe("did:site:0");
	});

	it.each(["did:web:victim.example", "did:site:0"])("takes no name but one its default principal assigns from a peer that answers %s", async (stated) => {
		const world = servingWorld(await freePort());
		const own = activeSitePrincipal(world);
		const peer = createServer((request, response) => {
			response.setHeader("Content-Type", MEDIA_TYPE.json);
			response.end(JSON.stringify(request.url === HANDSHAKE_PATH ? hostHandshake(0, own) : { site: stated }));
		});
		const port = await freePort();
		await new Promise<void>((listening) => peer.listen(port, "127.0.0.1", listening));
		try {
			const feature = {
				path: "/features/federate-stated-name.feature",
				content: `webserver is listening for "federate-stated"\npresent authority as "reader"\nfederate graph reads from "http://127.0.0.1:${port}"\n`,
			};
			const result = await testWithWorld(world, [feature], STEPPERS);
			expect(activeSitePrincipal(world)).toBe(own);
			expect(result.ok).toBe(false);
			expect(JSON.stringify(result.failure)).toContain(HAIBUN_SITE_KEY_ENV);
			expect(await recordOf(world.shared.getStore(), PRINCIPAL_LABEL, stated, AccessQuery.all)).toBeUndefined();
		} finally {
			peer.close();
		}
	});

	it("federates a separate instance without a site collision, keeps its own name, and stamps each peer subject with the peer's site", { timeout: 60_000 }, async () => {
		const principals = await federatedWith(7);
		expect(adoptedDuringRun).toBe("did:site:0");
		expect(principals?.sampledSubjects).toEqual(expect.arrayContaining(["did:site:7", "did:site:7.1"]));
		for (const s of principals?.sampledSubjects ?? []) expect(principals?.sites?.[s]).toBe("did:site:7");
	});
});
