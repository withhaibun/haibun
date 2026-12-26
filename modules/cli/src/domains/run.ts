/**
 * The declarations of the runs and instances a supervisor starts: the environment a child starts with, the capabilities a
 * caller holds to supervise, the products of starting and reading a run, the kept output of a run, and the run domains.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import * as z from "zod";
import { BASE_PREFIX, INHERITED_OPTIONS, MODULE_OPTION_PREFIX, STAY, STAY_ALWAYS } from "@haibun/core/lib/domains/protocol.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { StepFailureSchema } from "@haibun/core/lib/actuality/domains/step-failure.js";
import { HAIBUN_HOST_ID_ENV, HAIBUN_SITE_KEY_ENV } from "@haibun/core/lib/domains/host-id.js";
import { namesSelfPort, withSelfPorts } from "@haibun/core/lib/domains/self-port.js";
import { LineSchema, NameSchema } from "@haibun/core/lib/domains/domains.js";
import { RUN_DOMAIN } from "@haibun/core/lib/records/domains/suite.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { CountedFields } from "@haibun/core/lib/domains/hypermedia.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import { REFUSAL_CAUSE, REMEDY, type TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** Environment names of the options a process sets for a child it starts: whether the child stays up, and which options it inherits.
 *  `HAIBUN_HOST_ID_ENV` holds a process's host id. */
export const STAY_ENV = `${BASE_PREFIX}${STAY}`;
const INHERITED_OPTIONS_ENV = `${BASE_PREFIX}${INHERITED_OPTIONS}`;
/** The environment name of a process's key, which names its actuality and so its records. */
export const KEY_ENV = `${BASE_PREFIX}KEY`;

/** A test run, as a refusal names it: of a step that requires it to have passed, or of a run whose features' dependencies hold as
 *  they were when its group last ran. */
export const TEST_RUN = "TestRun";
/** The states of a group's dependencies against its recorded outcome: unchanged, which refuses a run that would repeat it, or changed. */
export const RUN_DEPENDENCIES = { unchanged: "unchanged", changed: "changed" } as const;
/** The states of a test run that a read or a refusal names: its process runs or has ended, it is in flight until its caller reads that it
 *  ended, or it stands after its features finish, so its steps can be called. */
export const RUN_STATE = { running: "running", ended: "ended", inFlight: "in flight", standing: "standing" } as const;
/** Returns the refusal of a step that requires the test run `run` to be `requires` where it is `state`, with the step to call as its remedy. */
export const runStateRefusal = (run: string, state: string, requires: string, step: string): TCausedRefusal => ({
	refused: { cause: REFUSAL_CAUSE.lifecycle, record: { persistedAs: TEST_RUN, id: run }, state, requires: [requires] },
	remedy: { do: REMEDY.call, step },
});
/** The step that notes a group's dependencies changed, which the refusal of a repeated run names as its remedy. */
export const NOTE_CHANGED_STEP = "TestRunnerStepper-noteEverythingChanged";

/**
 * The environment variable that holds an instance's serving port. It is the web server's own option.
 * This file names it because a launcher assigns a port to an instance whose steppers the launcher doesn't hold.
 * The launcher returns that port to its caller as the instance's serving port, so the assignment can't depend on the
 * steppers the launcher registers.
 */
export const INSTANCE_PORT_ENV = `${MODULE_OPTION_PREFIX}WEBSERVERSTEPPER_PORT`;
/** The environment variable that holds the interface an instance listens on: the web server's own INTERFACE option, which a start states to the
 *  caveats of its call, as it states its port. */
export const INSTANCE_INTERFACE_ENV = `${MODULE_OPTION_PREFIX}WEBSERVERSTEPPER_INTERFACE`;
/** The environment variable that holds the origins an instance serves at, comma-separated: the web server's own ORIGINS option, which a
 *  supervisor states for a space it provisions, as it states its port. */
export const INSTANCE_ORIGINS_ENV = `${MODULE_OPTION_PREFIX}WEBSERVERSTEPPER_ORIGINS`;

/** The message for a site key that names a port relative to the web server's where the port the web server states is unset. */
export const sitePortUnsetRefusal = (siteKey: string): string =>
	`${HAIBUN_SITE_KEY_ENV} "${siteKey}" gives a port relative to the web server's, but ${INSTANCE_PORT_ENV} isn't set. Set ${INSTANCE_PORT_ENV} to the web server's port.`;

/** Returns the site key `siteKey` with each port it names relative to the web server's own resolved against the port `moduleOptions`
 *  state, as `did:web:127.0.0.1%3Aself+10` names the relay before the web server. Throws where it names one and the options don't
 *  state the port. */
export function resolvedSiteKey(siteKey: string, moduleOptions: Record<string, string | undefined>): string {
	if (!namesSelfPort(siteKey)) return siteKey;
	const port = moduleOptions[INSTANCE_PORT_ENV];
	if (port === undefined) throw new Error(sitePortUnsetRefusal(siteKey));
	return withSelfPorts(siteKey, Number(port));
}

/** The stepper that supervises runs and instances, by the entry a config lists it under. A suite's process loads it to start each config's run. */
export const SUPERVISOR_STEPPER = "@haibun/cli/instance-stepper";

/** The number of characters of a run's output that RunTail keeps. RunTail drops older output. A read from a cursor
 *  before the kept output returns the dropped count, so a gap doesn't read as complete output. */
export const RUN_TAIL_CHARS = 200_000;

/**
 * The capabilities a caller must hold to supervise a process, as ZCAP-LD `allowedAction` values.
 *
 * Each value names one action. The step that performs the action declares it.
 * A step that calls another step declares the action of the step it calls, so a caller can't perform an action through
 * another step when it can't perform that action directly.
 * Grants are per action. "May start runs" and "may stop runs" are separate grants, and either can be revoked while the other remains.
 *
 * `proveStep` performs the check in the same way for a feature line, an RPC call, an MCP tool call and a model's tool call.
 * The caller's capability comes from the authority the step executes under, so the steps here don't read one.
 */
export const SUPERVISOR_CAPABILITIES = {
	/** Start a serving instance from a directory of features. */
	launch: "Instance:launch",
	/** Start a run of features. A run executes its features' steps on this machine. */
	run: "Instance:run",
	/** Read a run's output verbatim, wait for a run, and list the instances and runs this process started. */
	read: "Instance:read",
	/** End a run or an instance this process started. */
	stop: "Instance:stop",
} as const;

/** The products that starting a run and reading a run return. Both schemas are exported so a caller parses the products rather than asserting a shape. */
export const runStartedSchema = z.object({ run: z.string(), where: z.string(), filter: z.string(), record: z.string() });
/** A step that failed as a run's own failure, with the id of its SeqPath record in the supervisor's store. */
export const RunFailureSchema = StepFailureSchema.extend({ record: z.string() });
export type TRunFailure = z.infer<typeof RunFailureSchema>;
export const runReadSchema = z.object({
	run: z.string(),
	status: z.string(),
	exitCode: z.number().nullable(),
	cursor: z.number(),
	output: z.string(),
	dropped: z.number(),
	// The counts a run has reported so far. They accrue from every chunk of its output, not from the kept tail, so they
	// stay complete when the output exceeds the tail.
	features: z.number(),
	steps: z.number(),
	/** The status of a run's actuality, as the actuality machine that read its events holds it. A standing run's
	 *  actuality ends and its process keeps serving without exiting, so a caller waits on this status rather than on an exit. */
	actuality: z.enum(LEVEL_STATUS),
	/** Each step that failed as the actuality's own failure. */
	failures: z.array(RunFailureSchema),
	/** The artifact path of each of the latest images its features captured, a page's screenshot or a graph's still. */
	images: z.array(z.string()),
	/** The artifact path of the latest HTML its features saved, such as the report of its last feature. */
	report: z.string().optional(),
	...CountedFields,
});

/**
 * The kept output of a run or an instance. It holds a bounded tail that a reader reads from a cursor, and it counts the characters it drops.
 * A read from a cursor before the kept output returns the number of requested characters that were dropped.
 */
export class RunTail {
	/** The kept chunks, in arrival order. `since` joins them on a read, so `append` doesn't copy the whole tail for each
	 *  line a run prints. */
	private chunks: string[] = [];
	private keptChars = 0;
	private droppedChars = 0;
	constructor(private readonly keep: number) {}

	append(text: string): void {
		if (text === "") return;
		// Only a chunk longer than the tail is sliced to its end. The loop below drops older chunks whole.
		if (text.length > this.keep) {
			this.droppedChars += text.length - this.keep;
			text = text.slice(-this.keep);
		}
		this.chunks.push(text);
		this.keptChars += text.length;
		while (this.keptChars > this.keep) {
			// The kept characters are those of the chunks, so a chunk is held while they exceed the tail.
			const dropped = itemAt(this.chunks, 0);
			this.chunks.shift();
			this.keptChars -= dropped.length;
			this.droppedChars += dropped.length;
		}
	}

	/** Returns the output logged after `cursor`, the cursor to read from next, and the number of requested characters that were dropped. */
	since(cursor: number): { output: string; cursor: number; dropped: number } {
		const from = Math.max(0, cursor - this.droppedChars);
		return { output: this.chunks.join("").slice(from), cursor: this.droppedChars + this.keptChars, dropped: Math.max(0, this.droppedChars - cursor) };
	}
}

/** The operating system's variables a child receives, which node, a browser and a terminal read to run: where programs and the user's
 *  files are, the user, the locale and time zone, the temporary directory, the display a headed browser opens on, where browsers are
 *  installed, and the terminal's colours. A child doesn't receive the shell's other variables, so a secret in the shell, such as an API
 *  key or a cloud credential, stays with this process. A child that needs one states it in its own config or `.env`. */
const OS_VARIABLES = new Set([
	"PATH",
	"HOME",
	"USER",
	"LOGNAME",
	"SHELL",
	"LANG",
	"LANGUAGE",
	"TZ",
	"TMPDIR",
	"TMP",
	"TEMP",
	"TERM",
	"NODE_ENV",
	"DISPLAY",
	"WAYLAND_DISPLAY",
	"XDG_RUNTIME_DIR",
	"DBUS_SESSION_BUS_ADDRESS",
	"PLAYWRIGHT_BROWSERS_PATH",
	"CI",
	"FORCE_COLOR",
	"NO_COLOR",
	"SYSTEMROOT",
	"USERPROFILE",
	"APPDATA",
	"LOCALAPPDATA",
]);
/** The prefix of the locale variables, which a child receives with the other variables of `OS_VARIABLES`. */
const LOCALE_PREFIX = "LC_";

/**
 * Returns the environment of a child process, built from `shell`, the environment the shell gave this process, which `process.env` holds unchanged. The child receives the
 * operating system's variables of `OS_VARIABLES`, and of haibun's options only those `inherited` names, the options that declare
 * themselves inherited. Every other variable stays with this process, so a child takes its port, identity, origins, store, keys and
 * secrets from its own configuration, and doesn't receive what this process's shell, `.env` or config's env state. `port` sets the port the child's web server listens on, so two children can execute
 * at once, and `standing` sets whether the child stays up after its features finish. `hostId` sets the child's host id.
 */
export function runEnvironment(shell: NodeJS.ProcessEnv, port: number, standing: boolean, hostId: number | undefined, inherited: readonly string[]): NodeJS.ProcessEnv {
	const passed = new Set(inherited);
	const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(shell).filter(([name]) => passed.has(name) || OS_VARIABLES.has(name) || name.startsWith(LOCALE_PREFIX)));
	// A child that doesn't load an inherited option's stepper leaves the option unread, so it reads which options it inherited.
	const options = Object.keys(env).filter((option) => option.startsWith(MODULE_OPTION_PREFIX));
	if (options.length > 0) env[INHERITED_OPTIONS_ENV] = options.join(",");
	if (port > 0) env[INSTANCE_PORT_ENV] = String(port);
	if (standing) env[STAY_ENV] = STAY_ALWAYS;
	// A child with a host id is a separate host. Its seqPaths identify the host that produced them, and this process can register its
	// steps under that id.
	if (hostId !== undefined) env[HAIBUN_HOST_ID_ENV] = String(hostId);
	return env;
}

/** The file descriptor a supervised child writes its events to, which its supervisor alone reads. The child's launcher passes it to the
 *  process that runs its features, and Node closes it in every program that process starts, so what a step or a program writes to standard
 *  output is prose and doesn't state an event. */
export const EVENTS_DESCRIPTOR = 3;
/** The variable that states a process holds EVENTS_DESCRIPTOR. That process takes it out of its shell's environment, so a run or an
 *  instance it starts doesn't read it. */
export const EVENTS_CHANNEL = `${BASE_PREFIX}EVENTS_CHANNEL`;
/** Returns the environment `env` of a process that is started with EVENTS_DESCRIPTOR. */
export const withEventsChannel = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ ...env, [EVENTS_CHANNEL]: "true" });

/** Whether a part of a feature filter compiles as a regular expression. haibun-cli matches each part against a feature's path. */
const isPattern = (part: string): boolean => {
	try {
		new RegExp(part);
		return true;
	} catch {
		return false;
	}
};
/** The message for a feature filter part that isn't a pattern of feature paths. */
export const FILTER_PART_NOT_REGEX =
	"has a part that isn't a regular expression. A lone * isn't a regular expression, and .* matches every path. Correct that part, or leave the filter empty to run every feature";

/** A feature filter: patterns of feature paths separated by commas, as haibun-cli takes them. An empty filter selects every feature. */
const FeatureFilterSchema = z.string().refine((filter) => filter.split(",").every(isPattern), FILTER_PART_NOT_REGEX);
/** The domain of the statements a run is given in place of features. */
export const RUN_STATEMENTS_DOMAIN = "run-statements";
/** The statements of a run, each one line of its feature, in their order. */
export const RunStatementsSchema = fromJsonText(z.array(LineSchema.trim().min(1)).min(1));
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[RUN_DOMAIN.name]: z.output<typeof NameSchema>;
		[RUN_DOMAIN.featureFilter]: z.output<typeof FeatureFilterSchema>;
		[RUN_DOMAIN.place]: z.output<typeof NameSchema>;
		[RUN_STATEMENTS_DOMAIN]: z.output<typeof RunStatementsSchema>;
	}
}
/** The module options a child leaves unread without a warning where it doesn't load their stepper: each of `inherited`, which its
 *  supervisor passed, that the child's own config doesn't state and whose value it holds as the environment passed it. An option the
 *  config states, or one set apart from the supervisor, still warns, so a mistyped option of the child's own is still named. */
export const unreadInherited = (
	inherited: readonly string[] | undefined,
	stated: Record<string, string> | undefined,
	env: NodeJS.ProcessEnv,
	held: Record<string, string>,
): string[] => (inherited === undefined ? [] : inherited.filter((name) => stated?.[name] === undefined && env[name] !== undefined && env[name] === held[name]));

/** The domains of the instances a process starts: one instance it started, several it starts together, and those it started. */
export const INSTANCE_DOMAIN = { started: "instance-started", launches: "instance-launches", startedTogether: "instances-started" } as const;
/** An instance a process started: its url, its site principal and its host id. */
export const InstanceStartedSchema = z.object({ url: z.string(), site: z.string(), hostId: z.number() });
/** Whether each of `launches` states its `key` once. */
const eachOnce =
	(key: "port" | "hostId") =>
	(launches: readonly Record<"port" | "hostId", number>[]): boolean =>
		new Set(launches.map((launch) => launch[key])).size === launches.length;
/** Instances a step starts together, each by the config its base holds, its port and its host id, each port and host id once. */
const InstanceLaunchesSchema = fromJsonText(
	z
		.array(z.object({ where: z.string().min(1), port: z.number().int().positive(), hostId: z.number().int().positive() }).strict())
		.min(2)
		.refine(eachOnce("port"), "uses a port twice. Give each instance its own port")
		.refine(eachOnce("hostId"), "uses a host id twice. Give each instance its own host id"),
);
const InstancesStartedSchema = z.object({ instances: z.array(InstanceStartedSchema), ...CountedFields });
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[INSTANCE_DOMAIN.launches]: z.output<typeof InstanceLaunchesSchema>;
	}
}
export const instanceDomainDefinitions: TDomainDefinition[] = [
	declareDomain({
		selectors: [INSTANCE_DOMAIN.started],
		schema: InstanceStartedSchema,
		description: "An instance a process started, with its url, its site principal and its host id",
	}),
	declareDomain({
		selectors: [INSTANCE_DOMAIN.launches],
		schema: InstanceLaunchesSchema,
		description: "Instances a step starts together, as a JSON array of two or more entries. Each entry gives a config, a port and a host id, and no port or host id is repeated",
	}),
	declareDomain({
		selectors: [INSTANCE_DOMAIN.startedTogether],
		schema: InstancesStartedSchema,
		list: listOf(InstancesStartedSchema, "instances"),
		description: "The instances a step started together, each with its url, its site principal and its host id",
	}),
];

/** The domain of a feature filter. */
export const featureFilterDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [RUN_DOMAIN.featureFilter],
	schema: FeatureFilterSchema,
	description:
		"Comma-separated regular expressions that select the features a run executes by path. A feature is selected when its path matches any of them. haibun-cli takes the same form. Two examples are graph and a.*b, and ^(?!.*(a|b)) leaves out each feature whose path contains a or b. An empty filter runs every feature",
});
export const runDomainDefinitions: TDomainDefinition[] = [
	declareDomain({ selectors: [RUN_DOMAIN.name], schema: NameSchema, description: "The name of a started run. The steps that read, wait for and stop a run take this name" }),
	featureFilterDomainDefinition,
	declareDomain({
		selectors: [RUN_DOMAIN.place],
		schema: NameSchema,
		description:
			"Where a run reads its config and features: a config file, or a directory that holds a config.json, by its path or its package's export, and after a comma each waypoint library it reads. Git tracks each, or it is in a directory that WRITE_DIRECTORIES states and its caller may write the host's files",
	}),
	declareDomain({
		selectors: [RUN_STATEMENTS_DOMAIN],
		schema: RunStatementsSchema,
		description: "The statements a run executes in place of features, as a JSON array of one or more lines, as haibun-cli takes each after --statement",
	}),
	declareDomain({
		selectors: [RUN_DOMAIN.started],
		schema: runStartedSchema,
		description: "A run a process started: its directory, its feature filter, and the id of its actuality's record",
	}),
	declareDomain({
		selectors: [RUN_DOMAIN.read],
		schema: runReadSchema,
		list: listOf(runReadSchema, "failures"),
		description: "A run's output since a cursor, its status, and the outcome accrued from its events",
	}),
	declareDomain({ selectors: [RUN_DOMAIN.stopped], schema: z.object({ run: z.string() }), description: "A run a process ended" }),
];
