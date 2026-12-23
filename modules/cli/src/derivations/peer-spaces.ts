/**
 * What a supervisor derives for a peer space: the directory it runs in under `SPACES_DIR`, the config it writes there, which extends the
 * template's and states the space's owners, origins, port and quorum, the option that states the quorum among the template's steppers'
 * options, and whether a serving space is idle at a time.
 */
import path from "node:path";
import type { TSpecl } from "@haibun/core/lib/actuality.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { REMEDY, type TRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { INSTANCE_ORIGINS_ENV, INSTANCE_PORT_ENV } from "../domains/run.js";
import { OWNER_KEYS_ENV, QUORUM_ISSUE, QUORUM_OPTION, SPACE_FIELD, statedQuorumOf, type TPeerSpace, type TPeerSpaceRequest } from "../domains/peer-space.js";

/** A refusal of a space, with the field to correct and the reason a reader reads. */
export type TSpaceRefusal = { refused: TRefusalCause; remedy: TRemedy; reason: string };

/** The message for a space name that resolves to a directory outside `spacesDir`. */
export const spaceNameOutsideRefusal = (name: string, spacesDir: string): string => `the name of the space ${JSON.stringify(name)} leads to a directory outside ${spacesDir}`;

/** Returns the directory of the space `name` under `spacesDir`. Throws where it isn't a directory of `spacesDir` itself, which a name
 *  `SPACE_NAME` admits never is. */
export function spaceDirectory(spacesDir: string, name: string): string {
	const dir = path.resolve(spacesDir, name);
	if (path.dirname(dir) !== path.resolve(spacesDir) || path.basename(dir) !== name) throw new Error(spaceNameOutsideRefusal(name, spacesDir));
	return dir;
}

/** Returns the option among `declaring`, the environment names of the template's steppers' `QUORUM` options, that states the space's
 *  quorum, or undefined where none declares it and the quorum is 1, which a template without a quorum holds, since a requester's own
 *  grant settles. Refuses a quorum above 1 that no stepper declares, and a template whose steppers declare it twice.
 *  X-DECISION: a quorum of 1 is written as no option where no template stepper declares QUORUM; a quorum above 1 is refused there. */
export function quorumOptionOf(declaring: readonly string[], quorum: number): { option: string | undefined } | TSpaceRefusal {
	const [option, ...others] = declaring;
	if (others.length > 0)
		return {
			refused: { cause: REFUSAL_CAUSE.invalid, field: SPACE_FIELD.template, issue: QUORUM_ISSUE.declaredTwice },
			remedy: { do: REMEDY.edit, field: SPACE_FIELD.template },
			reason: `more than one of the template's steppers declares a quorum option: ${declaring.join(" and ")}. Choose a template whose steppers declare ${QUORUM_OPTION} once.`,
		};
	if (option === undefined && quorum > 1)
		return {
			refused: { cause: REFUSAL_CAUSE.invalid, field: SPACE_FIELD.quorum, issue: QUORUM_ISSUE.undeclared },
			remedy: { do: REMEDY.edit, field: SPACE_FIELD.template },
			reason: `the space's quorum is ${quorum}, but none of the template's steppers declares ${QUORUM_OPTION}, so its instance would accept a single grant. Choose a template whose steppers declare it, or set the quorum to 1.`,
		};
	return { option };
}

/** Returns the config of `space` in `dir`: it extends the template's config `template`, by its path from `dir`, and states the space's
 *  owners and origins in its environment, which its features and its web server read, and its port and, through `quorumOption`, its
 *  quorum as module options.
 *  X-DECISION: the template states its store paths, such as its graph's PERSIST and its key directory, relative to the directory its
 *  instance starts in, which is the space's directory, so the config names no store option. */
export function spaceConfigOf(space: TPeerSpaceRequest, dir: string, template: string, quorumOption: string | undefined): TSpecl {
	return {
		description: `The space ${space.name}. Its supervisor provisioned it from ${template}, and starts and stops it in this directory.`,
		extends: path.relative(dir, template),
		steppers: [],
		env: { [OWNER_KEYS_ENV]: space.ownerKeys.join(","), [INSTANCE_ORIGINS_ENV]: space.origins.join(",") },
		moduleOptions: { [INSTANCE_PORT_ENV]: String(space.port), ...(quorumOption === undefined ? {} : { [quorumOption]: JSON.stringify(statedQuorumOf(space)) }) },
	};
}

/** What a supervisor reads of a serving space to determine whether it is idle: when its web server last served a request from outside, as
 *  its handshake stated it, how many requests it is serving now, and when it began serving, in ms. */
export type TServingSpace = Pick<TPeerSpace, "lastRequestAt"> & { servingSince: number; requestsInFlight: number };

/** Returns whether a serving space is idle at `now`: the later of its last request from outside and its last start is at least
 *  `idleSeconds` before `now`, so a space started again isn't idle by a request its earlier instance served, and a space the server is
 *  serving a request for isn't idle at all, however long that request has run. */
export const isIdle = ({ lastRequestAt, servingSince, requestsInFlight }: TServingSpace, now: number, idleSeconds: number): boolean =>
	requestsInFlight === 0 && now - Math.max(servingSince, lastRequestAt === undefined ? servingSince : Date.parse(lastRequestAt)) >= idleSeconds * 1000;
