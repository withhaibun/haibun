/**
 * The containers a feature starts: a service a feature reaches on the host's network, such as a peer instance, which the feature
 * starts from an image, runs commands in, and removes as it closes.
 */
import * as z from "zod";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The actions a container's steps require: starting one from an image, and running a command in one. */
export const CONTAINER_CAPABILITIES = { start: "Container:start", run: "Container:run" } as const;

/** The domains of a container's steps. */
export const CONTAINER_DOMAIN = {
	name: "container-name",
	image: "container-image",
	environment: "container-environment",
	command: "container-command",
	started: "container-started",
	output: "container-command-output",
} as const;

/** The label each container a feature starts carries, whose value is its name, so a later run's start finds its own leftover apart
 *  from a container another process started. */
export const CONTAINER_LABEL = "haibun.container";

/** The longest wait for a started container's address to return a success status, and the interval between its GETs. The console
 *  monitor reports the step in flight while the wait lasts. */
export const CONTAINER_READY = { withinMs: 120_000, everyMs: 500 } as const;

/** A container's name, through which a later step and the removal reach it. */
export const ContainerNameSchema = z
	.string()
	.regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/, "a container's name must be two or more letters, digits, `_`, `.` or `-`, starting with a letter or digit");
/** An image by its repository and its tag, so a change of the tag is a change of what a feature runs. */
export const ContainerImageSchema = z.string().regex(/^[a-z0-9][a-z0-9._/-]*:[A-Za-z0-9_][A-Za-z0-9_.-]*$/, "an image must include its tag, written as `repository:tag`");
/** The environment a container starts with, each variable by its name. */
export const ContainerEnvironmentSchema = fromJsonText(z.record(z.string().regex(/^[A-Z_][A-Z0-9_]*$/), z.string()));
/** A command run in a container, as its arguments, without a shell. */
export const ContainerCommandSchema = fromJsonText(z.array(z.string()).min(1));
/** A container a step started, and its address, whose GET returned a success status. */
export const ContainerStartedSchema = z.object({ name: z.string(), image: z.string(), ready: z.string() });
/** What a command run in a container wrote to its output. */
export const ContainerCommandOutputSchema = z.object({ stdout: z.string() });

/** The executable that runs a container, which a caveat on a container's start names. */
export const CONTAINER_ENGINE = "docker";

export type TContainerSpec = { name: string; image: string; environment: Record<string, string>; ready: string };

export const containerDomainDefinitions: TDomainDefinition[] = [
	declareDomain({ selectors: [CONTAINER_DOMAIN.name], schema: ContainerNameSchema, description: "A container's name, which later steps use to run commands in it" }),
	declareDomain({ selectors: [CONTAINER_DOMAIN.image], schema: ContainerImageSchema, description: "A container image by its repository and its tag" }),
	declareDomain({
		selectors: [CONTAINER_DOMAIN.environment],
		schema: ContainerEnvironmentSchema,
		description: "A container's environment, as a JSON object of each variable's value",
	}),
	declareDomain({ selectors: [CONTAINER_DOMAIN.command], schema: ContainerCommandSchema, description: "A command run in a container, as a JSON array of its arguments" }),
	declareDomain({
		selectors: [CONTAINER_DOMAIN.started],
		schema: ContainerStartedSchema,
		description: "A container a step started, once a GET of its address returned a success status",
	}),
	declareDomain({ selectors: [CONTAINER_DOMAIN.output], schema: ContainerCommandOutputSchema, description: "What a command run in a container wrote to its output" }),
];

declare module "@haibun/core/lib/domains.js" {
	interface DomainTypes {
		[CONTAINER_DOMAIN.name]: z.output<typeof ContainerNameSchema>;
		[CONTAINER_DOMAIN.image]: z.output<typeof ContainerImageSchema>;
		[CONTAINER_DOMAIN.environment]: z.output<typeof ContainerEnvironmentSchema>;
		[CONTAINER_DOMAIN.command]: z.output<typeof ContainerCommandSchema>;
	}
	interface DomainInputTypes {
		[CONTAINER_DOMAIN.environment]: z.input<typeof ContainerEnvironmentSchema>;
	}
}
