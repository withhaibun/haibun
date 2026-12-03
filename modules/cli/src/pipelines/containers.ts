/**
 * A container a feature starts: it runs from its image with its environment, and is ready once a GET of its address returns a success
 * status, within `CONTAINER_READY.withinMs`. A container whose address fails until then is removed, and the step fails with the address.
 */
import { waitUntil } from "@haibun/core/lib/pipelines/polling.js";
import { CONTAINER_ENGINE, CONTAINER_LABEL, CONTAINER_READY, type TContainerSpec } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";
import { admitOpening } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";

/** Starts the container `spec` names, and returns once a GET of its address returns a success status. A container of the name that an
 *  earlier run started and didn't remove, as a run that was killed leaves it, is removed first; one another process started is refused. */
export async function startContainer({ containers, clock, logged }: TContainerPorts, spec: TContainerSpec): Promise<void> {
	const held = await containers.labelsOf(spec.name);
	if (held !== undefined && held?.[CONTAINER_LABEL] !== spec.name)
		throw new Error(`a container named ${spec.name} runs, which a feature didn't start, so the feature's container isn't started over it`);
	if (held !== undefined) {
		logged(`removing the container ${spec.name} an earlier process left`);
		await containers.remove(spec.name);
	}
	logged(`starting the container ${spec.name} from ${spec.image}, pulled where this host doesn't hold it, and waiting for a GET of ${spec.ready} to succeed`);
	admitOpening({ action: CAVEATED_ACTION.spawn, what: `the container ${spec.name} from ${spec.image}`, executable: CONTAINER_ENGINE });
	await containers.start(spec);
	const started = clock.now();
	const ready = await waitUntil(clock, CONTAINER_READY.withinMs, CONTAINER_READY.everyMs, async () => {
		if (await containers.succeeds(spec.ready)) return true;
		// A container that stopped as it started is removed with `--rm`, so a wait for its address ends as it leaves.
		if ((await containers.labelsOf(spec.name)) === undefined) throw new Error(`the container ${spec.name} from ${spec.image} stopped before a GET of ${spec.ready} succeeded`);
		return undefined;
	});
	if (!ready) {
		await containers.remove(spec.name);
		throw new Error(`the container ${spec.name} from ${spec.image} didn't return a success status at ${spec.ready} within ${CONTAINER_READY.withinMs} ms, so it was removed`);
	}
	logged(`the container ${spec.name} serves at ${spec.ready}, ${Math.round((clock.now() - started) / 1000)} s after it started`);
}

/** Runs `command` in the container `name`, which a step of this feature started, and returns what it wrote to its output. */
export const commandIn = ({ containers }: TContainerPorts, name: string, command: string[]): Promise<{ stdout: string }> => containers.exec(name, command);

/** Removes each container `names` holds, with its storage. */
export async function removeContainers({ containers, logged }: TContainerPorts, names: Iterable<string>): Promise<void> {
	await Promise.all(
		[...names].map(async (name) => {
			logged(`removing the container ${name}, with its storage, as the feature closes`);
			await containers.remove(name);
		}),
	);
}
