import { runRegistry } from "../lib/steps/pipelines/step-registry.js";
import { unrequiredRefusal } from "../lib/steps/pipelines/gate.js";
import { QUALIFIER, qualifierPattern } from "../lib/domains/qualifiers.js";
import { keptEntries, listOf } from "../lib/domains/lists.js";
import * as z from "zod";
import { fromJsonText } from "../lib/domains/json-text.js";
import { persistPrincipalIndividual } from "../lib/domains/principal-individual.js";
import { heldOfCall } from "../lib/pipelines/principal.js";
import { proverOf, type TWorld } from "../lib/actuality/domains/world.js";
import { recordTime } from "../lib/actuality/domains/record-time.js";
import {
	AStepper,
	READING,
	STATEMENT_PRODUCTS,
	type IHasCycles,
	type IStepperCycles,
	type TStepContext,
	type TContextRefusal,
	type TEndFeature,
	declareSteps,
} from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOKWithProducts, isRefusal } from "../lib/domains/util.js";
import { counted, CountedFields } from "../lib/domains/hypermedia.js";
import { SessionAuthority } from "../lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "../lib/domains/session-authority.js";
import { DELEGATIONS_READ_ACTION, DelegationsSchema, DOMAIN_HELD_CALLS, HeldCallsSchema, unheldSignerRefusal, type IAuthority } from "../lib/domains/authority-types.js";
import { actingParty, runSigningAs } from "../lib/domains/acting-party.js";
import { DOMAIN_JSON, DOMAIN_LINK, DOMAIN_PRINCIPAL_REF, getPersistedDomains } from "../lib/domains/domains.js";
import { actingFor, confinedCall, inCall, isAnothersText, runAuthorizedWith, runConfirming, runInCall, runStatementReadingAt } from "../lib/domains/capability-context.js";
import {
	actionsOf,
	actionsWithin,
	AUTHORITY_CAPABILITIES,
	EXCEEDS,
	narrowedAudience,
	permissionOf,
	recordsSaid,
	readAction,
	READS_NOTHING_ITSELF,
	widening,
	witnessOf,
	type TExceeding,
	type TPermission,
} from "../lib/domains/actions.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal.js";
import { fieldRefusal } from "../lib/domains/refusal-terms.js";
import { PROVE_KEY, RefusedCall, RELOAD } from "../lib/transport/domains/rpc-wire.js";
import { activeSitePrincipal, assignedSiteNumber, assignedSitePrincipal } from "../lib/domains/host-id.js";
import { Access, PRINCIPAL_LABEL, VISIBILITIES } from "../lib/domains/resources.js";
import { principalDomainDefinition } from "../lib/domains/resource-domains.js";
import { recordChange } from "../lib/steps/domains/contract.js";
import { declareDomain } from "../lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "../lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";

const authorityActionSchema = z
	.string()
	.min(1, "action is required")
	.refine((value) => value === "*" || value.includes(":") || value.includes("."), "action must be * or namespaced like Stepper:scope or type.action")
	.regex(/^\S+$/, "action must not contain whitespace")
	.describe("Allowed action label such as GraphStepper:read, note.grant, or Namespace:*.");

/** The domain of the delegations this instance recorded to a key. */
const DOMAIN_DELEGATIONS = "delegations";
const delegationsSchema = DelegationsSchema.extend(CountedFields);
/** The list of the delegations to a key, with the records of the delegations a combinator keeps, by each document's id. */
const DELEGATIONS_LIST = listOf(delegationsSchema, "delegations", {
	narrows: {
		records: (items, products) => {
			const records = delegationsSchema.shape.records.parse(products.records);
			return records === undefined ? undefined : keptEntries(records, new Set(items.map(({ id }) => String(id))));
		},
	},
});

/** The inline signed-capability document that `holding capability …` takes. The schema requires a controller and a Data Integrity proof. The registered IAuthorityVerifier verifies the document. */
const signedCapabilitySchema = z.looseObject({
	id: z.string().min(1, "capability id is required"),
	controller: z.string().min(1, "capability controller is required"),
	invocationTarget: z.string().min(1).optional(),
	allowedAction: z.union([authorityActionSchema, z.array(authorityActionSchema)]).optional(),
	parentCapability: z.string().optional(),
	proof: z.looseObject({}),
});

/** What `show held calls` returns: the held calls as a counted list of capabilities. */
const HeldCallsListSchema = HeldCallsSchema.extend(CountedFields);

class AuthorityStepper extends AStepper implements IHasCycles {
	description = "Narrow what a statement may do, present a signed capability for one, read what was delegated to a key, and name the sites that connect here";

	private authority?: IAuthority;
	private steppers: AStepper[] = [];

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		// setWorld creates the authority before any feature starts. A stepper registers a verifier or an issuer in its
		// startFeature cycle, and the startFeature cycles run in the order a deployment lists the steppers. The authority
		// exists before every startFeature cycle, so registration doesn't depend on that order.
		const labels = () => getPersistedDomains(world.domains).map(({ topology }) => topology.persistedAs);
		this.authority = new SessionAuthority(world.clock, (lowerLabel) => labels().find((label) => label.toLowerCase() === lowerLabel));
		world.runtime.keys[AUTHORITY_KEY] = this.authority;
	}

	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: {
				nameConnectingSite: "name a connecting site",
				delegationsTo: "delegations to the caller",
				showHeldCalls: "show held calls",
				holdingOnly: "holding only",
				confirming: "confirming",
				readingAt: "reading at",
				holdingCapability: "holding capability over",
				signingAs: "signing as",
			},
			domains: [
				declareDomain({
					selectors: [DOMAIN_HELD_CALLS],
					schema: HeldCallsListSchema,
					list: listOf(HeldCallsListSchema, "capabilities"),
					description: "The calls an instance holds open, by the capability each rests on",
				}),
				// Naming a connecting site writes a Principal record, so the type it writes is declared here.
				principalDomainDefinition,
				declareDomain({
					selectors: [DOMAIN_DELEGATIONS],
					schema: delegationsSchema,
					list: DELEGATIONS_LIST,
					description: "The delegations an instance recorded to a key, as a holder presents them",
				}),
			],
		}),
		featureEnded: ({ shouldClose }: TEndFeature) => {
			if (!shouldClose) return;
			this.authority?.clear();
			delete this.getWorld().runtime.keys[AUTHORITY_KEY];
			this.authority = undefined;
		},
	};

	steps = declareSteps({
		nameConnectingSite: {
			exact: "name a connecting site",
			description:
				"Assigns a connecting site a unique principal, did:site:<mine>.<n>, under this site's own principal, and writes this site's and the assigned principals to the store as Principal individuals. It returns the assigned principal as the site product, and refuses where a store isn't available or the store's principal list saturates.",
			capability: AUTHORITY_CAPABILITIES.name,
			contract: { products: { site: DOMAIN_PRINCIPAL_REF }, changes: [recordChange(PRINCIPAL_LABEL)] },
			// Site principals are unique within a federation. An instance with the default identity (did:site:0) requests a
			// name from the site it connects to where the two principals collide. This step assigns `did:site:<mine>.<n>`,
			// which is unique under this site's own principal. It writes this site's principal and the assigned principal to
			// the store as Principal individuals, so `n` doesn't repeat. The connecting site calls this step over RPC (see the
			// federate step's collision handling).
			action: async () => {
				const world = this.getWorld();
				const store = world.shared.getStore();
				const myId = activeSitePrincipal(world);
				const ids = await store.distinctPropertyValues(PRINCIPAL_LABEL, "id");
				if (ids.saturated) return actionNotOK(`the store holds more than ${ids.total} principals, so a principal number isn't assigned from a list that stops at ${ids.total}`);
				const taken = ids.values.map((id) => assignedSiteNumber(myId, id)).filter((number) => number !== undefined);
				const assigned = assignedSitePrincipal(myId, Math.max(0, ...taken) + 1);
				const now = recordTime(world);
				await persistPrincipalIndividual(world, { id: myId, controller: myId, generatedAtTime: now });
				await persistPrincipalIndividual(world, { id: assigned, controller: assigned, generatedAtTime: now });
				return actionOKWithProducts({ site: assigned });
			},
		},
		delegationsTo: {
			capability: DELEGATIONS_READ_ACTION,
			gwta: "delegations to the caller",
			contract: { products: DOMAIN_DELEGATIONS },
			description:
				"Returns the signed delegations that this instance recorded to the key that signs the call, as the documents a holder presents. The step omits a revoked delegation. A key's holder reads the delegations to determine what the key may do here. The step returns only the calling key's delegations.",
			action: async () => {
				const controller = inCall()?.principal;
				if (!controller) return actionNotOK("the call doesn't prove a key, and the delegation read returns only the signing key's delegations. Sign the call.");
				const held = await this.getAuthority().delegationsTo(controller);
				return actionOKWithProducts({ ...held, ...counted(held.delegations.length) });
			},
		},
		showHeldCalls: {
			// The held calls show which callers are connected under which capability, so reading them requires the confidential read action.
			readsAt: Access.confidential,
			gwta: "show held calls",
			description: "Returns the calls held open at this instance, by the capability on which each rests. Revoking a capability ends the calls that rest on it.",
			contract: { products: DOMAIN_HELD_CALLS },
			action: () => {
				const { capabilities } = this.getAuthority().heldCalls();
				return Promise.resolve(actionOKWithProducts({ capabilities, ...counted(capabilities.length) }));
			},
		},
		holdingOnly: {
			capability: READS_NOTHING_ITSELF,
			gwta: qualifierPattern(QUALIFIER.holdingOnly),
			contract: { products: { of: "what" }, changes: [] },
			description:
				"Proves a statement as the same caller with only those of the listed actions that its caller holds. The actions are comma-separated. A statement can do less than its caller and never more, so a feature can state a caller that holds some actions and not others. A refusal names the action the caller lacks.",
			reading: READING.within,
			context: async ({ actions }) => {
				const narrowed = await heldOfCall(this.getWorld(), actions as string[]);
				return <T>(run: () => Promise<T>) => runAuthorizedWith(narrowed, run);
			},
		},
		confirming: {
			capability: READS_NOTHING_ITSELF,
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: qualifierPattern(QUALIFIER.confirming),
			contract: { products: { of: "statement" }, changes: [] },
			description:
				'Proves a statement whose calls take the listed actions only once a person confirms them. The actions are comma-separated, such as `GraphStepper:deleteTyped`. A call of one is refused, and its refusal states how to propose the call as a change request. A person who grants that change request with their passkey confirms it, and the statement `invoke granted change request` then runs the call. A grant by a software agent doesn\'t confirm it. The calls of a model that the statement asks are held in the same way, so a rule such as `if … then confirming …, ask model …` lets a model propose an action and not take it. An action that no step requires is refused, with the nearest action that one does. An action\'s name holds that action alone, so read which other steps change or remove records of a type, each with the action it requires: `whose "contract.changes" is "Person", show step definitions` lists the ones that name the type, and `whose "contract.changesAnyType" is "true", show step definitions` the ones that take any type. A process or a page acts apart from the call that starts it, so the statement is refused where it starts one. The lines of a saved declaration run apart too, so a save is refused where one reaches a listed action. The key that a delegation names calls apart as well, so a delegation is refused where it allows a listed action.',
			reading: READING.within,
			// The steps are read as the statement is proved, since an instance that this process launched registers its steps here once it serves.
			context: ({ actions }) =>
				Promise.resolve(unrequiredRefusal("actions", actions, runRegistry(this.getWorld()).descriptors()) ?? (<T>(run: () => Promise<T>) => runConfirming(actions, run))),
		},
		readingAt: {
			capability: READS_NOTHING_ITSELF,
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: qualifierPattern(QUALIFIER.readingAt),
			contract: { products: { of: "statement" }, changes: [] },
			description: `Proves a statement as the same caller, with each of its reads bounded to the level stated. The statement keeps the caller's other actions. A level is ${VISIBILITIES.map((level) => `\`${level}\``).join(" or ")}, since a reader limited to ${Access.unrestricted} reads each ${Access.disclosed} record too, and the statement reads at the narrowest level stated around it, as \`reading at ${Access.unrestricted}, show held calls\`. A step's arguments are read as the statement's author reads them, and a record the step derives from an argument above the level stated is stored at the argument's level, unless \`at access\` states another. A level the caller doesn't read at is refused, and the refusal names the read action the caller lacks.`,
			reading: READING.within,
			context: async ({ level }) => {
				const reads = readAction(level);
				const held = await heldOfCall(this.getWorld(), [reads]);
				return held.length === 0 ? widening(reads) : <T>(run: () => Promise<T>) => runStatementReadingAt(level, run);
			},
		},
		holdingCapability: {
			capability: READS_NOTHING_ITSELF,
			gwta: `holding capability {cap: ${DOMAIN_JSON}} over {target: ${DOMAIN_LINK}}, {what: statement}`,
			contract: { products: { of: "what" }, changes: [] },
			description: "Proves a statement under a signed capability that the registered verifier verifies, as the principal it names and with the actions it delegates.",
			reading: READING.within,
			context: ({ cap, target }) => this.underCapability(cap, String(target)),
		},
		signingAs: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: qualifierPattern(QUALIFIER.signingAs),
			description:
				"Proves the statement with each request it sends to another host, such as a step `on host` runs, signed with the key this process holds for the key named, under a delegation that host recorded to it. A process that holds two keys, such as a launcher holding two owners' keys, acts as either. Refused where this process doesn't hold the key, so it grants no authority the process doesn't hold. A caller outside this instance, such as a page or another host's statement, signs with its own key, or with the key of a party that delegated `Authority:signRequest` to it.",
			contract: { actionType: OUTSIDE_ACTION.control, products: STATEMENT_PRODUCTS, changes: [] },
			reading: READING.within,
			context: async ({ key }) => {
				// The caller is checked before the keys, so a refusal doesn't tell a caller which keys this process holds.
				const signer = { did: key.id, action: AUTHORITY_CAPABILITIES.signRequest };
				await actingParty(this.getWorld(), signer);
				if (!this.getAuthority().signers().includes(key.id)) throw new RefusedCall(unheldSignerRefusal(key.id));
				return <T>(run: () => Promise<T>) => runSigningAs(this.getWorld(), signer, run);
			},
		},
	});

	/**
	 * The context of a signed capability that the registered IAuthorityVerifier verifies. haibun-core doesn't implement
	 * cryptography, so verification depends on the registered verifier. Refuses a document that doesn't parse, a caller that
	 * doesn't prove a key, and evidence the verifier refuses.
	 */
	private async underCapability(cap: unknown, target: string): Promise<TStepContext | TContextRefusal> {
		// A variable keeps its own domain. A record stores a signed document as JSON text, so `cap` can hold that text.
		// fromJsonText parses the text as the document.
		const parsed = fromJsonText(signedCapabilitySchema).safeParse(cap);
		if (!parsed.success) return fieldRefusal("cap", parsed.error.issues.map((i) => i.message).join("; "));
		const capability = parsed.data;
		// The registered verifier checks the document for every action the document allows. It checks the presenter against
		// the document's controller, since a copy of the document doesn't carry the key it names. The framework doesn't hold
		// a key or implement a specification.
		const presenter = actingFor();
		if (!presenter) return { refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY };
		const verified = await this.getAuthority().verifyEvidence({ kind: "document", document: capability, target, presenter });
		if (!verified.ok)
			return "refused" in verified ? { refused: verified.refused, remedy: verified.remedy } : { refused: `holding capability: the evidence was refused, ${verified.error}` };
		// The use at the target and the present time is contained in the capability, which the reasoner proves: the capability
		// covers the target and hasn't expired.
		const world = this.getWorld();
		const use = { actions: [], target, usedAt: new Date(world.clock.now()).toISOString() };
		const permission = permissionOf(capability);
		const beyond = await proverOf(world).exceeding(use, permission);
		if (beyond.length > 0) return exceededBy(beyond, permission);
		// The statements run with the actions the verifier allows. They run as the principal the verifier returns, or as the capability's controller.
		const allowed = verified.allowedAction;
		const principal = verified.principal ?? capability.controller;
		// A capability over one audience confines the statements' reads to that audience, and its caveats bound what they open. The
		// enclosing call's audience and caveats also apply, so a capability over another audience reaches past the call's.
		const call = inCall();
		// C-DECISION: a model's text and a saved line can quote a document that the caller's key controls, so a capability either presents allows no more than the call holds. The caller presents its own in its own text.
		const held = isAnothersText(call) ? actionsWithin(allowed, actionsOf(call?.held)) : allowed;
		const confined = confinedCall(call, { ...verified, held });
		if (isRefusal(confined))
			return {
				refused: {
					cause: REFUSAL_CAUSE.mismatch,
					field: isRefusal(narrowedAudience(call?.readScope?.audience, verified.audience)) ? "audience" : "records",
					expected: String(call?.readScope?.audience ?? recordsSaid(call?.readScope?.records ?? [])),
					stated: String(verified.audience ?? recordsSaid(verified.records ?? [])),
				},
				remedy: RELOAD.authority,
			};
		return <T>(run: () => Promise<T>) => runInCall({ ...confined, outside: true, principal, restsOn: verified.restsOn, step: undefined }, run);
	}

	private getAuthority(): IAuthority {
		if (!this.authority) {
			throw new Error("AuthorityStepper reads its authority before setWorld built it; read it from a step or a cycle after setWorld");
		}
		return this.authority;
	}
}

/** The kinds of bound a capability's use exceeds: its use states no action, so it exceeds only a target or an expiry. */
type TUseExceeding = TExceeding & { kind: typeof EXCEEDS.target | typeof EXCEEDS.expires };

/** The refusal of a capability's use that exceeds the capability: the first bound it exceeds, the value the use states and the value
 *  the capability holds. */
function exceededBy(beyond: readonly TExceeding[], permission: TPermission): TContextRefusal {
	const exceeded = beyond.find((one): one is TUseExceeding => one.kind !== EXCEEDS.action);
	const held = exceeded === undefined ? undefined : permission[exceeded.kind];
	if (exceeded === undefined || held === undefined) throw new Error(`a capability's use exceeds the capability by ${witnessOf(beyond)}, which isn't its target or its expiry`);
	// U-DECISION: the remedy reads what the key holds again, since the person presents another capability, one whose target covers the use and that hasn't expired.
	return { refused: { cause: REFUSAL_CAUSE.exceeds, bound: exceeded.kind, stated: exceeded.value, held }, remedy: RELOAD.authority };
}

export default AuthorityStepper;
