import type { z } from "zod";
import * as zr from "zod";

import { MODULE_OPTION_PREFIX } from "../../domains/protocol.js";
import { READ_HOST_ENTRY, READ_HOST_GRAMMAR } from "../../domains/read-hosts.js";

// ============================================================================
// Specl (runtime config file)
// ============================================================================

/** The statement of the name a module option must hold: the module option prefix, then the stepper and the option. */
export const MODULE_OPTION_NAME_SHAPE = `a module option is named ${MODULE_OPTION_PREFIX}{STEPPER}_{OPTION}`;

const RemoteStepperSchema = zr.object({ remote: zr.string() });
const StepperEntrySchema = zr.union([zr.string(), RemoteStepperSchema]);
export type TStepperEntry = z.infer<typeof StepperEntrySchema>;

export const SpeclSchema = zr.looseObject({
	$schema: zr.string().optional(),
	description: zr.string().optional(),
	/** The config this config extends, by its path from this config or by a package's export, such as
	 *  `@haibun/cli/config.base.json`: it adds its steppers, options, module options, parameters and `dependsOn` paths to the
	 *  base's. A stepper the base lists isn't listed again here, and a key this config states replaces the base's. */
	extends: zr.string().optional(),
	steppers: zr.array(StepperEntrySchema),
	runPolicy: zr.string().optional(),
	appParameters: zr.record(zr.string(), zr.record(zr.string(), zr.unknown())).optional(),
	/** The base options a run of this config takes, by name without the `HAIBUN_` prefix, such as `CONTINUE_AFTER_ERROR`. The
	 *  environment states an option over what the config states. */
	options: zr.record(zr.string(), zr.string()).optional(),
	/** The variables of the process environment a run sets where the environment doesn't set them: what a service reads from its
	 *  deployment's environment, which a group's features state for the service they start. */
	env: zr.record(zr.string(), zr.string()).optional(),
	/** The bases a direct run of the config runs, the first holding its features, by path from the directory of the config a run
	 *  names or by a package's export, such as `@haibun/shu/waypoints`. Without it, a direct run reads that directory alone. */
	bases: zr.array(zr.string()).min(1).optional(),
	/** The features a direct run of the config runs, by the filters a command line gives, where the command line doesn't give one.
	 *  Without it, a direct run reads each feature of its bases. */
	filter: zr.array(zr.string()).optional(),
	/** The paths, from the config's directory, that a direct run removes first: a store or a browser's profile that its features fill
	 *  and keep across their own processes, which an earlier run leaves. */
	clears: zr.array(zr.string()).optional(),
	/** The configs, by path from this config's directory, that leave what this config's features read in a directory their steppers keep
	 *  (an option declared as a `directory`), such as a browser's profile. A run of this config where that directory isn't as the last of
	 *  those configs left it runs those configs first. */
	informedBy: zr.array(zr.string()).optional(),
	/** The paths outside the config's directory that a run writes, each from the directory or by a package's export, such as another
	 *  group's files a test-runner step changes, `@haibun/e2e-tests/once`. A run under Node's permission model writes its directory, the
	 *  paths it clears and these alone (review C1). */
	writes: zr.array(zr.string()).optional(),
	/** The hosts a run reaches over the network, each an entry of the grammar Node's scoped `--allow-net` states: a name, an IPv4
	 *  address, a bracketed IPv6 address, a CIDR range or a `*.` wildcard, each with an optional port. A run under Node's permission
	 *  model holds the network alone where its config names these, its egress gate refuses every connection and lookup of a host these
	 *  don't name, and a Node that scopes no more than every host or none holds the whole network and states that widening on the
	 *  actuality's log (`@haibun/cli`'s domains/permission.ts). */
	readsHosts: zr.array(zr.string().regex(READ_HOST_ENTRY, READ_HOST_GRAMMAR)).optional(),
	/** Whether a direct run reads its repository's store of records beside actuality's own store, for the types a run's records hold
	 *  (`RECORDS_STORE_TYPES`), so its readers read every run of the repository, as a plan's page does. Without it, a run reads only what
	 *  its own features wrote, and its own records are still written to the repository's store. */
	readsRecords: zr.boolean().optional(),
	/** Whether a run reads the .env file of its starting directory, which holds the values of the external services its features
	 *  use, such as a mail server or a model. Without it, a run skips the file, so it runs the same with or without one. */
	dotenv: zr.boolean().optional(),
	/** The steppers' options a base states for every run of it, by the name the environment gives them. The environment
	 *  states an option over what the config states, so a deployment's `.env` or a caller changes it without an edit. */
	moduleOptions: zr.record(zr.string().startsWith(MODULE_OPTION_PREFIX, MODULE_OPTION_NAME_SHAPE), zr.string()).optional(),
	/** Paths, relative to this config or named by a package's export, whose content the features depend on beyond the modules
	 *  their steppers name: an application's own sources, fixtures a feature reads. A pass is recorded against their content, so
	 *  a change to any of them runs the features again and a change elsewhere does not. */
	dependsOn: zr.array(zr.string()).optional(),
});

/** The directory of a base that holds its features. */
export const FEATURES_DIR = "features";
/** The directory of a base that holds its backgrounds. */
export const BACKGROUNDS_DIR = "backgrounds";

export type TSpecl = z.infer<typeof SpeclSchema>;

/** Whether a name in a config, a base or a dependency names a package's export, such as `@haibun/shu/waypoints`, rather than a path. */
export const namesPackage = (name: string): boolean => name.startsWith("@");

// ============================================================================
// Feature content (the .feature file shape)
// ============================================================================

type TFeatureMeta = { base: string; name: string; path: string };

export type TFeature = TFeatureMeta & {
	content: string;
	/** For kireji files: maps BDD line number (1-indexed) to TypeScript step index (0-indexed) */
	kirejiLineMap?: Map<number, number>;
};

export type TFeatures = TFeature[];

/** The features and the backgrounds a set of bases holds. */
export type TFeaturesBackgrounds = { features: TFeature[]; backgrounds: TFeature[] };

export type TExpandedFeature = TFeatureMeta & { expanded: TExpandedLine[] };

export type TExpandedLine = { line: string; rawLine?: string; lineNumber?: number; feature: TFeature };

export interface TSourceLocation {
	source: {
		/** Absolute path to the source file */
		path: string;
		/** 1-indexed line number in the source file */
		lineNumber?: number;
	};
}

/** A statement with its source location */
export type TStepInput = TSourceLocation & { in: string };

// ============================================================================
// Individual query result (runtime read shape with routing metadata)
// ============================================================================

/** A projected JSON-LD individual (carries `@id`/`@type`) plus its related-edge list, as returned by getRelated. */
export type TIndividualResult = Record<string, unknown> & { _edges?: Array<{ type: string; targetId: string }> };

// ============================================================================
// Route registry (tiny cross-concern contract)
// ============================================================================

/** Minimal route registry interface, implemented by IWebServer, consumed by http-observations. */
export interface IRouteRegistry {
	readonly mounted: Record<string, Record<string, string>>;
}

/** Extract all registered route paths from a route registry. */
export function registeredPaths(registry: IRouteRegistry): Set<string> {
	return new Set(Object.values(registry.mounted).flatMap((m) => Object.keys(m)));
}

// ============================================================================
// Misc
// ============================================================================

/** An option's value as its parse returns it. */
export type TOptionValue = string | number | boolean | object;
