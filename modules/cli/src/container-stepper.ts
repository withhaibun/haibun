/**
 * ContainerStepper starts a service a feature reaches on the host's network, such as a peer instance, from its image: it starts the
 * container with its environment, waits until a GET of the step's address returns a success status, runs commands in it without a
 * shell, and removes each container it started as the feature closes, with its storage.
 */
import { PROCESS_GRANT, AStepper, type IHasCycles, type IStepperCycles, type TEndFeature } from "@haibun/core/lib/astepper.js";
import { actionNotOK, actionOK, actionOKWithProducts, actionUnresponsive, errorDetail } from "@haibun/core/lib/domains/util.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_LINK } from "@haibun/core/lib/domains/domains.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { CONTAINER_CAPABILITIES, CONTAINER_DOMAIN, containerDomainDefinitions } from "./domains/containers.js";
import { FeatureContainers } from "./pipelines/containers.js";
import { containerPorts } from "./root.js";
import type { TContainerPorts } from "./ports.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

/** The grant of each step: the child process of docker, which runs its containers. */
const RUNS_DOCKER = [PROCESS_GRANT.childProcess];

export default class ContainerStepper extends AStepper implements IHasCycles {
	description = "Starts containers on the host's network from their images, runs commands in them, and removes them as the feature closes";

	/** Protected so a test subclass holds containers without `docker`. */
	protected ports: TContainerPorts = containerPorts((message) => this.getWorld().eventLogger.info(message));
	private held?: FeatureContainers;
	/** The containers this feature started, which it removes as it closes. It is made at its first use, after a subclass states its ports. */
	private get containers(): FeatureContainers {
		return (this.held ??= new FeatureContainers(this.ports));
	}

	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: containerDomainDefinitions,
			phrases: { startContainer: "start container", engineResponds: "container engine responds", runInContainer: "run in container" },
		}),
		endFeature: async (endFeature?: TEndFeature) => {
			if (!endFeature?.shouldClose) return;
			await this.containers.removeAll();
		},
	};

	steps = declareSteps(
		{
			startContainer: {
				processGrants: RUNS_DOCKER,
				gwta: `start container {name: ${CONTAINER_DOMAIN.name}} from image {image: ${CONTAINER_DOMAIN.image}} on the host's network with {environment: ${CONTAINER_DOMAIN.environment}} once {ready: ${DOMAIN_LINK}} answers`,
				description:
					"Starts a container from the image and waits until a GET of the address returns a success status. The container uses the host's network and the environment given. The feature removes the container, with its storage, as it closes. Fails when the image doesn't start, when another process already runs a container with that name, or when a GET of the address hasn't succeeded within the time limit. In the last case the container is removed.",
				capability: CONTAINER_CAPABILITIES.start,
				contract: { products: CONTAINER_DOMAIN.started, changes: [] },
				action: async ({ name, image, environment, ready }) => {
					await this.containers.start({ name, image, environment, ready });
					return actionOKWithProducts({ name, image, ready });
				},
			},
			engineResponds: {
				processGrants: RUNS_DOCKER,
				gwta: "container engine responds",
				description:
					"Reads the version the container engine's server reports. It only reads, so a waypoint's proof can use it. When the engine doesn't respond, the result is unknown and the message gives the cause.",
				readsAt: Access.confidential,
				contract: { actionType: OUTSIDE_ACTION.check, changes: [] },
				action: () =>
					this.ports.containers.engineVersion().then(
						() => actionOK(),
						(caught: unknown) => actionUnresponsive(errorDetail(caught)),
					),
			},
			runInContainer: {
				processGrants: RUNS_DOCKER,
				gwta: `run {command: ${CONTAINER_DOMAIN.command}} in container {name: ${CONTAINER_DOMAIN.name}}`,
				description: "Runs a command in a container this feature started, and returns its output. The command is given as a list of its arguments. Fails when the command fails.",
				capability: CONTAINER_CAPABILITIES.run,
				contract: { products: CONTAINER_DOMAIN.output, changes: [] },
				action: async ({ command, name }) => {
					if (!this.containers.holds(name))
						return actionNotOK(`the container ${name} wasn't started by this feature, so a command can't be run in it. Start the container in this feature first.`);
					return actionOKWithProducts(await this.containers.exec(name, command));
				},
			},
		},
		OUTSIDE_ACTION.create,
	);
}
