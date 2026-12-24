/**
 * Provisions a peer space from a template: it reads the template's config and loads its steppers, so a template that doesn't read or load
 * is refused before a file is written, finds the option among the steppers' that states the space's quorum, and writes the space's config
 * in its directory under `SPACES_DIR`, which extends the template's. The space's instance starts in that directory, so its writes stay
 * there under Node's permission model.
 */
import path from "node:path";
import { createSteppers, errorDetail, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import type { TSpecl } from "@haibun/core/lib/actuality.js";
import type { AStepper, IHasOptions } from "@haibun/core/lib/astepper.js";
import { PEER_SPACE_LEVEL, QUORUM_OPTION, SPACE_CONFIG, SPACE_FIELD, SPACE_STATUS, type TPeerSpace, type TPeerSpaceRequest } from "../domains/peer-space.js";
import { isIdle, quorumOptionOf, spaceConfigOf, spaceDirectory, type TServingSpace, type TSpaceRefusal } from "../derivations/peer-spaces.js";
import type { TSupervisorPorts } from "../ports.js";
import { getConfigFromBase } from "./specl.js";

/** The issue of a template whose config doesn't read or whose steppers don't load. */
export const TEMPLATE_UNREAD = "template-unread";
/** The refusal of a template that isn't there, doesn't read or doesn't load, for the reason `reason`. */
export const templateUnread = (reason: string): TSpaceRefusal => ({ ...fieldRefusal(SPACE_FIELD.template, TEMPLATE_UNREAD), reason });

/** A template a space is provisioned from: its config file, and the bases its instance runs, its directory first. */
export type TTemplate = { config: string; bases: string[] };
/** A space provisioned: its record, and the launch of its instance from its directory, with its config there and its template's bases. */
export type TProvisioned = { space: TPeerSpace; dir: string; config: string; bases: string[] };

/** Returns whether `provisioned` is a refusal. */
export const isSpaceRefusal = (provisioned: TProvisioned | TSpaceRefusal): provisioned is TSpaceRefusal => "refused" in provisioned;

/** Writes the config of the space `request` states under `spacesDir`, extending `template`'s, and returns its record as provisioned at
 *  `at`, or the refusal of a template that doesn't read or load, or whose steppers can't state the space's quorum. */
export async function provisionSpace(
	ports: Pick<TSupervisorPorts, "fs" | "steppers" | "spaces">,
	request: TPeerSpaceRequest,
	template: TTemplate,
	spacesDir: string,
	at: string,
): Promise<TProvisioned | TSpaceRefusal> {
	let declaring: string[];
	try {
		const specl: TSpecl = getConfigFromBase([template.config], ports.fs);
		const steppers = createSteppers(await ports.steppers(specl.steppers.filter((entry) => typeof entry === "string")));
		declaring = steppers
			.filter((stepper) => (stepper as AStepper & IHasOptions).options?.[QUORUM_OPTION] !== undefined)
			.map((stepper) => getStepperOptionName(stepper, QUORUM_OPTION));
	} catch (e) {
		return templateUnread(`the template ${template.config} couldn't be read, or its steppers couldn't be loaded: ${errorDetail(e)}`);
	}
	const quorum = quorumOptionOf(declaring, request.quorum);
	if ("refused" in quorum) return quorum;
	const dir = spaceDirectory(spacesDir, request.name);
	ports.spaces.write(dir, spaceConfigOf(request, dir, template.config, quorum.option));
	return {
		space: { ...request, dataDirectory: dir, status: SPACE_STATUS.provisioned, generatedAtTime: at, accessLevel: PEER_SPACE_LEVEL },
		dir,
		config: path.join(dir, SPACE_CONFIG),
		bases: template.bases,
	};
}

/** Returns the names of the serving spaces of `serving` that are idle at `now`, which the `spaces` ticker stops. */
export const idleSpaces = (serving: ReadonlyMap<string, TServingSpace>, now: number, idleSeconds: number): string[] =>
	[...serving].flatMap(([name, space]) => (isIdle(space, now, idleSeconds) ? [name] : []));
