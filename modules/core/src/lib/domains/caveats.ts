/**
 * The caveats of a ZCAP-LD capability (review C2): what a step that binds, starts a process or connects out may open under a
 * capability, the kind of agent that holds it, the actions and the steps its holder may take, and the turns or the conversation it is for. A caveat only narrows: a chain without one isn't
 * attenuated, and each caveat in a chain applies. A caveat of a type outside these, or of a kind its capability's actions can't exercise,
 * refuses the chain. Each type states its class once (`CAVEAT_CLASS_OF`), which every reader of a caveat's kind reads.
 *
 * A call is a person's own only where every delegation of its chain states that its holder is a person, with the record of the verified
 * WebAuthn assertion that proves it (`provenBy`), and each such record verifies now for the key the delegation names. Only pairing a page
 * key with a passkey states it. A delegation to software, such as a page key paired without a passkey, a turn's key, the instance's own key
 * or a forwarding signer's, states that its holder is a software agent, and nothing beneath it states a person again.
 */
import * as z from "zod";
import { ACTION_CAVEAT, ActionCaveatSchema, ZCAP_CAVEAT } from "./actions.js";
import { connectionOf } from "./egress.js";
import { namesHost } from "./read-hosts.js";
import { HAIBUN_NS, HAIBUN_PREFIX } from "./resource-identity.js";
import { CAVEAT_TERMS, NAMESPACE, PROV_PERSON, PROV_SOFTWARE_AGENT } from "./vocabularies.js";

export const CAVEAT_TYPE = {
	host: "HostCaveat",
	portRange: "PortRangeCaveat",
	executable: "ExecutableCaveat",
	holder: "HolderCaveat",
	action: ACTION_CAVEAT,
	step: "StepCaveat",
	partOf: "PartOfCaveat",
} as const;
export type TCaveatType = (typeof CAVEAT_TYPE)[keyof typeof CAVEAT_TYPE];

/** The classes of caveat: one that narrows what a step opens, which only the actions that open it exercise; one that states the kind of agent that
 *  holds a capability; one that states the actions a holder may take; and one that limits a use, to the steps it names or to what the call is part
 *  of. Each but the first bears on every action. A delegation restates from its parent those of the first class and the last. */
export const CAVEAT_CLASS = { opening: "opening", holder: "holder", action: "action", use: "use" } as const;
export type TCaveatClass = (typeof CAVEAT_CLASS)[keyof typeof CAVEAT_CLASS];

/** The class of each type of caveat. */
export const CAVEAT_CLASS_OF: Readonly<Record<TCaveatType, TCaveatClass>> = {
	[CAVEAT_TYPE.host]: CAVEAT_CLASS.opening,
	[CAVEAT_TYPE.portRange]: CAVEAT_CLASS.opening,
	[CAVEAT_TYPE.executable]: CAVEAT_CLASS.opening,
	[CAVEAT_TYPE.holder]: CAVEAT_CLASS.holder,
	[CAVEAT_TYPE.action]: CAVEAT_CLASS.action,
	[CAVEAT_TYPE.step]: CAVEAT_CLASS.use,
	[CAVEAT_TYPE.partOf]: CAVEAT_CLASS.use,
};

/** The most a port is, which a port range's ends stay within. */
const MOST_PORT = 65_535;
const PortSchema = z.number().int().min(1).max(MOST_PORT);

export const HostCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.host), host: z.array(z.string().min(1)).min(1) });
export const PortRangeCaveatSchema = z
	.object({ type: z.literal(CAVEAT_TYPE.portRange), from: PortSchema, to: PortSchema })
	.refine(({ from, to }) => from <= to, { message: "a port range's from must not be greater than its to" });
export const ExecutableCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.executable), executable: z.array(z.string().min(1)).min(1) });

/** The steps a use of the capability calls, each by its method: no other step of the same actions. */
export const StepCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.step), step: z.array(z.string().min(1)).min(1) });
/** What a use of the capability is part of (schema:isPartOf): the address of a turn or of a conversation. */
export const PartOfCaveatSchema = z.object({ type: z.literal(CAVEAT_TYPE.partOf), partOf: z.string().min(1) });

/** The kinds of agent a delegation states holds it, as PROV names them: a person, or software. */
export const HOLDER_KIND = { person: PROV_PERSON, agent: PROV_SOFTWARE_AGENT } as const;
export type THolderKind = (typeof HOLDER_KIND)[keyof typeof HOLDER_KIND];
export const HolderKindSchema = z.enum(HOLDER_KIND);
/** A holder that is a person states the record of the verified WebAuthn assertion that proves it, and a software agent's states no proof. */
export const HolderCaveatSchema = z.discriminatedUnion("holder", [
	z.object({ type: z.literal(CAVEAT_TYPE.holder), holder: z.literal(HOLDER_KIND.agent) }),
	z.object({ type: z.literal(CAVEAT_TYPE.holder), holder: z.literal(HOLDER_KIND.person), provenBy: z.string().min(1) }),
]);
export type THolderCaveat = z.infer<typeof HolderCaveatSchema>;

declare const VERIFIED_USER_PRESENCE: unique symbol;
/** A WebAuthn assertion verified with user verification (WebAuthn Level 3, sections 7.2 and 6.1): the person, as the did:key of the
 *  passkey's public key, the record of the assertion, and the key its challenge bound. One verifier constructs it, so a person holder is
 *  stated only from a verified assertion. */
export type TVerifiedUserPresence = { readonly person: string; readonly provenBy: string; readonly controller: string; readonly [VERIFIED_USER_PRESENCE]: true };

/** What an issuer states of a delegation's holder: a software agent, or the person a verified assertion proves. */
export type THolderStatement = typeof HOLDER_KIND.agent | TVerifiedUserPresence;

/** The caveat by which a delegation states the kind of agent that holds it: a software agent, or the person a verified assertion proves. */
export const holderCaveat = (holder: THolderStatement): THolderCaveat =>
	holder === HOLDER_KIND.agent ? { type: CAVEAT_TYPE.holder, holder } : { type: CAVEAT_TYPE.holder, holder: HOLDER_KIND.person, provenBy: holder.provenBy };

/** A caveat that narrows what a step opens, which a call states as its caveats. */
export const OpeningCaveatSchema = z.discriminatedUnion("type", [HostCaveatSchema, PortRangeCaveatSchema, ExecutableCaveatSchema]);
export type TOpeningCaveat = z.infer<typeof OpeningCaveatSchema>;
/** A caveat that limits a use of its capability, which the gate reads for each step. */
export const UseCaveatSchema = z.discriminatedUnion("type", [StepCaveatSchema, PartOfCaveatSchema]);
export type TUseCaveat = z.infer<typeof UseCaveatSchema>;
/** A caveat that a delegation restates from its parent, kept or narrowed. */
export type TRestatedCaveat = TOpeningCaveat | TUseCaveat;
export const CaveatSchema = z.discriminatedUnion("type", [
	HostCaveatSchema,
	PortRangeCaveatSchema,
	ExecutableCaveatSchema,
	HolderCaveatSchema,
	ActionCaveatSchema,
	StepCaveatSchema,
	PartOfCaveatSchema,
]);
export type TCaveat = z.infer<typeof CaveatSchema>;
/** Whether `caveat` narrows what a step opens, as its type's class states. */
export const isOpeningCaveat = (caveat: TCaveat): caveat is TOpeningCaveat => CAVEAT_CLASS_OF[caveat.type] === CAVEAT_CLASS.opening;
/** Whether `caveat` limits a use, as its type's class states. */
export const isUseCaveat = (caveat: TCaveat): caveat is TUseCaveat => CAVEAT_CLASS_OF[caveat.type] === CAVEAT_CLASS.use;
/** Whether a delegation restates `caveat` from its parent. */
export const isRestatedCaveat = (caveat: TCaveat): caveat is TRestatedCaveat => isOpeningCaveat(caveat) || isUseCaveat(caveat);
/** A capability's `caveat`: one caveat or a list of them, as JSON-LD states a property's values. */
export const CaveatsSchema = z.union([CaveatSchema, z.array(CaveatSchema)]).transform((stated) => (Array.isArray(stated) ? stated : [stated]));

/** The caveats of `capability` that narrow what a step opens and those that limit a use, which a delegation from it restates, kept or narrowed: a child that leaves one
 *  out or widens it is refused when it is recorded. A capability that states no caveat restates none, and one with a caveat this module doesn't read is
 *  refused. */
export function restatedCaveatsOf(capability: Record<string, unknown>): TRestatedCaveat[] {
	return CaveatsSchema.parse(ZCAP_CAVEAT in capability ? capability[ZCAP_CAVEAT] : []).filter(isRestatedCaveat);
}

/** What the caveats of a verified chain limit its use to: `steps`, those that each `StepCaveat` of the chain names, where it states one, and `partOf`, each address that a use is part of. */
export type TUseLimits = { readonly steps?: readonly string[]; readonly partOf?: readonly string[] };
/** Returns the limits that `caveats`, those of a chain, state together, or undefined where they state none. Each caveat applies, so the steps are those that every one of them names. */
export function useLimitsOf(caveats: readonly TUseCaveat[]): TUseLimits | undefined {
	const steps = caveats.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.step ? [caveat.step] : []));
	const partOf = [...new Set(caveats.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.partOf ? [caveat.partOf] : [])))];
	if (steps.length === 0 && partOf.length === 0) return undefined;
	const [first, ...others] = steps;
	return { ...(first === undefined ? {} : { steps: first.filter((step) => others.every((named) => named.includes(step))) }), ...(partOf.length === 0 ? {} : { partOf }) };
}

/** The kind of agent a capability document states holds it: a person where each holder its caveats state is a person, and a software
 *  agent where one isn't or where it doesn't state a holder. */
export function statedHolder(capability: Record<string, unknown>): THolderKind {
	const read = CaveatsSchema.safeParse(capability[ZCAP_CAVEAT]);
	const stated = read.success ? read.data.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.holder ? [caveat.holder] : [])) : [];
	return stated.length > 0 && stated.every((holder) => holder === HOLDER_KIND.person) ? HOLDER_KIND.person : HOLDER_KIND.agent;
}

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
 *  capability that doesn't state its actions allows each, and a caveat of a class other than an opening's bears on every action. */
export const exercises = (actions: readonly string[] | undefined, type: TCaveatType): boolean =>
	actions === undefined ||
	CAVEAT_CLASS_OF[type] !== CAVEAT_CLASS.opening ||
	Object.entries(CAVEAT_KINDS_OF).some(([action, kinds]) => actions.includes(action) && kinds.includes(type));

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
		[CAVEAT_TYPE.holder]: {
			"@id": CAVEAT_TERMS.HolderCaveat,
			"@context": { "@protected": true, holder: { "@id": CAVEAT_TERMS.holder, "@type": "@id" }, provenBy: { "@id": CAVEAT_TERMS.provenBy, "@type": "@id" } },
		},
		[CAVEAT_TYPE.action]: { "@id": CAVEAT_TERMS.ActionCaveat, "@context": { "@protected": true, action: { "@id": CAVEAT_TERMS.action, "@container": "@set" } } },
		[CAVEAT_TYPE.step]: { "@id": CAVEAT_TERMS.StepCaveat, "@context": { "@protected": true, step: { "@id": CAVEAT_TERMS.step, "@container": "@set" } } },
		[CAVEAT_TYPE.partOf]: { "@id": CAVEAT_TERMS.PartOfCaveat, "@context": { "@protected": true, partOf: { "@id": CAVEAT_TERMS.partOf, "@type": "@id" } } },
	},
};

/** What a step opens under a call: the action, and the host, port and executable it names where it names each. `what` names it in a
 *  refusal. */
export type TOpening = { action: TCaveatedAction; what: string; host?: string; port?: number; executable?: string };

/** The name of an executable without its directory, as an `ExecutableCaveat` lists it. */
const executableName = (executable: string): string => executable.split(/[\\/]/).at(-1) ?? executable;

/** An IPv6 address stated without its brackets, which holds two colons or more. */
const UNBRACKETED_IPV6 = /^[^[\]/]*:[^[\]/]*:[^[\]/]*$/;
const bracketed = (host: string): string => (UNBRACKETED_IPV6.test(host) ? `[${host}]` : host);
/** Returns a `HostCaveat`'s entry as `namesHost` reads it: an origin as its host and its port, which is its scheme's default where it states none, and another entry as it is. */
function hostEntryOf(entry: string): string {
	if (!URL.parse(entry)?.host) return bracketed(entry);
	const { host, port } = connectionOf(entry);
	return `${bracketed(host)}:${port}`;
}

/** What an opening states that a caveat doesn't admit, and what the caveat holds, as the refusal's cause states them. */
export type TOutsideCaveat = { stated: string; held: string };

/** What `opening` states that `caveat` doesn't admit, or undefined where the caveat admits it. A caveat checks only what the opening names. */
function outsideCaveat(caveat: TOpeningCaveat, { host, port, executable }: TOpening): TOutsideCaveat | undefined {
	if (caveat.type === CAVEAT_TYPE.host) {
		if (host === undefined || namesHost(caveat.host.map(hostEntryOf), host, port)) return undefined;
		return { stated: port === undefined ? host : `${host}:${port}`, held: caveat.host.join(", ") };
	}
	if (caveat.type === CAVEAT_TYPE.portRange) {
		if (port === undefined || (port >= caveat.from && port <= caveat.to)) return undefined;
		return { stated: `${port}`, held: `${caveat.from} to ${caveat.to}` };
	}
	if (executable === undefined || caveat.executable.includes(executableName(executable))) return undefined;
	return { stated: executable, held: caveat.executable.join(", ") };
}

/** The first caveat of `caveats` that refuses `opening`, with what the opening states and what the caveat holds, or undefined where each admits
 *  it. A caveat of a kind the opening's action doesn't exercise doesn't bear on it. */
export function refusingCaveat(caveats: readonly TOpeningCaveat[], opening: TOpening): ({ caveat: TOpeningCaveat } & TOutsideCaveat) | undefined {
	for (const caveat of caveats) {
		const outside = CAVEAT_KINDS_OF[opening.action].includes(caveat.type) ? outsideCaveat(caveat, opening) : undefined;
		if (outside !== undefined) return { caveat, ...outside };
	}
	return undefined;
}

/** The caveats of a delegation that doesn't narrow what its holder opens beyond its actions and target. */
export const UNCAVEATED: readonly TOpeningCaveat[] = [];

/** A delegation of a verified chain, by its id, the key it names and the caveats it states. */
export type TChainDelegation = { id: string; controller: string; caveats: readonly TCaveat[] };

/** The proof a person holder names, as its verifier reads it now: the person and the key the assertion's challenge bound, or why it
 *  doesn't prove a person now, such as a revoked credential. */
export type TPresenceRead = { person: string; controller: string } | { unproven: string };

/** The refusal of a capability that states a person as its holder beneath one that states a software agent, naming that agent's capability. */
export const personBelowAgentRefusal = (id: string, agentAbove: string): string =>
	`capability ${id} gives a person as its holder, but it is delegated from ${agentAbove}, whose holder is a software agent. A delegation can only narrow its parent`;

/** The kind of agent that holds a verified chain. A person's states the person and the proof's record. A software agent's states why
 *  a person holder its chain states isn't proven now, where it states one. */
export type TChainHolder = { holder: typeof HOLDER_KIND.agent; unproven?: string } | { holder: typeof HOLDER_KIND.person; person: string; provenBy: string };

/** The records of the proofs each person holder of `delegations` names, which its verifier reads before `chainHolder`. */
export const provenByOf = (delegations: readonly TChainDelegation[]): string[] =>
	delegations.flatMap(({ caveats }) => caveats.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.holder && caveat.holder === HOLDER_KIND.person ? [caveat.provenBy] : [])));

/**
 * The kind of agent that holds a verified chain, from its delegations, root first, and `proofs`, each person holder's proof as read now.
 * A chain is a person's where each delegation states a person whose proof holds now for the key it names, and each names one person. A
 * chain without a delegation, with one that states no holder or a software agent, or with a person whose proof doesn't hold now, such
 * as one from a revoked credential, is a software agent's. A software agent's caveat attenuates the person's, so the chain is refused
 * where a delegation beneath one states a person, or where one delegation states both kinds.
 */
export function chainHolder(delegations: readonly TChainDelegation[], proofs: ReadonlyMap<string, TPresenceRead>): TChainHolder | { refused: string } {
	let agentAbove: string | undefined;
	let unproven: string | undefined;
	const proven: { person: string; provenBy: string }[] = [];
	for (const { id, controller, caveats } of delegations) {
		const stated = caveats.flatMap((caveat) => (caveat.type === CAVEAT_TYPE.holder ? [caveat] : []));
		if (new Set(stated.map(({ holder }) => holder)).size > 1)
			return { refused: `capability ${id} gives both a person and a software agent as its holder, and a delegation can have only one kind of holder` };
		const person = stated.find((caveat) => caveat.holder === HOLDER_KIND.person);
		if (person !== undefined && agentAbove !== undefined) return { refused: personBelowAgentRefusal(id, agentAbove) };
		if (stated.some(({ holder }) => holder === HOLDER_KIND.agent)) agentAbove = agentAbove ?? id;
		if (person === undefined) continue;
		const read = proofs.get(person.provenBy);
		if (read === undefined || "unproven" in read) unproven = unproven ?? `capability ${id} states a person proven by ${person.provenBy}, ${read?.unproven ?? "which wasn't read"}`;
		else if (read.controller !== controller) unproven = unproven ?? `capability ${id} names ${controller}, and the assertion ${person.provenBy} bound ${read.controller}`;
		else proven.push({ person: read.person, provenBy: person.provenBy });
	}
	const [first] = proven;
	if (first === undefined || proven.length !== delegations.length) return unproven === undefined ? { holder: HOLDER_KIND.agent } : { holder: HOLDER_KIND.agent, unproven };
	if (proven.some(({ person }) => person !== first.person)) return { holder: HOLDER_KIND.agent, unproven: `the chain's delegations state the proofs of more than one person` };
	const last = proven.at(-1) ?? first;
	return { holder: HOLDER_KIND.person, person: first.person, provenBy: last.provenBy };
}
