/**
 * A container a feature starts: it runs from its image with its environment, and is ready once a GET of its address returns a success
 * status, within `CONTAINER_READY.withinMs`. A container whose address fails until then is removed, and the step fails with the address.
 */
import { CONTAINER_LABEL, CONTAINER_READY, type TContainerSpec } from "../domains/containers.js";
import type { TContainerPorts } from "../ports.js";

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
	if (!(await containers.holds(spec.image))) {
		logged(`pulling ${spec.image}, which this host doesn't hold yet`);
		await containers.pull(spec.image);
	}
	logged(`starting the container ${spec.name} from ${spec.image}, and waiting for a GET of ${spec.ready} to succeed`);
	await containers.start(spec);
	const started = clock.now();
	const until = started + CONTAINER_READY.withinMs;
	let reported = started;
	while (!(await containers.succeeds(spec.ready))) {
		if (clock.now() - reported >= CONTAINER_READY.reportEveryMs) {
			reported = clock.now();
			logged(`waiting for ${spec.name} at ${spec.ready}: ${Math.round((reported - started) / 1000)} s of ${CONTAINER_READY.withinMs / 1000} s`);
		}
		// A container that stopped as it started is removed with `--rm`, so a wait for its address ends as it leaves.
		if ((await containers.labelsOf(spec.name)) === undefined) throw new Error(`the container ${spec.name} from ${spec.image} stopped before a GET of ${spec.ready} succeeded`);
		if (clock.now() >= until) {
			await containers.remove(spec.name);
			throw new Error(`the container ${spec.name} from ${spec.image} didn't return a success status at ${spec.ready} within ${CONTAINER_READY.withinMs} ms, so it was removed`);
		}
		await clock.wait(CONTAINER_READY.everyMs);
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
