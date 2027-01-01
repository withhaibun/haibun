import { BaseOptionsSchema, type TBaseOptions, type TEnvVariables, type TModuleOptions, type TProtoOptions } from "../actuality/domains/world.js";
import type { TSpecl } from "../actuality/domains/actuality.js";
import { parseRunPolicyOption, RUN_POLICY } from "../../run-policy/domains/run-policy.js";
import {
	BASE_PREFIX,
	CONTINUE_AFTER_ERROR,
	DEFAULT_DEST,
	INHERITED_OPTIONS,
	MODULE_OPTION_PREFIX,
	ONCE,
	LOG_LEVEL_INFO,
	PORT_OFFSET,
	READ_DIRECTORIES,
	OPERATOR_HOSTS,
	READS_HOSTS,
	SHOWN_LOG_LEVELS,
	STATE_DIRECTORY,
	STAY_ALWAYS,
	STAY_FAILURE,
	STEP_DELAY,
	WRITE_DIRECTORIES,
} from "./protocol.js";
import { READ_HOST_ENTRY, READ_HOST_GRAMMAR } from "./read-hosts.js";
import { connectionOf } from "./egress.js";
import { StepperKinds, type TBaseRead, type TOptionDeclaration, type TStepperOption } from "../steps/domains/stepper.js";
import { isSecretUndeclared } from "../steps/domains/secrets.js";
import { boolOrError, errorDetail, intOrError, optionOrError, stringOrError } from "./util.js";

/** The name and the value of each variable the ENV option passes, where it states them. */
const passedVariables = (input: string): (string | undefined)[][] => input.split(",").map((pair) => pair.split("=").map((part) => part.trim()));

/** The option that states the directories whose files a step may `use` by a path its caller states. */
const directoriesOption = (use: string) => ({
	desc: `the directories, separated by commas, each by its path from the directory a run starts in or by its package's export, whose files a step may ${use} by a path its caller states. Unset, a step may not ${use} a file that way. The files an instance keeps for itself, such as its keys, its store and its settings files, are never among them`,
	parse: (input: string) => {
		const directories = input.split(",").map((directory) => directory.trim());
		return directories.includes("")
			? { parseError: `${JSON.stringify(input)} doesn't state a list of directories: write each one, separated by a comma` }
			: { result: directories };
	},
});

/** Returns the parse of the option `option`, which states hosts: the hosts its input lists, or the error of each entry that isn't one. */
const hostsOrError =
	(option: string) =>
	(input: string): { result: string[] } | { parseError: string } => {
		const hosts = input.split(",").map((host) => host.trim());
		const unread = hosts.filter((host) => !READ_HOST_ENTRY.test(host));
		return unread.length === 0 ? { result: hosts } : { parseError: `${option} states ${unread.map((host) => JSON.stringify(host)).join(", ")}: ${READ_HOST_GRAMMAR}` };
	};

/** What is stated of the value of the setting `name`, which a digest reads. */
export type TSettingText = (name: string, value: string) => string;

/** The categories of the base options, a closed list: every option of a stepper states one, by the base option it reads or by the category alone. `run` holds what the four of a
 *  deployment (its hosts, its folders of state, its storage and its endpoints) don't: how a run executes and what it shows. */
export const OPTION_CATEGORY = { hosts: "hosts", state: "state", storage: "storage", endpoints: "endpoints", run: "run" } as const;
export type TOptionCategory = (typeof OPTION_CATEGORY)[keyof typeof OPTION_CATEGORY];
/** What each category's options state, as the heading of the category in an env file. */
export const CATEGORY_STATES: Record<TOptionCategory, string> = {
	hosts: "the hosts the instance is, reaches and serves",
	state: "the folders of what the instance keeps and reads",
	storage: "the storage stepper that holds a run's files",
	endpoints: "the services the instance calls",
	run: "how a run executes and what it shows",
};
/** A base option's declaration: what an option's declaration states, with its category. */
export type TBaseOption = TOptionDeclaration & { category: TOptionCategory };
const { hosts, state, storage, run } = OPTION_CATEGORY;

/** The options every run reads. One that a supervisor, a script or a test run states, and no operator of a deployment, is declared `internal`, and an example of an
 *  environment leaves it out. */
export class BaseOptions {
	static options = {
		KEY: { category: run, internal: true, desc: "actuality key (defaults to serialtime)", parse: stringOrError },
		STAY: {
			category: run,
			desc: `stay running after actuality's features end: ${STAY_ALWAYS}, ${STAY_FAILURE}`,
			parse: (result: string) => optionOrError(result, [STAY_ALWAYS, STAY_FAILURE]),
		},
		[ONCE]: {
			category: run,
			internal: true,
			desc: "run a group only when one of its dependencies has changed since it last passed. A run that stays up to serve always runs. Setting this applies --once to every run that inherits it",
			parse: (input: string) => boolOrError(input),
		},
		NDJSON: {
			category: run,
			internal: true,
			desc: "write actuality's events as NDJSON on stdout for a calling process to read. A loaded monitor stepper doesn't suppress them while this option is set",
			parse: (input: string) => boolOrError(input),
		},
		[CONTINUE_AFTER_ERROR]: { category: run, internal: true, desc: `continue after error`, parse: (input: string) => boolOrError(input) },
		[INHERITED_OPTIONS]: {
			category: run,
			internal: true,
			desc: "the module options a supervisor's environment passed to this process, separated by commas. The process ignores one of these without a warning when it doesn't load that option's stepper. A supervisor sets this",
			parse: (input: string) =>
				input === "" ? { parseError: `${INHERITED_OPTIONS} must list the module options a supervisor passed, and it is empty` } : { result: input.split(",") },
		},
		// A run applies its log level to each process it starts.
		LOG_LEVEL: {
			category: run,
			desc: SHOWN_LOG_LEVELS.join(", "),
			default: LOG_LEVEL_INFO,
			inherited: true,
			parse: (result: string) => optionOrError(result, [...SHOWN_LOG_LEVELS]),
		},
		ENV: {
			category: run,
			desc: "pass variables: var=value[,var2=value]",
			parse: (input: string, cur: TEnvVariables) => {
				const env: TEnvVariables = { ...cur };
				for (const [k, v] of passedVariables(input)) {
					if (!k && !v) continue;
					if (!k) throw Error(`ENV value ${v} doesn't have a key: write key=${v}`);
					if (v === undefined) return { parseError: `ENV ${k} doesn't have a value: write ${k}=value` };
					if (cur[k] || env[k]) return { parseError: `ENV ${k} is already defined: define each variable once` };
					env[k] = v;
				}
				return { env };
			},
			secrets: (input: string) => passedVariables(input).flatMap(([name, value]) => (name !== undefined && value !== undefined && isSecretUndeclared(name, value) ? [value] : [])),
		},
		[STEP_DELAY]: { category: run, internal: true, desc: "delay between steps", parse: (input: string) => intOrError(input) },
		// A process that actuality starts, such as an instance its features launch, opens the port its launcher derives from actuality's
		// moved port, so the option isn't inherited.
		[PORT_OFFSET]: {
			category: run,
			internal: true,
			desc: "add this number to each port actuality's steppers open, whether an option sets the port or the stepper uses its default, so two runs of one config on one host don't use the same port",
			parse: (input: string) => intOrError(input),
		},
		[RUN_POLICY]: {
			category: run,
			desc: 'a run policy: "place dir:access[,dir:access]". --run-policy sets the same for one run',
			parse: (input: string) => {
				try {
					parseRunPolicyOption(input);
					return { result: input };
				} catch (e) {
					return { parseError: errorDetail(e) };
				}
			},
		},
		[StepperKinds.STORAGE]: {
			category: storage,
			desc: "the storage stepper that holds the files of every stepper actuality loads, such as StorageFS. Unset, the one storage stepper it loads",
			parse: stringOrError,
		},
		[STATE_DIRECTORY]: {
			category: state,
			desc: "the root folder of what the instance keeps, by its path from the directory it starts in. Each option of a folder of state, such as a store of records or a folder of keys, is a folder under it where that option isn't set. Unset, each such option takes its own default",
			parse: stringOrError,
		},
		[READ_DIRECTORIES]: { category: state, ...directoriesOption("read") },
		[WRITE_DIRECTORIES]: { category: state, ...directoriesOption("write") },
		[READS_HOSTS]: {
			category: hosts,
			desc: "the hosts, separated by commas, that actuality reaches beside those its config's readsHosts names, such as a model's or a mail server's: each by its name, its address, a CIDR range or a *. wildcard, with an optional :port",
			parse: hostsOrError(READS_HOSTS),
		},
		[OPERATOR_HOSTS]: {
			category: hosts,
			desc: "the hosts, separated by commas, that the operator of the deployment runs beside the services whose address an option is set to, such as a picture service of their own: each as READS_HOSTS states a host, best with its :port. A call of a model's turn sends such a host what the turn reads, confidential records too. Unset, a host that isn't this instance receives what an unrestricted reader does. A host that READS_HOSTS states isn't one of these unless this option states it",
			parse: hostsOrError(OPERATOR_HOSTS),
		},
		HOST_ID: {
			category: run,
			desc: "integer id of this haibun instance. It prefixes every seqPath, so two hosts' seqPaths don't collide",
			parse: (input: string) => intOrError(input),
		},
		SITE_KEY: {
			category: hosts,
			desc: "the DID of this instance, such as a did:web whose document the instance serves. A value that isn't a DID becomes did:site:<value>. When unset, the instance is did:site:<HOST_ID>",
			parse: stringOrError,
		},
		HOST_PROJECT_DIR: {
			category: state,
			internal: true,
			desc: "the project's directory on the host, which a recording's container mounts as its working directory. The address of each file a run reports is under it",
			parse: stringOrError,
		},
	} satisfies Record<string, TBaseOption>;
}
/** The name of a base option. */
export type TBaseOptionName = keyof typeof BaseOptions.options & keyof TBaseOptions;
/** The base options by name, each as a base option's declaration. */
export const declaredBaseOptions: Readonly<Record<string, TBaseOption>> = BaseOptions.options;

/** The read of the base option `option` for a stepper's option that isn't set: `derive` returns the option's value from the base option's, as a folder under a root. An option's
 *  declaration states this as its `base`. */
export const baseRead = <B extends TBaseOptionName>(option: B, derive: (value: NonNullable<TBaseOptions[B]>) => string | undefined): TBaseRead => ({
	option,
	read: (options) => {
		const value = options[option];
		return value === undefined ? undefined : derive(value);
	},
});
/** The read of the folder `name` under the root folder of state, for an option of a folder the instance keeps: the option's `base`. */
export const stateFolder = (name: string): TBaseRead => baseRead(STATE_DIRECTORY, (root) => `${root.replace(/\/+$/, "")}/${name}`);
/** The read of the base option that names the storage stepper, for a stepper's own option of it that isn't set. */
const storageStepper: TBaseRead = baseRead(StepperKinds.STORAGE, (name) => name);
/** A stepper's own option of the storage stepper that holds `holds`. Set, it names a storage stepper for that stepper alone. Unset, it reads the base option, and where that
 *  isn't set either the stepper uses the one storage stepper actuality loads. */
export const storageOption = (holds: string): TStepperOption => ({
	base: storageStepper,
	desc: `The storage stepper that holds ${holds}. Unset, the one the base option ${StepperKinds.STORAGE} names, else the one storage stepper loaded.`,
	parse: stringOrError,
});
/** The host and the port of the service at `address`, as an entry of a hosts option states them. An option whose value is such an address declares this as its `runs`. */
export const endpointHost = (address: string): readonly string[] => {
	const { host, port } = connectionOf(address);
	return [`${host.includes(":") ? `[${host}]` : host}:${port}`];
};
/** The category of a stepper's option: the one it states, or its base option's. */
export const categoryOf = ({ base }: Pick<TStepperOption, "base">): TOptionCategory => (typeof base === "string" ? base : BaseOptions.options[base.option].category);

type TEnv = { [name: string]: string | undefined };

/** The message for an option the environment or the config states that no base option names. */
export const notAnOptionRefusal = (option: string): string => `${option} isn't an option`;

/** Returns a run's options. A base option takes its default unless the config's options state it, and the environment states it over
 *  either. A variable that the config's env declares, which features read, takes the environment's value over the config's. A module option takes the base config's value unless an environment variable sets it. Throws where a value doesn't parse
 *  or doesn't name an option. */
export function processBaseEnvToOptionsAndErrors(env: TEnv, specl: TSpecl): TProtoOptions {
	const options: Record<string, unknown> = { DEST: DEFAULT_DEST };
	const moduleOptions: TModuleOptions = { ...specl.moduleOptions };

	const errors: string[] = [];
	let nenv: TEnvVariables = Object.fromEntries(Object.entries(specl.env ?? {}).map(([name, value]) => [name, env[name] ?? value]));

	const baseOptions = declaredBaseOptions;
	for (const [k, v] of Object.entries(baseOptions)) if (v.default !== undefined) options[k] = v.default;

	const stated: Record<string, string> = { ...specl.options };
	for (const [k, value] of Object.entries(env)) {
		if (value === undefined || !k.startsWith(BASE_PREFIX)) continue;
		if (k.startsWith(MODULE_OPTION_PREFIX)) moduleOptions[k] = value;
		else stated[k.replace(BASE_PREFIX, "")] = value;
	}
	for (const [opt, value] of Object.entries(stated)) {
		const baseOption = baseOptions[opt];
		if (baseOption === undefined) {
			errors.push(notAnOptionRefusal(opt));
			continue;
		}
		const res = baseOption.parse(value, nenv);
		if (res.parseError) {
			errors.push(res.parseError);
		} else if (res.env) {
			nenv = { ...nenv, ...res.env };
		} else if (res.result === undefined) {
			errors.push(`option ${opt} doesn't accept ${JSON.stringify(value)}`);
		} else {
			options[opt] = res.result;
		}
	}
	options.envVariables = nenv;

	if (errors.length > 0) {
		throw new Error(errors.join("\n"));
	}

	return { options: BaseOptionsSchema.parse(options), moduleOptions };
}

/** Returns the hosts the READS_HOSTS option states, in the environment over the config's options, or none where neither states it. Throws where an entry isn't a host. */
export function statedHosts(env: TEnv, specl: TSpecl): string[] {
	const stated = env[`${BASE_PREFIX}${READS_HOSTS}`] ?? specl.options?.[READS_HOSTS];
	if (stated === undefined) return [];
	const read = hostsOrError(READS_HOSTS)(stated);
	if ("parseError" in read) throw new Error(read.parseError);
	return read.result;
}

/** The base options, each by its name in a config's options and by its name in the environment. */
export const baseOptionsByName = (): Record<string, TBaseOption> =>
	Object.fromEntries(
		Object.entries(declaredBaseOptions).flatMap(([name, option]) => [
			[name, option],
			[`${BASE_PREFIX}${name}`, option],
		]),
	);

/** Returns the environment names of the base options that declare `inherited`, which a process passes to each child it starts. */
export const inheritedBaseOptionNames = (): string[] =>
	Object.entries(declaredBaseOptions).flatMap(([name, { inherited }]) => (inherited === true ? [`${BASE_PREFIX}${name}`] : []));
