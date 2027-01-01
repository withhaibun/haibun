/**
 * A container a feature starts: it runs from its image with its environment, and is ready once a GET of its address returns a success
 * status, within `CONTAINER_READY.withinMs`. A container whose address fails until then is removed, and the step fails with the address.
 */
import { waitUntil } from "@haibun/core/lib/pipelines/polling.js";
import { CONTAINER_ENGINE, CONTAINER_LABEL, CONTAINER_READY, type TContainerSpec } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";
import { admitApart, admitSpawn, refuseTurnOutside } from "@haibun/core/lib/domains/capability-context.js";
import { connectionOf } from "@haibun/core/lib/domains/egress.js";

/** The message for a container of `name` that another process started, which the start refuses to replace. */
export const containerNameTakenRefusal = (name: string): string =>
	`a container named ${name} already exists and wasn't started by a feature, so it won't be replaced. Remove it, or use another name.`;
/** The message for a container of `name` whose address `ready` another process already serves, which would be taken for the container. */
export const addressInUseRefusal = (name: string, ready: string): string =>
	`the container ${name} wasn't started, since a GET of ${ready} already succeeds: another process responds there. Stop that process, or choose another address`;
/** The message for a container of `name` from `image` that stopped before a GET of its address `ready` succeeded. */
export const containerStoppedRefusal = (name: string, image: string, ready: string): string => `the container ${name} from ${image} stopped before a GET of ${ready} succeeded`;
/** The message for a container of `name` from `image` whose GET of `ready` didn't succeed within `withinMs`, which the start removes. */
export const containerNotReadyRefusal = (name: string, image: string, ready: string, withinMs: number): string =>
	`the container ${name} from ${image} didn't return a success status at ${ready} within ${withinMs} ms, so it was removed`;

/** The containers one feature starts, over the container engine. */
export class FeatureContainers {
	private readonly started = new Set<string>();

	constructor(private readonly ports: TContainerPorts) {}

	/** Starts the container `spec` names, once the call in force admits its engine and the address it serves at, and returns once a GET of its address
	 *  returns a success status. A container of the name that an earlier run started and didn't remove, as a run that was killed leaves it, is removed
	 *  first; one another process started is refused. */
	async start(spec: TContainerSpec): Promise<void> {
		const { containers, clock, logged } = this.ports;
		admitSpawn(`the container ${spec.name} from ${spec.image}`, { executable: CONTAINER_ENGINE, ...connectionOf(spec.ready) });
		const held = await containers.labelsOf(spec.name);
		if (held !== undefined && held?.[CONTAINER_LABEL] !== spec.name) throw new Error(containerNameTakenRefusal(spec.name));
		if (held !== undefined) {
			logged(`removing the container ${spec.name} that an earlier process left behind`);
			await containers.remove(spec.name);
		}
		if (await containers.succeeds(spec.ready)) throw new Error(addressInUseRefusal(spec.name, spec.ready));
		logged(`starting the container ${spec.name} from ${spec.image}, which is pulled first when this host doesn't have it, and waiting for a GET of ${spec.ready} to succeed`);
		await containers.start(spec);
		const started = clock.now();
		const ready = await waitUntil(clock, CONTAINER_READY.withinMs, CONTAINER_READY.everyMs, async () => {
			if (await containers.succeeds(spec.ready)) return true;
			// A container that stopped as it started is removed with `--rm`, so a wait for its address ends as it leaves.
			if ((await containers.labelsOf(spec.name)) === undefined) throw new Error(containerStoppedRefusal(spec.name, spec.image, spec.ready));
			return undefined;
		});
		if (!ready) {
			await containers.remove(spec.name);
			throw new Error(containerNotReadyRefusal(spec.name, spec.image, spec.ready, CONTAINER_READY.withinMs));
		}
		logged(`the container ${spec.name} is ready at ${spec.ready}, ${Math.round((clock.now() - started) / 1000)} s after it started`);
		this.started.add(spec.name);
	}

	/** Whether this feature started the container `name`. */
	holds(name: string): boolean {
		return this.started.has(name);
	}

	/** Runs `command` in the container `name`, which a step of this feature started, and returns what it wrote to its output. A model's turn that reads
	 *  above unrestricted is refused it, since the command connects wherever the container does, and so is a statement under which a person confirms an action. */
	exec(name: string, command: string[]): Promise<{ stdout: string }> {
		refuseTurnOutside(`the container ${name}`);
		admitApart(`the container ${name}`);
		return this.ports.containers.exec(name, command);
	}

	/** Removes each container this feature started, with its storage. */
	async removeAll(): Promise<void> {
		const { containers, logged } = this.ports;
		await Promise.all(
			[...this.started].map(async (name) => {
				logged(`removing the container ${name}, with its storage, as the feature closes`);
				await containers.remove(name);
			}),
		);
		this.started.clear();
	}
}
