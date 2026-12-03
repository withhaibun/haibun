/**
 * The caveats of a ZCAP-LD capability (review C2): what a step that binds, starts a process or
 * connects out may open under a capability. A caveat only narrows: a chain without one isn't attenuated, and each caveat in a chain
 * applies. A caveat of a type outside these three, or of a kind its capability's actions can't exercise, refuses the chain.
 */
import * as z from "zod";
import { HAIBUN_NS, HAIBUN_PREFIX } from "./resource-identity.js";
import { CAVEAT_TERMS } from "./vocabularies.js";

export const CAVEAT_TYPE = { host: "HostCaveat", portRange: "PortRangeCaveat", executable: "ExecutableCaveat" } as const;
export type TCaveatType = (typeof CAVEAT_TYPE)[keyof typeof CAVEAT_TYPE];

/** The most a port is, which a port range's ends stay within. */
const MOST_PORT = 65_535;
const PortSchema = z.number().int().min(1).max(MOST_PORT);

export const HostCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.host), host: z.array(z.string().min(1)).min(1) });
export const PortRangeCaveatSchema = z
	.object({ type: z.literal(CAVEAT_TYPE.portRange), from: PortSchema, to: PortSchema })
	.refine(({ from, to }) => from <= to, { message: "a port range's from is at most its to" });
export const ExecutableCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.executable), executable: z.array(z.string().min(1)).min(1) });
export const CaveatSchema = z.discriminatedUnion("type", [HostCaveatSchema, PortRangeCaveatSchema, ExecutableCaveatSchema]);
export type TCaveat = z.infer<typeof CaveatSchema>;
/** A capability's `caveat`: one caveat or a list of them, as JSON-LD states a property's values. */
export const CaveatsSchema = z.union([CaveatSchema, z.array(CaveatSchema)]).transform((stated) => (Array.isArray(stated) ? stated : [stated]));

/** The actions that open something outside the process, which a caveat narrows: a bind, a process start and a connection out. */
export const CAVEATED_ACTION = { listen: "Listen", spawn: "Spawn", egress: "Egress" } as const;
export type TCaveatedAction = (typeof CAVEATED_ACTION)[keyof typeof CAVEATED_ACTION];

/** The kinds of caveat each action can exercise: a bind and a connection name a host and a port, and a process start an executable
 *  as well as the host and port where it serves. */
export const CAVEAT_KINDS_OF: Readonly<Record<TCaveatedAction, readonly TCaveatType[]>> = {
	[CAVEATED_ACTION.listen]: [CAVEAT_TYPE.host, CAVEAT_TYPE.portRange],
	[CAVEATED_ACTION.spawn]: [CAVEAT_TYPE.executable, CAVEAT_TYPE.host, CAVEAT_TYPE.portRange],
	[CAVEATED_ACTION.egress]: [CAVEAT_TYPE.host, CAVEAT_TYPE.portRange],
};

/** Whether a capability that allows `actions` can exercise a caveat of `type`: one of its actions is caveated by that kind. A
 *  capability that doesn't state its actions allows each. */
export const exercises = (actions: readonly string[] | undefined, type: TCaveatType): boolean =>
	actions === undefined || Object.entries(CAVEAT_KINDS_OF).some(([action, kinds]) => actions.includes(action) && kinds.includes(type));

/** The URL of the JSON-LD context that maps the caveats' types and terms, which a signed capability states beside the ZCAP-LD context.
 *  A term a context doesn't map isn't signed, so without it a caveat couldn't be checked against its signature. */
export const CAVEAT_CONTEXT_URL = `${HAIBUN_NS}caveats/v1`;

/** The context `CAVEAT_CONTEXT_URL` names. */
export const CAVEAT_CONTEXT = {
	"@context": {
		"@version": 1.1,
		"@protected": true,
		[HAIBUN_PREFIX]: HAIBUN_NS,
		[CAVEAT_TYPE.host]: { "@id": CAVEAT_TERMS.HostCaveat, "@context": { "@protected": true, host: { "@id": CAVEAT_TERMS.host, "@container": "@set" } } },
		[CAVEAT_TYPE.portRange]: { "@id": CAVEAT_TERMS.PortRangeCaveat, "@context": { "@protected": true, from: CAVEAT_TERMS.from, to: CAVEAT_TERMS.to } },
		[CAVEAT_TYPE.executable]: { "@id": CAVEAT_TERMS.ExecutableCaveat, "@context": { "@protected": true, executable: { "@id": CAVEAT_TERMS.executable, "@container": "@set" } } },
	},
};
