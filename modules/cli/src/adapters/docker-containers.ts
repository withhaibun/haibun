/**
 * The containers a feature starts, through the `docker` command: a container runs detached on the host's network, from its image,
 * pulled where the host doesn't hold it, removed as it stops, so its storage leaves with it, and a command runs in it without a shell. A GET of a container's address succeeds once it serves.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { TContainers } from "../ports.js";
import { CONTAINER_LABEL, CONTAINER_READY } from "../domains/containers.js";

const run = promisify(execFile);
const DOCKER = "docker";
const DOCKER_TIMEOUT_MS = 120_000;
/** The command that reads an object, and its option that states what it writes. */
const [INSPECT, FORMAT] = ["inspect", "--format"];
/** The labels `docker inspect` states of a container. */
const LabelsSchema = z.record(z.string(), z.string()).nullable();
/** What `docker inspect` writes where a name doesn't hold a container. */
const MISSING = /No such object/;

/** What a failed `docker` command throws: the message, and what it wrote to its error output. */
const DockerFailureSchema = z.object({ message: z.string(), stderr: z.string().optional() });

/** A catch that returns `missing` where `docker` refused because the name doesn't hold what it reads, and throws any other failure. */
const orMissing =
	<T>(missing: T) =>
	(err: unknown): T => {
		if (err instanceof Error && MISSING.test(err.message)) return missing;
		throw err;
	};

/** Runs `docker` with `args`, or throws what it wrote to its error output. */
async function docker(args: string[]): Promise<{ stdout: string }> {
	try {
		const { stdout } = await run(DOCKER, args, { encoding: "utf-8", timeout: DOCKER_TIMEOUT_MS });
		return { stdout };
	} catch (err) {
		const { message, stderr } = DockerFailureSchema.parse(err);
		throw new Error(`docker ${args[0]} failed: ${stderr === undefined || stderr.trim() === "" ? message : stderr.trim()}`);
	}
}

export const dockerContainers: TContainers = {
	start: async ({ name, image, environment }) =>
		void (await docker([
			"run",
			"--detach",
			"--rm",
			"--pull",
			"missing",
			"--label",
			`${CONTAINER_LABEL}=${name}`,
			"--name",
			name,
			"--network",
			"host",
			...Object.entries(environment).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
			image,
		])),
	exec: (name, command) => docker(["exec", name, ...command]),
	remove: async (name) => void (await docker(["rm", "--force", "--volumes", name])),
	labelsOf: async (name) => {
		const inspected = await docker([INSPECT, FORMAT, "{{json .Config.Labels}}", name]).catch(orMissing(undefined));
		return inspected === undefined ? undefined : LabelsSchema.parse(JSON.parse(inspected.stdout));
	},
	// A container refuses its address's connection until it serves, which is a GET that doesn't succeed yet.
	succeeds: async (url) => {
		const response = await fetch(url, { signal: AbortSignal.timeout(CONTAINER_READY.everyMs) }).catch(() => undefined);
		await response?.body?.cancel();
		return response?.ok === true;
	},
};
