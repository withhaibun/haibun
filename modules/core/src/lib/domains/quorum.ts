/**
 * The quorum an instance declares: the count of distinct principals that request or
 * grant a change before it runs, the kinds of attester it counts and the agents it counts, the actions that run only as the call of an invoked change request, and the steps that invoke a granted
 * change request and propose one, which a refusal names. The stepper whose store enforces the quorum declares it once as actuality starts,
 * and core's dispatch gate reads it for every call.
 */
import * as z from "zod";
import { NamedActionSchema, type TAction } from "./actions.js";
import { StepMethodSchema } from "../steps/domains/step-method.js";
import { canonicalJson } from "./content-address.js";
import { HOLDER_KIND, HolderKindSchema } from "./caveats.js";
import { fromJsonText } from "./json-text.js";
import type { TRuntime } from "../actuality/domains/world.js";

/** The least quorum whose attestations are counted: below it, one principal's grant settles a change request. */
export const COUNTED_QUORUM = 2;

/** The issue of a quorum that counts attestations and states no kind of attester it counts. */
export const ATTESTER_KINDS_UNSTATED = `a quorum of ${COUNTED_QUORUM} or more states which kinds of attester it counts: ${Object.values(HOLDER_KIND).join(", ")} or both`;
/** The issue of a quorum that names agents and doesn't count them. */
export const AGENTS_UNCOUNTED = `a quorum that names agent keys counts ${HOLDER_KIND.agent} attesters`;

// C-DECISION: the kinds are the ones a delegation's holder caveat states (`prov:Person` and `prov:SoftwareAgent`), since the attesting call's
// chain proves its kind through that caveat, so a quorum and a chain name one kind by one term.
// C-DECISION: an agent's identity is the did:key that signs its calls, which the quorum names, since the signature proves that key and a record
// about an agent proves nothing. Each named key counts once, whichever model or provider signs with it: naming a key states that the declarer
// counts it as a separate agent.
/** The attestations a quorum counts, as an option or a space's request states them: how many distinct attesters it requires, the kinds it
 *  counts, which a quorum that counts attestations states, and the did:key of each software agent it counts. */
export const StatedQuorumSchema = z
	.object({ required: z.number().int().min(1), attesterKinds: z.array(HolderKindSchema), agentKeys: z.array(z.string().min(1)) })
	.strict()
	.refine(({ required, attesterKinds }) => required < COUNTED_QUORUM || attesterKinds.length > 0, { path: ["attesterKinds"], message: ATTESTER_KINDS_UNSTATED })
	.refine(({ attesterKinds, agentKeys }) => agentKeys.length === 0 || attesterKinds.includes(HOLDER_KIND.agent), { path: ["agentKeys"], message: AGENTS_UNCOUNTED });
export type TStatedQuorum = z.infer<typeof StatedQuorumSchema>;
/** A stated quorum as an option holds it, as JSON text. */
export const StatedQuorumTextSchema = fromJsonText(StatedQuorumSchema);
/** The quorum of an instance that counts no attestation: one principal's grant settles a change request. */
export const UNCOUNTED_QUORUM: TStatedQuorum = { required: 1, attesterKinds: [], agentKeys: [] };

/** Returns the distinct attesters that can reach `quorum`: the persons `owners` names where it counts persons, and the agents it names. */
export const eligibleAttesters = ({ attesterKinds, agentKeys }: TStatedQuorum, owners: readonly string[]): ReadonlySet<string> =>
	new Set([...(attesterKinds.includes(HOLDER_KIND.person) ? owners : []), ...agentKeys]);

/** The issue of a quorum that requires more distinct attesters than can reach it, so no set of their grants settles a change request. */
export const QUORUM_ABOVE_ATTESTERS = "quorum-above-attesters";
/** Whether as many distinct attesters as `quorum` requires can reach it, with `owners` the persons its deployment names. One that counts no attestation needs none. */
export const isReachable = (quorum: TStatedQuorum, owners: readonly string[]): boolean =>
	quorum.required < COUNTED_QUORUM || eligibleAttesters(quorum, owners).size >= quorum.required;

/** The quorum an instance declares: the attestations it counts, the `actions` that run only as an invoked change request's call, which
 *  a quorum of 1 doesn't list since one principal grants alone there, and the methods of the steps that invoke and propose a change. */
export const DeclaredQuorumSchema = StatedQuorumSchema.safeExtend({ actions: z.array(NamedActionSchema), invokeStep: StepMethodSchema, proposeStep: StepMethodSchema }).refine(
	({ required, actions }) => required >= COUNTED_QUORUM || actions.length === 0,
	{ path: ["actions"], message: "a quorum of 1 can't list actions: an action that runs only through an invoked change request needs a quorum of 2 or more" },
);
export type TDeclaredQuorum = z.infer<typeof DeclaredQuorumSchema>;

// X-DECISION: the quorum is a field of actuality's runtime, which the stepper whose store enforces it declares through `declareQuorum`, as
// the logic stepper sets the prover, since core's gate reads it for every call and core doesn't read a downstream stepper's options.
/** The refusal of a second quorum declared beside the one an instance holds, which says to declare one quorum. */
export const twoQuorumsRefusal = (held: TDeclaredQuorum, declared: TDeclaredQuorum): string =>
	`two different quorums are declared: ${canonicalJson(held)} first, and then ${canonicalJson(declared)}. Declare one quorum`;

/** Declares `stated` as actuality's quorum. A stepper declares it as each feature starts, so the same quorum declared again is kept, and
 *  another is refused, since one instance holds one quorum. */
export function declareQuorum(runtime: TRuntime, stated: TDeclaredQuorum): void {
	const declared = DeclaredQuorumSchema.parse(stated);
	const held = runtime.quorum;
	if (held !== undefined && canonicalJson(held) !== canonicalJson(declared)) throw new Error(twoQuorumsRefusal(held, declared));
	runtime.quorum = declared;
}

/** Whether `action` runs only as the call of an invoked change request under `quorum`. */
export const invokedOnly = (quorum: TDeclaredQuorum, action: TAction): boolean => quorum.actions.includes(action);
