/**
 * The containers a feature starts, through the `docker` command: a container runs detached on the host's network, from its image,
 * pulled first where the host doesn't hold it, removed as it stops, so its storage leaves with it, and a command runs in it without a
 * shell. A GET of a container's address succeeds once it serves.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as z from "zod";
import { shellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";
import { RefusalError } from "@haibun/core/lib/domains/refusal-terms.js";
import { endpointFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import type { TContainers } from "../ports.js";
import { CONTAINER_ENGINE, CONTAINER_LABEL, CONTAINER_READY } from "../domains/containers.js";

/** Runs a program with its arguments, killed after `timeout`, and returns what it wrote to its output. */
type TRunFile = (file: string, args: string[], options: { encoding: "utf-8"; timeout: number; env: NodeJS.ProcessEnv }) => Promise<{ stdout: string }>;
/** Node's run of a program, which the composition root passes the adapter. */
export const runFile: TRunFile = promisify(execFile);
/** How long a `docker` command that doesn't pull an image waits before it is killed. */
const DOCKER_TIMEOUT_MS = 120_000;
/** How long a pull of an image waits before it is killed. A large image over a slow link takes longer than another command. */
const DOCKER_PULL_TIMEOUT_MS = 900_000;
/** How long a read of the engine's version waits before it is killed: an engine that responds states it at once. */
const DOCKER_VERSION_TIMEOUT_MS = 10_000;
/** The command that reads an object, and its option that states what it writes. */
const [INSPECT, FORMAT] = ["inspect", "--format"];
/** The labels `docker inspect` states of a container. */
const LabelsSchema = z.record(z.string(), z.string()).nullable();
/** What `docker inspect` writes where a name doesn't hold a container or an image. */
const MISSING = /No such (object|image)/;

/** What a failed `docker` command throws: the message, and what it wrote to its error output. */
const DockerFailureSchema = z.object({ message: z.string(), stderr: z.string().optional() });

/** A catch that returns `missing` where `docker` refused because the name doesn't hold what it reads, and throws any other failure. */
const orMissing =
	<T>(missing: T) =>
	(err: unknown): T => {
		if (err instanceof Error && MISSING.test(err.message)) return missing;
		throw err;
	};

/** Runs `docker` with `args` by `run`, killed after `timeoutMs`, or throws what it wrote to its error output. */
async function docker(run: TRunFile, args: string[], timeoutMs: number): Promise<{ stdout: string }> {
	try {
		const { stdout } = await run(CONTAINER_ENGINE, args, { encoding: "utf-8", timeout: timeoutMs, env: shellEnvironment() });
		return { stdout };
	} catch (err) {
		const { message, stderr } = DockerFailureSchema.parse(err);
		throw new Error(`docker ${args[0]} failed: ${stderr === undefined || stderr.trim() === "" ? message : stderr.trim()}`);
	}
}

/** The containers of the docker engine, whose commands `run` runs. */
export const dockerContainers = (run: TRunFile): TContainers => ({
	// A pull runs apart from the start, under its own time limit, so the start's limit covers the container alone.
	start: async ({ name, image, environment }) => {
		const held = await docker(run, ["image", INSPECT, image], DOCKER_TIMEOUT_MS).then(() => true, orMissing(false));
		if (!held) await docker(run, ["pull", image], DOCKER_PULL_TIMEOUT_MS);
		await docker(
			run,
			[
				"run",
				"--detach",
				"--rm",
				"--pull",
				"never",
				"--label",
				`${CONTAINER_LABEL}=${name}`,
				"--name",
				name,
				"--network",
				"host",
				...Object.entries(environment).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
				image,
			],
			DOCKER_TIMEOUT_MS,
		);
	},
	exec: (name, command) => docker(run, ["exec", name, ...command], DOCKER_TIMEOUT_MS),
	engineVersion: async () => (await docker(run, ["version", FORMAT, "{{.Server.Version}}"], DOCKER_VERSION_TIMEOUT_MS)).stdout.trim(),
	remove: async (name) => void (await docker(run, ["rm", "--force", "--volumes", name], DOCKER_TIMEOUT_MS)),
	labelsOf: async (name) => {
		const inspected = await docker(run, [INSPECT, FORMAT, "{{json .Config.Labels}}", name], DOCKER_TIMEOUT_MS).catch(orMissing(undefined));
		return inspected === undefined ? undefined : LabelsSchema.parse(JSON.parse(inspected.stdout));
	},
	// A container refuses its address's connection until it serves, which is a GET that doesn't succeed yet.
	succeeds: async (url) => {
		const response = await endpointFetch(url, "a container's ready address")(url, { signal: AbortSignal.timeout(CONTAINER_READY.everyMs) }).catch((err: unknown) => {
			if (err instanceof RefusalError) throw err;
			return undefined;
		});
		await response?.body?.cancel();
		return response?.ok === true;
	},
});
