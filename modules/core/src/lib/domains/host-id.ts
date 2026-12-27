/**
 * hostId is a stable non-negative integer that identifies a haibun instance within a deployment. It prefixes every
 * seqPath root, so observations from different hosts don't collide when the hosts execute identical features.
 *
 * A single-host deployment keeps the default hostId 0. A multi-host deployment sets HAIBUN_HOST_ID per instance. An
 * operator assigns the ids through config, a supervisor or orchestration.
 *
 * hostId follows OpenTelemetry's `service.instance.id` convention. A haibun instance is a service instance.
 */
import { heldEnvironment } from "../actuality/domains/held-module-options.js";
import { refusalError } from "../transport/domains/rpc-wire.js";
import { fieldRefusal } from "./refusal-terms.js";

export const HAIBUN_HOST_ID_ENV = "HAIBUN_HOST_ID";
export const DEFAULT_HOST_ID = 0;

/** Reserved featureNum value used for non-feature synthetic seqPaths (ad-hoc RPC and MCP). */
export const SYNTHETIC_FEATURE_NUM = -1;

/**
 * Reads hostId from the environment. Returns DEFAULT_HOST_ID when the variable is absent or empty. Throws on a
 * non-integer or negative value, since a misconfigured hostId would make seqPaths collide across hosts without an error.
 */
export function resolveHostId(env: Record<string, string | undefined> = heldEnvironment()): number {
	const raw = env[HAIBUN_HOST_ID_ENV];
	if (raw === undefined || raw === "") return DEFAULT_HOST_ID;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 0) {
		throw new Error(`${HAIBUN_HOST_ID_ENV} must be a non-negative integer, got "${raw}"`);
	}
	return n;
}

export const HAIBUN_SITE_KEY_ENV = "HAIBUN_SITE_KEY";
export const SITE_DID_PREFIX = "did:site:";

/** Returns this instance's default identity. That identity is `did:site:<hostId>` unless HAIBUN_SITE_KEY is set. A bare key becomes `did:site:<key>`, and a key that starts with `did:` is used as-is. */
export function resolveSitePrincipal(env: Record<string, string | undefined> = heldEnvironment()): string {
	const raw = env[HAIBUN_SITE_KEY_ENV];
	if (raw && raw.startsWith("did:")) return raw;
	if (raw) return `${SITE_DID_PREFIX}${raw}`;
	return `${SITE_DID_PREFIX}${resolveHostId(env)}`;
}

/** Runtime key for the site principal a peer assigns at federation time (see adoptSitePrincipal). */
const ADOPTED_SITE_PRINCIPAL = "sitePrincipal";

type TSitePrincipalWorld = { runtime: { keys: Record<string, unknown> } };

/**
 * Returns the DID that identifies this instance in a federation. That DID is the principal a peer assigned, or the
 * env-resolved default when a peer hasn't assigned one. The site principal differs from the acting principal in principal.ts. A statement under a
 * capability changes the acting principal. It doesn't change the site principal that serves a store fact.
 */
export function activeSitePrincipal(world: TSitePrincipalWorld, env: Record<string, string | undefined> = heldEnvironment()): string {
	const adopted = world.runtime.keys[ADOPTED_SITE_PRINCIPAL];
	return typeof adopted === "string" && adopted.length > 0 ? adopted : resolveSitePrincipal(env);
}

/** True when this instance still carries the default derived principal (`did:site:<hostId>`, without an adopted or operator-set principal). */
export function hasDefaultSitePrincipal(world: TSitePrincipalWorld, env: Record<string, string | undefined> = heldEnvironment()): boolean {
	return activeSitePrincipal(world, env) === `${SITE_DID_PREFIX}${resolveHostId(env)}` && !env[HAIBUN_SITE_KEY_ENV];
}

/** What the principals that the site `assigner` assigns start with: `did:site:<assigner>.`, where an assigner that isn't a `did:site:` is named by its DID's parts joined by dots. */
const assignedPrefix = (assigner: string): string =>
	`${SITE_DID_PREFIX}${assigner.startsWith(SITE_DID_PREFIX) ? assigner.slice(SITE_DID_PREFIX.length) : assigner.replace(/^did:/, "").replace(/:/g, ".")}.`;

/** The principal the site `assigner` assigns to the `number`th site it names. */
export const assignedSitePrincipal = (assigner: string, number: number): string => `${assignedPrefix(assigner)}${number}`;

/** The number of the principal `principal` among those the site `assigner` assigns, or undefined where it isn't one of them. */
export function assignedSiteNumber(assigner: string, principal: string): number | undefined {
	const number = Number(principal.slice(assignedPrefix(assigner).length));
	return Number.isSafeInteger(number) && number > 0 && principal === assignedSitePrincipal(assigner, number) ? number : undefined;
}

/** Why a site doesn't adopt a principal where it carries one that its operator or a peer gave it. */
export const namedSiteIssue = (principal: string): string =>
	`this site is already named ${principal}, so it doesn't take a name from a peer. Give each site of a federation its own name`;
/** Why a site doesn't adopt `stated`, which a peer that carries its default principal `own` didn't assign as a site assigns one. */
export const unassignedPrincipalIssue = (stated: string, own: string): string =>
	`a peer assigned ${JSON.stringify(stated)}, and a site that carries ${own} assigns only ${own} followed by a dot and a number. Name this site, so it needs no name from a peer`;

/** Why a site doesn't adopt `principal`, which its store holds a Principal of: what that party wrote would read as this site's. */
export const heldPrincipalIssue = (principal: string): string =>
	`a peer assigned ${principal}, and this site's store already holds a Principal of that name. Name this site, so it needs no name from a peer`;

/** Throws where this instance doesn't take a name from a peer: its operator named it, or it adopted a name. */
export function assertAdoptsSitePrincipal(world: TSitePrincipalWorld, env: Record<string, string | undefined> = heldEnvironment()): void {
	if (!hasDefaultSitePrincipal(world, env)) throw refusalError(fieldRefusal(HAIBUN_SITE_KEY_ENV, namedSiteIssue(activeSitePrincipal(world, env))));
}

// C-DECISION: an instance asks for a name only where the peer carries the same default principal, so the names it takes are those that principal assigns. A peer states its answer, so any other
// answer, such as another party's DID, is refused here, whichever caller passes it.
/**
 * Stores the site principal a peer assigned, one that a site carrying this instance's default principal assigns (`assignedSitePrincipal`). Site principals must be unique within a federation, and
 * the default `did:site:0` is valid only for an isolated instance. `isHeld` states whether this instance's store holds a Principal of the name already. `federate graph reads from {where}` requests a name from the peer when this instance's default principal matches the peer's.
 */
export function adoptSitePrincipal(world: TSitePrincipalWorld, principal: string, isHeld: boolean, env: Record<string, string | undefined> = heldEnvironment()): void {
	assertAdoptsSitePrincipal(world, env);
	const own = activeSitePrincipal(world, env);
	if (assignedSiteNumber(own, principal) === undefined) throw refusalError(fieldRefusal(HAIBUN_SITE_KEY_ENV, unassignedPrincipalIssue(principal, own)));
	if (isHeld) throw refusalError(fieldRefusal(HAIBUN_SITE_KEY_ENV, heldPrincipalIssue(principal)));
	world.runtime.keys[ADOPTED_SITE_PRINCIPAL] = principal;
}

/**
 * Builds the seqPath for a call that isn't tied to a feature step, such as an ad-hoc RPC or an MCP tool invocation.
 * SYNTHETIC_FEATURE_NUM (-1) in the featureNum slot sorts these paths apart from every feature path, so they don't
 * collide with an executing feature.
 */
export function syntheticSeqPath(hostId: number, adHocSeq: number): number[] {
	return [hostId, SYNTHETIC_FEATURE_NUM, adHocSeq];
}

/**
 * Allocates the next synthetic seqPath for a world. Increments the world's `adHocSeq` counter and returns a path rooted
 * at the world's hostId. Every external-protocol entry point (RPC, MCP) calls it, so one function increments the
 * counter and builds the path.
 */
export function allocateSyntheticSeqPath(world: { tag: { hostId: number }; runtime: { adHocSeq?: number } }): number[] {
	return syntheticSeqPath(world.tag.hostId, nextAdHocSeq(world));
}

/** Advances the world's `adHocSeq` counter and returns it. The counter only advances, so each value is allocated once. */
function nextAdHocSeq(world: { runtime: { adHocSeq?: number } }): number {
	world.runtime.adHocSeq = (world.runtime.adHocSeq ?? 0) + 1;
	return world.runtime.adHocSeq;
}

/**
 * Allocates the path of a call's step: under the path the call acts under, or a synthetic path where it doesn't act under
 * one. The last part under a parent is the next value of the world's `adHocSeq` counter, so two calls under one parent never
 * share a path, and this host doesn't hold a count for a parent that another host or a page names.
 */
export function allocateCallPath(world: { tag: { hostId: number }; runtime: { adHocSeq?: number } }, under: readonly number[] | undefined): number[] {
	return under === undefined ? allocateSyntheticSeqPath(world) : [...under, nextAdHocSeq(world)];
}
