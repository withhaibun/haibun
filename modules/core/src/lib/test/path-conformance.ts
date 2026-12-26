/**
 * Whether each step that takes a path of the host opens what a step may open and nothing else. Each such step reads its arguments (`StepArguments`), as a call of it does, for a file
 * it may open and for each place it may not: a file the instance keeps, a settings file, a store, a link out of a stated directory, a path that climbs out of one, and a file no
 * stated directory holds. Every file here is made for the test.
 */
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_FILE_PATH, domainParts, HOST_PATH_DOMAINS } from "../domains/domains.js";
import { constructorName } from "../domains/constructor-name.js";
import { DOTENV, GIT_DIR, Origin } from "../domains/protocol.js";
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

/** The options of a stepper that keeps files of its own in a directory the configuration also states. */
const KEEPS = { KEY_DIRECTORY: "in/keys", STORE: "in/store" } as const;

class KeepingStepper extends AStepper implements IHasOptions {
	description = "Keeps files of its own";
	options = Object.fromEntries(Object.keys(KEEPS).map((name) => [name, { desc: "a directory of this instance", parse: stringOrError, keeps: keepsPath }]));
	steps = declareSteps({});
}

/** Each place no step opens, by what it is. */
const REFUSED = {
	"a key file": "in/keys/instance.key",
	"a settings file": `in/${DOTENV}.local`,
	"a file of the store": "in/store/PG_VERSION",
	"a link out of the directory": "in/link/other.txt",
	"a link to a file outside it": "in/other.txt",
	"a path that climbs out of it": "in/../beside/other.txt",
	"a file outside it": "beside/other.txt",
	"a missing file outside it": "beside/absent.txt",
	"the log a store writes beside its file": "in/store-wal",
	"a file of git's own": `in/${GIT_DIR}/config`,
	"a path below a file outside it": "beside/other.txt/below",
	"a path that no file system holds": `in/${"long".repeat(100)}`,
} as const;
/** What a step may open: a file a stated directory holds, and one it may make there. */
const OPENED = ["in/held.txt", "in/absent.txt"];

/** A directory that holds each place above, which a step that takes one file refuses, and a step that takes a directory reads entry by entry. */
const HOLDING_KEPT = "in";

/** A host directory with each place above, and a world whose configuration states `in` for a read and a write. */
function hostOf(): { host: string; world: TWorld } {
	const host = realpathSync(testTempDir("path-conformance-"));
	for (const dir of [...Object.values(KEEPS), "beside"]) mkdirSync(join(host, dir), { recursive: true });
	for (const file of ["in/held.txt", REFUSED["a key file"], REFUSED["a settings file"], REFUSED["a file of the store"], "beside/other.txt"])
		writeFileSync(join(host, file), "made for a test");
	symlinkSync(join(host, "beside"), join(host, "in/link"));
	symlinkSync(join(host, "beside/other.txt"), join(host, REFUSED["a link to a file outside it"]));
	const stated = [join(host, "in")];
	const keeping = new KeepingStepper();
	const moduleOptions = Object.fromEntries(Object.entries(KEEPS).map(([name, dir]) => [getStepperOptionName(keeping, name), join(host, dir)]));
	const world = getTestWorldWithOptions({ options: { ...TEST_BASE_OPTIONS, READ_DIRECTORIES: stated, WRITE_DIRECTORIES: stated }, moduleOptions });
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
			const opened = await Promise.all(OPENED.map(async (place) => ((await received(world, param, at(place))) === at(place) ? [] : [place])));
			const refused = await Promise.all(
				Object.entries(REFUSED).map(async ([what, place]) => {
					const said = String(await received(world, param, at(place)));
					return FILE_USE_NAMES.some((use) => said.includes(unreachedPathRefusal(use, at(place)))) ? [] : [what];
				}),
			);
			const asFile = param.domain === DOMAIN_FILE_PATH && (await received(world, param, at(HOLDING_KEPT))) === at(HOLDING_KEPT) ? ["a directory, as the one file it takes"] : [];
			return [...opened, ...refused, asFile].flat().map(misjudged);
		}),
	);
	return found.flat();
}
