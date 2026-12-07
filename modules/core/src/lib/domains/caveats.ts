/**
 * The caveats of a ZCAP-LD capability (review C2): what a step that binds, starts a process or connects out may open under a
 * capability, and the kind of agent that holds it. A caveat only narrows: a chain without one isn't attenuated, and each caveat in a
 * chain applies. A caveat of a type outside these four, or of a kind its capability's actions can't exercise, refuses the chain.
 *
 * A call is a person's own only where every delegation of its chain states that its holder is a person's key: pairing a page key and
 * delegating to an owner's key state it, and a person's key passes it on to the person's other keys. A delegation to software, such as
 * a turn's key, the instance's own key or a forwarding signer's, states that its holder is a software agent, and nothing beneath it
 * states a person again. A chain that states neither is a software agent's.
 */
import * as z from "zod";
import { HAIBUN_NS, HAIBUN_PREFIX } from "./resource-identity.js";
import { CAVEAT_TERMS, NAMESPACE, PROV_PERSON, PROV_SOFTWARE_AGENT } from "./vocabularies.js";

export const CAVEAT_TYPE = { host: "HostCaveat", portRange: "PortRangeCaveat", executable: "ExecutableCaveat", holder: "HolderCaveat" } as const;
export type TCaveatType = (typeof CAVEAT_TYPE)[keyof typeof CAVEAT_TYPE];

/** The most a port is, which a port range's ends stay within. */
const MOST_PORT = 65_535;
const PortSchema = z.number().int().min(1).max(MOST_PORT);

export const HostCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.host), host: z.array(z.string().min(1)).min(1) });
export const PortRangeCaveatSchema = z
	.object({ type: z.literal(CAVEAT_TYPE.portRange), from: PortSchema, to: PortSchema })
	.refine(({ from, to }) => from <= to, { message: "a port range's from is at most its to" });
export const ExecutableCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.executable), executable: z.array(z.string().min(1)).min(1) });

/** The kinds of agent a delegation states holds it, as PROV names them: a person's key, or software's. */
export const HOLDER_KIND = { person: PROV_PERSON, agent: PROV_SOFTWARE_AGENT } as const;
export type THolderKind = (typeof HOLDER_KIND)[keyof typeof HOLDER_KIND];
export const HolderKindSchema = z.enum(HOLDER_KIND);
export const HolderCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.holder), holder: HolderKindSchema });
export type THolderCaveat = z.infer<typeof HolderCaveatSchema>;
/** The caveat by which a delegation states the kind of agent that holds it. */
export const holderCaveat = (holder: THolderKind): THolderCaveat => ({ type: CAVEAT_TYPE.holder, holder });

/** A caveat that narrows what a step opens: each but the holder's, which a call states as its caveats. */
export const OpeningCaveatSchema = z.discriminatedUnion("type", [HostCaveatSchema, PortRangeCaveatSchema, ExecutableCaveatSchema]);
export type TOpeningCaveat = z.infer<typeof OpeningCaveatSchema>;
export const CaveatSchema = z.discriminatedUnion("type", [HostCaveatSchema, PortRangeCaveatSchema, ExecutableCaveatSchema, HolderCaveatSchema]);
export type TCaveat = z.infer<typeof CaveatSchema>;
/** Whether `caveat` narrows what a step opens, rather than stating its holder. */
export const isOpeningCaveat = (caveat: TCaveat): caveat is TOpeningCaveat => caveat.type !== CAVEAT_TYPE.holder;
/** A capability's `caveat`: one caveat or a list of them, as JSON-LD states a property's values. */
export const CaveatsSchema = z.union([CaveatSchema, z.array(CaveatSchema)]).transform((stated) => (Array.isArray(stated) ? stated : [stated]));

/** The zcap property by which a capability states a caveat, a condition on its use beyond its actions, target and expiry. */
export const ZCAP_CAVEAT = "caveat";

/** What an issuer states of a delegation's holder: a kind, or `HOLDER_PASSED_ON`, the kind the delegation it delegates from states, as a
 *  person's key passes a person's on to the person's other keys. */
export const HOLDER_PASSED_ON = "passedOn" as const;
export type THolderStated = THolderKind | typeof HOLDER_PASSED_ON;

/** The kind of agent a capability document states holds it: a person's key where each holder its caveats state is a person, and a
 *  software agent's where one isn't or where it doesn't state a holder. */
export function statedHolder(capability: Record<string, unknown>): THolderKind {
	const read = CaveatsSchema.safeParse(capability[ZCAP_CAVEAT]);
	const stated = read.success ? read.data.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.holder ? [caveat.holder] : [])) : [];
	return stated.length > 0 && stated.every((holder) => holder === HOLDER_KIND.person) ? HOLDER_KIND.person : HOLDER_KIND.agent;
}

/** The kind of agent a delegation from `parent` states holds it, where its issuer states `stated`. */
export const holderUnder = (parent: Record<string, unknown>, stated: THolderStated): THolderKind => (stated === HOLDER_PASSED_ON ? statedHolder(parent) : stated);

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
 *  capability that doesn't state its actions allows each, and a holder's caveat bears on every action. */
export const exercises = (actions: readonly string[] | undefined, type: TCaveatType): boolean =>
	actions === undefined || type === CAVEAT_TYPE.holder || Object.entries(CAVEAT_KINDS_OF).some(([action, kinds]) => actions.includes(action) && kinds.includes(type));

/** The URL of the JSON-LD context that maps the caveats' types and terms, which a signed capability states beside the ZCAP-LD context.
 *  A term a context doesn't map isn't signed, so without it a caveat couldn't be checked against its signature. */
export const CAVEAT_CONTEXT_URL = `${HAIBUN_NS}caveats/v1`;

/** The context `CAVEAT_CONTEXT_URL` names. */
export const CAVEAT_CONTEXT = {
	"@context": {
		"@version": 1.1,
		"@protected": true,
		[HAIBUN_PREFIX]: HAIBUN_NS,
		prov: NAMESPACE.prov,
		[CAVEAT_TYPE.host]: { "@id": CAVEAT_TERMS.HostCaveat, "@context": { "@protected": true, host: { "@id": CAVEAT_TERMS.host, "@container": "@set" } } },
		[CAVEAT_TYPE.portRange]: { "@id": CAVEAT_TERMS.PortRangeCaveat, "@context": { "@protected": true, from: CAVEAT_TERMS.from, to: CAVEAT_TERMS.to } },
		[CAVEAT_TYPE.executable]: { "@id": CAVEAT_TERMS.ExecutableCaveat, "@context": { "@protected": true, executable: { "@id": CAVEAT_TERMS.executable, "@container": "@set" } } },
		[CAVEAT_TYPE.holder]: { "@id": CAVEAT_TERMS.HolderCaveat, "@context": { "@protected": true, holder: { "@id": CAVEAT_TERMS.holder, "@type": "@id" } } },
	},
};

/** What a step opens under a call: the action, and the host, port and executable it names where it names each. `what` names it in a
 *  refusal. */
export type TOpening = { action: TCaveatedAction; what: string; host?: string; port?: number; executable?: string };

/** The name of an executable without its directory, as an `ExecutableCaveat` lists it. */
const executableName = (executable: string): string => executable.split(/[\\/]/).at(-1) ?? executable;

/** Whether a `HostCaveat`'s entry, a host or an origin, names `host`, and the port where an origin states one. */
function namesHost(entry: string, host: string, port: number | undefined): boolean {
	if (!URL.canParse(entry)) return entry.toLowerCase() === host.toLowerCase();
	const url = new URL(entry);
	return url.hostname.toLowerCase() === host.toLowerCase() && (url.port === "" || port === undefined || Number(url.port) === port);
}

/** The caveat of `caveats` that refuses `opening`, or undefined where each admits it. A caveat of a kind the opening's action doesn't
 *  exercise doesn't bear on it, and a caveat checks only what the opening names. */
export function refusingCaveat(caveats: readonly TOpeningCaveat[], { action, host, port, executable }: TOpening): TOpeningCaveat | undefined {
	return caveats.find((caveat) => {
		if (!CAVEAT_KINDS_OF[action].includes(caveat.type)) return false;
		if (caveat.type === CAVEAT_TYPE.host) return host !== undefined && !caveat.host.some((entry) => namesHost(entry, host, port));
		if (caveat.type === CAVEAT_TYPE.portRange) return port !== undefined && (port < caveat.from || port > caveat.to);
		return executable !== undefined && !caveat.executable.includes(executableName(executable));
	});
}

/** The caveats of a delegation that doesn't narrow what its holder opens beyond its actions and target. */
export const UNCAVEATED: readonly TOpeningCaveat[] = [];

/** A delegation of a verified chain, by its id and the caveats it states. */
export type TChainDelegation = { id: string; caveats: readonly TCaveat[] };

/**
 * The kind of agent that holds a verified chain, from its delegations, root first: a person's key where each delegation states that
 * its holder is a person's, and a software agent's otherwise, so a chain without a delegation, or with one that states no holder, is a
 * software agent's. A software agent's caveat attenuates the person's, so the chain is refused where a delegation beneath one states a
 * person, or where one delegation states both kinds.
 */
export function chainHolder(delegations: readonly TChainDelegation[]): { holder: THolderKind } | { refused: string } {
	let agentAbove: string | undefined;
	let person = delegations.length > 0;
	for (const { id, caveats } of delegations) {
		const stated = new Set(caveats.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.holder ? [caveat.holder] : [])));
		if (stated.size > 1) return { refused: `capability ${id} states both a person and a software agent as its holder, and a delegation states one` };
		if (stated.has(HOLDER_KIND.person) && agentAbove !== undefined)
			return { refused: `capability ${id} states a person as its holder beneath ${agentAbove}, which states a software agent, and a delegation only narrows` };
		if (stated.has(HOLDER_KIND.agent)) agentAbove = agentAbove ?? id;
		if (!stated.has(HOLDER_KIND.person)) person = false;
	}
	return { holder: person ? HOLDER_KIND.person : HOLDER_KIND.agent };
}
