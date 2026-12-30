import { MEDIA_TYPE } from "./media-types.js";
import { constructorName } from "./constructor-name.js";
import * as z from "zod";
import { fromJsonText } from "./json-text.js";
import { itemAt } from "./item-at.js";
import type { TSpecl } from "../actuality/domains/actuality.js";
import type { TWorld, TRuntime, TModuleOptions, TProtoOptions } from "../actuality/domains/world.js";
import { TActionResult, OK, TDebugSignal, BASE_PREFIX, MODULE_OPTION_PREFIX, OPERATOR_HOSTS, VERDICT, type THypermediaProducts, type TVerdict } from "./protocol.js";
import { IHasOptions, AStepper, CStepper, StepperKinds, TFeatureStep, baseReadOf, type TStepperOptions } from "../steps/domains/stepper.js";
import { TArtifactEvent, type TContractRefusal, type TJsonArtifact, type TStatedRefusal } from "./protocol.js";
import type { TRemedy } from "../transport/domains/rpc-wire.js";

/** Returns `s` where it fits in `max` characters. Otherwise returns its first `max - 1` characters and an ellipsis.
 *  Callers truncate with this function so each truncation has the same form. */
export function ellipsize(s: string, max: number): string {
	return s.length > max ? `${s.slice(0, max - 1)}\u2026` : s;
}

/** Whether a read is a refusal, which states why the read was refused. */
export const isRefusal = <T>(read: T | { refused: string }): read is { refused: string } => typeof read === "object" && read !== null && "refused" in read;

/** Returns the term of the value at `key` in the step's stepValuesMap. Returns undefined where stepValuesMap doesn't contain `key`. */
export function getStepTerm(featureStep: TFeatureStep, key: string): string | undefined {
	return featureStep.action.stepValuesMap?.[key]?.term;
}

export const basesFrom = (s: string | undefined): string[] => (s === undefined ? [] : s.split(",").map((b) => b.trim()));

/** The result of a step that didn't do or didn't find what it states: unknown, which isn't false in the open world, so its negation isn't proved. */
export function actionNotOK(
	errorMessage: string,
	w?: { products?: THypermediaProducts; artifact?: TArtifactEvent; controlSignal?: TDebugSignal; remedy?: TRemedy; contract?: TContractRefusal; stated?: TStatedRefusal },
): TActionResult {
	const remedy = w?.remedy;
	const contract = w?.contract;
	const stated = w?.stated;
	// The parameter is typed string. A caller can pass a caught Error through a cast or an `any` value.
	// This converts an Error to its message and converts any other non-string with String().
	// TActionResult declares errorMessage as a string, so each reader of a step's result reads a string.
	const raw = errorMessage as unknown;
	const message = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : String(raw);
	return {
		ok: false,
		errorMessage: message,
		artifact: w?.artifact,
		controlSignal: w?.controlSignal,
		...(remedy === undefined ? {} : { remedy }),
		...(contract === undefined ? {} : { contract }),
		...(stated === undefined ? {} : { stated }),
		...(w?.products === undefined ? {} : { products: w.products }),
	};
}

/** A refusal a step throws for a party outside the instance: its HTTP status and its own words, which the step's failed result
 *  carries as `stated`, so a route returns them without reading the message. */
export class StatedRefusalError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
	}
}
/** The result of a check that ran and found that its statement is false, which its negation holds over. A read, a check or a step over a statement
 *  returns it, with what it found as its products. */
export const actionRefuted = (errorMessage: string, carries?: Parameters<typeof actionNotOK>[1]): TActionResult => ({
	...actionNotOK(errorMessage, carries),
	verdict: VERDICT.refuted,
});
/** The result of a check that ended with `verdict`: what it found as its products, whatever the verdict, and why where its statement isn't proved. */
export const actionJudged = (verdict: TVerdict, why: string, products?: THypermediaProducts): TActionResult =>
	verdict === VERDICT.proved ? { ok: true, products } : { ...actionNotOK(why, { products }), verdict };
/** The result of a read whose service outside the actuality doesn't respond, such as an endpoint, a mail server or a container engine:
 *  unknown, since a service that doesn't respond doesn't refute a statement, and untested, so a feature that stops on it is untested
 *  rather than failed. */
export const actionUnresponsive = (errorMessage: string): TActionResult => ({ ...actionNotOK(errorMessage), untested: true });

export function actionOK(w?: { artifact?: TArtifactEvent; controlSignal?: TDebugSignal }): TActionResult {
	return { ...OK, artifact: w?.artifact, controlSignal: w?.controlSignal };
}

export function actionOKWithProducts(products: Record<string, unknown>, w?: { artifact?: TArtifactEvent; controlSignal?: TDebugSignal }): TActionResult {
	return { ok: true, products, artifact: w?.artifact, controlSignal: w?.controlSignal };
}

let artifactCounter = 0;
export function jsonArtifact(json: Record<string, unknown>): TJsonArtifact {
	return { kind: "artifact", artifactType: "json", id: `json-${++artifactCounter}`, timestamp: Date.now(), source: "haibun", level: "info", json, mimetype: MEDIA_TYPE.json };
}

export function createSteppers(steppers: CStepper[]): AStepper[] {
	const allSteppers: AStepper[] = [];
	for (const S of steppers) {
		try {
			const stepper = new S();
			allSteppers.push(stepper);
		} catch (e) {
			console.error(`create ${S.name} failed`, e, S);
			throw e;
		}
	}
	return allSteppers;
}

export function getDefaultOptions(): TSpecl {
	return { steppers: ["variables-stepper"] };
}

export function getActionable(value: string) {
	return value.replace(/;;.*/, "").trim();
}

/** An error that states what a command, a config or a feature got wrong, so a report states its message without the stack of where it
 *  was read. */
export class Refused extends Error {}

/** Returns the parts of a thrown value's text: each issue of a ZodError with its path, or the message of an Error, its code where set and
 *  each part of its cause that its message doesn't state, or the string of another value. */
function detailParts(err: unknown): string[] {
	if (err instanceof z.ZodError) return [err.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ")];
	if (!(err instanceof Error)) return [String(err)];
	const { code } = err as NodeJS.ErrnoException;
	const causes = err.cause ? detailParts(err.cause) : [];
	return [err.message, ...(code ? [`code=${code}`] : []), ...causes.flatMap((part, at) => (err.message.includes(part) ? [] : [at === 0 ? `cause: ${part}` : part]))];
}

/** Returns the text of a thrown value, with its code and its cause chain. */
export const errorDetail = (err: unknown): string => detailParts(err).join("; ");

/** Refuses a module option whose value doesn't parse, and warns of one whose prefix doesn't name a loaded stepper, apart from an option
 *  in `inherited`, which a supervisor's environment passed to this process for steppers of its own. A refusal names the option alone,
 *  since the values of the others can hold keys. */
export function verifyExtraOptions(moduleOptions: TModuleOptions, csteppers: CStepper[], inherited: readonly string[]) {
	for (const [option, value] of Object.entries(moduleOptions)) {
		const parsed = getStepperOptionValue(option, value, csteppers);
		if (parsed === undefined) {
			if (!inherited.includes(option)) console.warn(`ignoring option ${option}: its prefix doesn't name a loaded stepper. Load that stepper or remove the option.`);
		} else if (parsed.parseError) {
			throw Error(`the value of option ${option} doesn't parse: ${parsed.parseError}. Correct the value.`);
		}
	}
}

export async function setStepperWorldsAndDomains(steppers: AStepper[], world: TWorld) {
	for (const stepper of steppers) {
		try {
			await stepper.setWorld(world, steppers);
		} catch (e) {
			world.eventLogger.error(`setStepperWorldsAndDomains for ${constructorName(stepper)} failed: ${errorDetail(e)}`);
			throw e;
		}
	}
}

export function getPre(stepper: AStepper) {
	return `${MODULE_OPTION_PREFIX}${constructorName(stepper).toUpperCase()}_`;
}

/**
 * Parses `value` with the option parser of the first stepper in `csteppers` whose option prefix starts `key`.
 * Returns undefined where `key` doesn't start with the option prefix of any stepper in `csteppers`. Throws where that stepper doesn't declare the option.
 */
export function getStepperOptionValue(key: string, value: string, csteppers: CStepper[]) {
	for (const cstepper of csteppers) {
		const pre = getPre(cstepper.prototype);
		const name = key.replace(pre, "");
		const ao = new cstepper() as IHasOptions;

		if (key.startsWith(pre)) {
			if (!ao.options) {
				throw Error(`${cstepper.name} doesn't declare options. Remove the options that start with its prefix.`);
			}

			if (ao.options[name]) {
				return ao.options[name].parse(value);
			} else {
				throw Error(`${cstepper.name} doesn't declare the option ${name}. Correct the option name or remove the option.`);
			}
		}
	}
}

/** Throws where a required option of `steppers` has no value: it isn't set, and its base option states none for it. */
export function verifyRequiredOptions(steppers: CStepper[], options: TProtoOptions) {
	const requiredMissing = steppers.flatMap((Stepper) => {
		const stepper = new Stepper();
		const declared = (stepper as IHasOptions).options ?? {};
		return Object.entries(declared).flatMap(([name, { required }]) => (required === true && !optionValue(stepper, name, options) ? [getStepperOptionName(stepper, name)] : []));
	});
	if (requiredMissing.length) {
		throw Error(`the required options ${requiredMissing.join(", ")} aren't set. Set each one in the config or as an environment variable.`);
	}
}

export function getStepperOptionName(stepper: AStepper | CStepper, name: string) {
	if ((stepper as CStepper).prototype) {
		return getPre((stepper as CStepper).prototype) + name;
	}
	return getPre(stepper as AStepper) + name;
}

/** The options `steppers` declare, each by its name in the environment. */
export const optionsByName = (steppers: readonly AStepper[]): TStepperOptions =>
	Object.fromEntries(
		steppers.flatMap((stepper) => {
			const { options } = stepper as IHasOptions;
			return options === undefined ? [] : Object.entries(options).map(([name, option]) => [getStepperOptionName(stepper, name), option]);
		}),
	);

/**
 * Returns the environment names of the given steppers' options that declare `inherited`. A process that starts another passes only
 * these of its options to the child. An option declares `inherited` in its own definition, so this function reads the definitions and
 * doesn't list option names.
 */
export const inheritedOptionNames = (steppers: readonly AStepper[]): string[] =>
	Object.entries(optionsByName(steppers)).flatMap(([name, { inherited }]) => (inherited === true ? [name] : []));

/** The type of an option's value as `getStepperOption` reads it: present where the option's declaration `D` states a `default` or is
 *  required, else possibly absent. */
export type TOptionRead<D> = D extends { default: string } | { required: true } ? string : string | undefined;

/** The value a deployment states for a stepper's option: the value set for it, else the value its base option states for it, else undefined. */
function statedValue(stepper: AStepper, name: string, { options, moduleOptions }: TProtoOptions): string | undefined {
	const set: string | undefined = moduleOptions[getStepperOptionName(stepper, name)];
	if (set !== undefined) return set;
	const declared = (stepper as IHasOptions).options?.[name];
	return declared === undefined ? undefined : baseReadOf(declared)?.read(options);
}

/** The value a deployment states for a stepper's option, else the `default` its declaration states, else undefined. */
function optionValue(stepper: AStepper, name: string, world: TProtoOptions): string | undefined {
	const stated = statedValue(stepper, name, world);
	return stated === undefined ? (stepper as IHasOptions).options?.[name]?.default : stated;
}

/** The hosts a deployment states that its operator runs: those of its OPERATOR_HOSTS, and the host of each service whose address an option of `steppers` is set to (`runs`).
 *  A default isn't a statement, so an option that isn't set states none. */
// X-DECISION: an operator who sets the address of a service has stated that the deployment calls it and sends it what its work reads, so the address isn't repeated in OPERATOR_HOSTS
// (operator, 2026-12-30). The set option states the host at the address's own port, and no other port of that host.
export const operatorHosts = (steppers: readonly AStepper[], world: TProtoOptions): string[] => [
	...(world.options[OPERATOR_HOSTS] ?? []),
	...steppers.flatMap((stepper) =>
		Object.entries((stepper as IHasOptions).options ?? {}).flatMap(([name, { runs }]) => {
			const stated = runs === undefined ? undefined : statedValue(stepper, name, world);
			return runs === undefined || stated === undefined ? [] : runs(stated);
		}),
	),
];

/** The one read of a stepper's option: the value set for the option `name` of `stepper`, else the value its base option states for it, else the `default` the option declares. `world`
 *  is the world, or its base options and module options. The type states the value as present where the option declares a `default` or is required, so a caller doesn't state a fallback
 *  of its own. The options are inferred from the stepper's `options`, which keeps them as declared where the stepper is `this`. */
export function getStepperOption<O extends TStepperOptions, N extends keyof O & string>(stepper: AStepper & { options: O }, name: N, world: TProtoOptions): TOptionRead<O[N]> {
	return optionValue(stepper, name, world) as TOptionRead<O[N]>;
}

/** Returns the loaded stepper that the option `name` of `stepper` names, as `getStepperOption` reads it. Throws where the option has no value or names a stepper that isn't loaded. */
export function findStepperFromOption<Type>(steppers: AStepper[], stepper: AStepper, world: TProtoOptions, name: string): Type {
	const val = optionValue(stepper, name, world);
	if (!val) throw Error(stepperOptionNotFoundError(stepper, name, world.moduleOptions));
	return findStepper(steppers, val);
}

export function stepperOptionNotFoundError(stepper: AStepper, name: string, moduleOptions: TModuleOptions): string {
	return `option ${getStepperOptionName(stepper, name)} isn't set in the ${constructorName(stepper)} options ${JSON.stringify(Object.keys(moduleOptions).filter((k) => k.startsWith(getPre(stepper))))}`;
}

/** The refusal of a stepper lookup that the option `optionName` doesn't state, where the loaded steppers include no stepper of `kind`. */
export const kindNotLoadedRefusal = (optionName: string, kind: string): string =>
	`${optionName} isn't set, and the loaded steppers don't include one of kind ${kind}. Set the option or load one.`;

/** The refusal of a stepper lookup whose options aren't set, where the loaded steppers include several steppers of `kind`. */
export const multipleKindRefusal = (kind: string, stepperNames: string[], optionName: string): string =>
	`Multiple steppers of kind ${kind} found: ${stepperNames.join(", ")}. Please specify which one to use via ${optionName}`;

/** The base option that names the stepper of `kind`, where every stepper reads one statement of it: a run's storage. */
const kindBaseOption = (kind: string): typeof StepperKinds.STORAGE | undefined => (kind === StepperKinds.STORAGE ? StepperKinds.STORAGE : undefined);

/** The name of the option that states the stepper of `kind` for `stepper`, which a refusal names: the base option of that kind, else the stepper's own option. */
export const kindOptionName = (stepper: AStepper, kind: string): string => {
	const base = kindBaseOption(kind);
	return base === undefined ? getStepperOptionName(stepper, kind) : `${BASE_PREFIX}${base}`;
};

/**
 * Returns the stepper of `kind` that `stepper` uses: the one its own option `kind` names where it declares one, else the one the base option of that kind names, else the one loaded
 * stepper of that kind. Throws where none is named and the loaded steppers include several steppers of that kind or don't include one, and where a named stepper isn't loaded.
 */
export function findStepperFromOptionOrKind<Type>(steppers: AStepper[], stepper: AStepper, world: TProtoOptions, kind: string): Type {
	const base = kindBaseOption(kind);
	const val = optionValue(stepper, kind, world) ?? (base === undefined ? undefined : world.options[base]);
	if (val) return findStepper(steppers, val);
	const namedBy = kindOptionName(stepper, kind);
	const matchingSteppers = steppers.filter((s) => s.kind === kind);
	if (matchingSteppers.length === 0) throw Error(kindNotLoadedRefusal(namedBy, kind));
	if (matchingSteppers.length > 1)
		throw Error(
			multipleKindRefusal(
				kind,
				matchingSteppers.map((s) => constructorName(s)),
				namedBy,
			),
		);
	return matchingSteppers[0] as Type;
}

export function findStepper<Type>(steppers: AStepper[], name: string): Type {
	const stepper = steppers.find((s) => constructorName(s) === name) as Type | undefined;
	if (!stepper) {
		throw Error(
			`stepper ${name} isn't loaded. Load it or name one of the loaded steppers ${JSON.stringify(
				steppers.map((s) => constructorName(s)),
				null,
				2,
			)}.`,
		);
	}
	return stepper;
}

export function getFromRuntime<Type>(runtime: TRuntime, name: string): Type {
	return runtime[name] as Type;
}

export const shortenURI = (uri: string) => {
	const shortURI = uri.startsWith("https://") ? uri.replace("https://", "") : uri;
	return shortURI.length < 32 ? shortURI : shortURI.substring(0, 26) + "..." + shortURI.substring(uri.length - 6);
};

export function slugify(s: string) {
	return s
		.replace(/[^a-zA-Z0-9]/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "");
}

export const intOrError = (val: string) => {
	if (val.match(/[^\d+]/)) {
		return { parseError: `${val} is not an integer` };
	}
	return { result: parseInt(val, 10) };
};

/** Parses `val` as an integer of at least `least`. */
export const intAtLeastOrError = (val: string, least: number) => {
	const parsed = intOrError(val);
	return parsed.result !== undefined && parsed.result < least ? { parseError: `${val} is less than ${least}` } : parsed;
};
export const boolOrError = (val: string) => {
	if (val !== "false" && val !== "true") {
		return { parseError: `${val} is not true or false` };
	}
	return { result: val === "true" };
};

export const stringOrError = (val: string) => ({ result: val });

/** A command a process runs without a shell: its executable and its arguments, each passed as it is. */
export type TCommand = { executable: string; args: readonly string[] };

/** Parses an option that names a command, a JSON array of its executable and its arguments, such as `["/app/capture-start.sh"]`. */
export const commandOrError = (val: string): { result: TCommand } | { parseError: string } => {
	const parsed = fromJsonText(z.array(z.string().min(1)).min(1)).safeParse(val);
	if (!parsed.success) return { parseError: `${JSON.stringify(val)} isn't a JSON array of a command's executable and its arguments, such as ["/app/capture-start.sh"]` };
	return { result: { executable: itemAt(parsed.data, 0), args: parsed.data.slice(1) } };
};

export const optionOrError = (val: string, options: string[]) => {
	if (!options.includes(val)) {
		return { parseError: `"${val}" is not defined or not one of ${JSON.stringify(options)} ` };
	}
	return { result: val };
};

export function asError(e: unknown): Error {
	return typeof e === "object" && e !== null && "message" in e && typeof e.message === "string" ? (e as Error) : new Error(String(e));
}

const TRUNCATE_AT = 78;
const MAX_TRUNCATE_DEPTH = 10;

/** Returns `s` where it fits in TRUNCATE_AT characters. Otherwise returns its first TRUNCATE_AT characters and `[+Nc]`. N is the number of removed characters. */
export function truncateForDisplay(s: string): string {
	if (s.length <= TRUNCATE_AT) return s;
	return `${s.slice(0, TRUNCATE_AT)}[+${s.length - TRUNCATE_AT}c]`;
}

/** Returns a copy of a value for logging. truncateForDisplay truncates each string in the copy. A value nested deeper than MAX_TRUNCATE_DEPTH becomes "[truncated at depth]". */
export function truncateForLog(obj: unknown, depth: number): unknown {
	if (depth > MAX_TRUNCATE_DEPTH) return "[truncated at depth]";
	if (typeof obj === "string") return truncateForDisplay(obj);
	if (obj === null || obj === undefined || typeof obj !== "object") return obj;
	if (Array.isArray(obj)) return obj.map((item) => truncateForLog(item, depth + 1));
	const result: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(obj)) {
		result[k] = truncateForLog(v, depth + 1);
	}
	return result;
}
