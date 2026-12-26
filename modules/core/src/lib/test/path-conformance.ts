/**
 * Whether each step that takes a path of the host is held to the rule of what a step may open (`HostFiles`). Each such step reads its arguments (`StepArguments`), as a call of it
 * does, for a file it may open, one the instance keeps and one no stated directory holds. Every file here is made for the test.
 */
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_REPOSITORY, domainParts, HOST_PATH_DOMAINS } from "../domains/domains.js";
import { constructorName } from "../domains/constructor-name.js";
import { GIT_DIR, Origin } from "../domains/protocol.js";
import { getStepperOptionName, stringOrError } from "../domains/util.js";
import { namedInterpolation } from "../steps/derivations/named-vars.js";
import { AStepper, declareSteps, keepsPath, type IHasOptions, type TStepperStep } from "../steps/domains/stepper.js";
import { StepArguments } from "../steps/pipelines/populate-action-args.js";
import { FILE_USE_NAMES, unreachedPathRefusal } from "../steps/domains/host-files.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TFound } from "./baseline.js";
import { getTestWorldWithOptions, TEST_BASE_OPTIONS } from "./lib.js";
import { testTempDir } from "./temp-dir.js";

export const MISJUDGED_PATH = "opens another path than the stated directories allow";

/** The option of a stepper that keeps files of its own in a directory the configuration also states. */
const KEEPS = "KEY_DIRECTORY";

class KeepingStepper extends AStepper implements IHasOptions {
	description = "Keeps files of its own";
	options = { [KEEPS]: { desc: "a directory of this instance", parse: stringOrError, keeps: keepsPath } };
	steps = declareSteps({});
}

/** A place of each judgement, by what it is. The rule itself is tested for every other place (`HostFiles`). */
const [OPENED, KEPT, OUTSIDE] = ["in/held.txt", "in/keys/instance.key", "beside/other.txt"];
/** The top of the git repository that holds the first, which a step that takes a repository receives for it. */
const TOP = "in";

/** A host directory with each place above, and a world whose configuration states `in` for a read and a write. */
function hostOf(): { host: string; world: TWorld } {
	const host = realpathSync(testTempDir("path-conformance-"));
	for (const dir of ["in/keys", `in/${GIT_DIR}`, "beside"]) mkdirSync(join(host, dir), { recursive: true });
	for (const file of [OPENED, KEPT, OUTSIDE]) writeFileSync(join(host, file), "made for a test");
	const stated = [join(host, "in")];
	const keeping = new KeepingStepper();
	const world = getTestWorldWithOptions({
		options: { ...TEST_BASE_OPTIONS, READ_DIRECTORIES: stated, WRITE_DIRECTORIES: stated },
		moduleOptions: { [getStepperOptionName(keeping, KEEPS)]: join(host, "in/keys") },
	});
	world.runtime.steppers = [keeping];
	return { host, world };
}

/** A parameter of a step that takes a path of the host. */
type TPathParam = { file: string; stepperName: string; actionName: string; step: TStepperStep; name: string; domain: string };

const pathParams = ({ file, stepper }: { file: string; stepper: AStepper }): TPathParam[] =>
	Object.entries(stepper.steps).flatMap(([actionName, step]) =>
		Object.entries((step.gwta === undefined ? undefined : namedInterpolation(step.gwta).stepValuesMap) ?? {}).flatMap(([name, { domain }]) =>
			domainParts(String(domain)).some((part) => HOST_PATH_DOMAINS.includes(part))
				? [{ file, stepperName: constructorName(stepper), actionName, step, name, domain: String(domain) }]
				: [],
		),
	);

/** What the step receives for `path`, or the refusal it gives in its place. */
async function received(world: TWorld, { stepperName, actionName, step, name, domain }: TPathParam, path: string): Promise<unknown> {
	const stepValuesMap = { [name]: { term: path, domain, origin: Origin.quoted } };
	const read = await new StepArguments(world, {
		source: { path: "test" },
		in: "",
		seqPath: [0],
		action: { stepperName, actionName, step, stepValuesMap },
		statements: new Map(),
	}).read();
	return "refused" in read ? read.refused : read.args[name];
}

/** Each parameter that takes a path of the host whose step receives another path than the stated directories let it open, or refuses one in other words than each other refusal. */
export async function misjudgedPaths(steppers: readonly { file: string; stepper: AStepper }[]): Promise<TFound[]> {
	const { host, world } = hostOf();
	const found = await Promise.all(
		steppers.flatMap(pathParams).map(async (param) => {
			const misjudged = (what: string) => ({ file: param.file, finding: `${MISJUDGED_PATH}: ${param.stepperName}.${param.actionName} {${param.name}}, ${what}` });
			if (!HOST_PATH_DOMAINS.includes(param.domain)) return [misjudged("any path, since it also takes another domain")];
			const at = (place: string) => `${host}/${place}`;
			const opened = (await received(world, param, at(OPENED))) === at(param.domain === DOMAIN_REPOSITORY ? TOP : OPENED) ? [] : ["a file it may open"];
			const refused = await Promise.all(
				Object.entries({ "a file the instance keeps": KEPT, "a file outside the stated directories": OUTSIDE }).map(async ([what, place]) => {
					const said = String(await received(world, param, at(place)));
					return FILE_USE_NAMES.some((use) => said.includes(unreachedPathRefusal(use, at(place)))) ? [] : [what];
				}),
			);
			return [...opened, ...refused.flat()].map(misjudged);
		}),
	);
	return found.flat();
}
