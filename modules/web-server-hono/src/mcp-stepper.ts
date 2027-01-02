import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import { AStepper, type IHasCycles, type IHasOptions } from "@haibun/core/lib/astepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOption, stringOrError } from "@haibun/core/lib/domains/util.js";
import type { StepRegistry } from "@haibun/core/lib/step-registry.js";
import { DOMAIN_ROUTE } from "@haibun/core/lib/domains/domains.js";
import type { IStepTransport } from "./domains/transport.js";
import { statedPort } from "./domains/web-server.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { capabilityVerifier } from "./pipelines/capability-verifier.js";
import { serveMcp, type TMcpParts } from "./pipelines/mcp.js";
import { heldServer, listeningPorts, servedVersion } from "./root.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";

/** The path of the MCP endpoint, which its MCP_PATH option declares as its default. */
const MCP_PATH = "/mcp";

/**
 * MCP as a stepper of its own: each of actuality's steps the caller holds is a tool on the feature's web server, and a
 * tool's call runs through the server's dispatch, verified as an `/rpc` call is. The endpoint listens on its own PORT, else on
 * the web server's port, which it then shares.
 */
export default class McpStepper extends AStepper implements IHasOptions, IHasCycles, IStepTransport {
	/** It serves MCP tool calls to actuality's steps. */
	servesStepCalls = true;
	description = "Expose all Haibun steps as callable MCP tools for LLM agents";
	readonly name = constructorName(this);

	options = {
		MCP_PATH: { base: OPTION_CATEGORY.hosts, desc: "Path for MCP endpoint", default: MCP_PATH, parse: stringOrError },
		PORT: { base: OPTION_CATEGORY.hosts, desc: "Port the MCP endpoint listens on. Unset, it shares the web server's port", port: {}, parse: stringOrError },
	};

	cycles = {
		getConcerns: () => ({ phrases: { serveMcpTools: "serve mcp tools" } }),
		startFeature: async () => {
			await this.serve();
		},
		featureEnded: () => this.detach(),
	};

	/** Whether this feature's web server has the MCP routes. */
	private serving = false;
	private steppers: AStepper[] = [];
	private attached?: StepRegistry;
	/** The path of the endpoint, which setWorld reads from the MCP_PATH option. */
	private path = "";

	/** Lists actuality's registry. A caller that keeps a stream open receives a notice each time its steps change. */
	attach(registry: StepRegistry): void {
		this.attached = registry;
	}

	/** Stops serving as the feature's server closes. */
	detach(): void {
		this.serving = false;
	}

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		this.path = getStepperOption(this, "MCP_PATH", world);
	}

	/** Actuality's registry, which actuality attaches this transport to before any feature starts. */
	private registry(): StepRegistry {
		if (!this.attached) throw new Error("McpStepper: no step registry is attached. The Executor attaches one before the first feature starts.");
		return this.attached;
	}

	/** What MCP reads of actuality and the feature's server. */
	private parts(): TMcpParts {
		const world = this.getWorld();
		const webserver = heldServer(world.runtime, this.name);
		return {
			world,
			steppers: this.steppers,
			registry: () => this.registry(),
			webserver,
			verifier: capabilityVerifier(world.runtime, webserver),
			path: this.path,
			version: servedVersion,
		};
	}

	/** The port the endpoint listens on: its own PORT, else the web server's port, which the web server's options state. */
	private port(): number {
		const world = this.getWorld();
		const own = getStepperOption(this, "PORT", world);
		// X-DECISION: where neither PORT is set, the endpoint shares the web server's declared default port rather than a port of its
		// own, so one declared default states the port both serve.
		return own === undefined ? statedPort(world.moduleOptions) : Number(own);
	}

	private async serve() {
		if (this.serving) return;
		const parts = this.parts();
		this.serving = true;
		serveMcp(parts);
		const { eventLogger } = this.getWorld();
		eventLogger.info(`🔗 MCP endpoint registered at ${this.path}`);
		const port = this.port();
		if (listeningPorts().has(port)) return eventLogger.info(`[MCP] WebServer already listening on port ${port} (shared)`);
		await parts.webserver.listen("mcp", port, LOOPBACK_INTERFACE);
		eventLogger.info(`[MCP] WebServer started on port ${port}`);
	}

	steps = declareSteps({
		serveMcpTools: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `serve mcp tools at {path: ${DOMAIN_ROUTE}}`,
			description:
				"Offers this instance's steps as MCP tools at the path on the feature's web server. Each caller is offered the steps it is allowed to call. A tool call goes through the server's dispatch and is verified the same way as an `/rpc` call. The endpoint listens on the port its PORT option sets, or on the web server's port when PORT isn't set. When that port is already listening, the endpoint shares it.",
			// The endpoint is the server's in-memory state; the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.activate, changes: [] },
			action: async ({ path }) => {
				this.path = path;
				await this.serve();
				return OK;
			},
		},
	});
}
