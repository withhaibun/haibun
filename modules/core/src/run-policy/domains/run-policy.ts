import * as z from "zod";
import { itemAt } from "../../lib/domains/item-at.js";

// ============================================================================
// Constants
// ============================================================================

/** CLI option name for run-policy */
export const OPTION_RUN_POLICY = "--run-policy";

/** CLI option that lists the features that a run policy and a feature filter select. The process then exits without executing them. */
export const OPTION_DRY_RUN = "--dry-run";

/** The base option that holds a run policy as "place dir:access[,dir:access]", which a config's options or HAIBUN_RUN_POLICY states. */
export const RUN_POLICY = "RUN_POLICY";

/** Run access levels name the operations a feature may perform on the place that a run targets. They form a strict hierarchy: read ⊂ act ⊂ write.
 *  They are distinct from the storage access levels (`confidential`/`unrestricted`/`disclosed`). A storage access level determines who may read a record.
 *  The name RUN_ACCESS_LEVELS differs from the storage names `AccessLevel` and `Access`, so each import names the kind of level it reads. */
export const RUN_ACCESS_LEVELS = ["r", "a", "w"] as const;

// ============================================================================
// Zod schemas: transforms parse the input strings
// ============================================================================

// Basic types
const InputAccessLevelSchema = z.string();
const RunAccessSchema = z.enum(RUN_ACCESS_LEVELS);
type TRunAccess = z.infer<typeof RunAccessSchema>;

/** A directory of features, or `*` for each a policy doesn't list, and the access a run policy allows its features. */
export const DirFilterSchema = z.object({ dir: z.string().min(1), access: InputAccessLevelSchema });
export type TDirFilter = z.infer<typeof DirFilterSchema>;

export type TRunPolicyConfig = { place: string; dirFilters: TDirFilter[]; [param: string]: unknown };

/** Parses "smoke:r" → { dir: "smoke", access: "r" } */
const DirFilterTextSchema = z
	.string()
	.transform((val, ctx) => {
		const parts = val.split(":");
		if (parts.length !== 2) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: `Dir filter "${val}" doesn't have the form "dir:access". Write a directory, a colon and an access level, such as "smoke:r".`,
			});
			return z.NEVER;
		}
		return { dir: parts[0], access: parts[1] };
	})
	.pipe(DirFilterSchema);

/** Parse dir:access[,dir:access] string */
export function parseDirFilters(input: string): TDirFilter[] {
	return input.split(",").map((s) => DirFilterTextSchema.parse(s));
}

const RunPolicyConfigSchema = z
	.object({ place: z.string().min(1), dirAccessStr: z.string() })
	.catchall(z.unknown())
	.transform((data): TRunPolicyConfig => {
		const dirFilters = parseDirFilters(data.dirAccessStr);
		const result: Record<string, unknown> = { ...data };
		delete result.dirAccessStr;
		result.dirFilters = dirFilters;
		return result as TRunPolicyConfig;
	});

// ============================================================================
// Parsing: functions that call the Zod schemas
// ============================================================================

/** The start of the refusal of run-policy arguments that don't parse, before the issue of each field they state. */
export const RUN_POLICY_PARSE_FAILED = "Run policy parsing failed";
/** The refusal of a RUN_POLICY option that doesn't state a place and dir filters separated by a space. */
export const RUN_POLICY_FORM_REFUSAL = `${RUN_POLICY} doesn't have the form "place dir:access[,dir:access]". Write the place and the dir filters with a space between them, such as "prod smoke:r".`;

/** Parse --run-policy arguments: place dir:access[,dir:access] */
export function parseRunPolicyArgs(place: string, dirAccessStr: string): TRunPolicyConfig {
	try {
		return RunPolicyConfigSchema.parse({ place, dirAccessStr });
	} catch (e) {
		if (e instanceof z.ZodError) {
			const detail = e.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
			throw new Error(`${RUN_POLICY_PARSE_FAILED}:\n${detail}\nWrite a run policy as "place dir:access[,dir:access]", such as "prod smoke:r".`);
		}
		throw e;
	}
}

/** Parses the RUN_POLICY option: "place dir:access[,dir:access]". */
export function parseRunPolicyOption(stated: string): TRunPolicyConfig {
	const parts = stated.trim().split(/\s+/);
	if (parts.length !== 2) {
		throw new Error(RUN_POLICY_FORM_REFUSAL);
	}
	return parseRunPolicyArgs(itemAt(parts, 0), itemAt(parts, 1));
}

// ============================================================================
// Run access levels: comparison and feature filename prefixes
// ============================================================================

/** Numeric rank for hierarchy comparison: r=0, a=1, w=2 */
function accessRank(level: string): number {
	return RUN_ACCESS_LEVELS.indexOf(level as TRunAccess);
}

/** Check if allowed level includes required level (w ⊃ a ⊃ r) */
export function accessLevelIncludes(allowed: string, required: string): boolean {
	return accessRank(allowed) >= accessRank(required);
}

/** Extract access prefix from feature filename, or undefined if unrecognized */
export function getFeatureAccessPrefix(filename: string): TRunAccess | undefined {
	const result = RunAccessSchema.safeParse(filename.charAt(0));
	return result.success && filename.charAt(1) === "_" ? result.data : undefined;
}

// ============================================================================
// Feature matching against dir filters
// ============================================================================

/**
 * Returns whether the dir filters select the feature file.
 * A selected filename starts with a run access prefix: `r_`, `a_` or `w_`.
 * The filter for the feature's top-level directory applies. The `*` filter applies when the dir filters don't list that directory.
 * The applied filter grants the prefix's access level or a higher one.
 */
export function featureMatchesFilter(featurePath: string, dirFilters: TDirFilter[]): boolean {
	const parts = featurePath.replace(/^\//, "").split("/");
	const filename = itemAt(parts, parts.length - 1);
	const featureDir = parts.length > 1 ? parts[0] : undefined;

	const requiredAccess = getFeatureAccessPrefix(filename);
	if (!requiredAccess) return false;

	const matchingFilter = dirFilters.find((f) => f.dir === featureDir) ?? dirFilters.find((f) => f.dir === "*");
	if (!matchingFilter) return false;

	return accessLevelIncludes(matchingFilter.access, requiredAccess);
}
