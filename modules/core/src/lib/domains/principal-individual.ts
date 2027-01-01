/**
 * Writes a Principal individual at unrestricted: the published, durable descriptor a DID resolves to, such as a site principal or
 * an agent. It writes through the store port, and only public material: a publicKeyMultibase, never a private key. Every stepper
 * that names a principal writes it through this module, so one DID is one Principal node, whatever roles it holds.
 */
import type { TWorld } from "../actuality/domains/world.js";
import { Access, PRINCIPAL_DOMAIN, PRINCIPAL_LABEL, type TPrincipal } from "./resources.js";
import { SOFTWARE_AGENT_KIND } from "./principal-record.js";

type TPrincipalIndividual = Omit<TPrincipal, "accessLevel" | "kind">;

/** Returns the store and the node of the Principal of a software agent. Throws where the world doesn't register the Principal
 *  domain or doesn't hold a store, naming what is missing: a stepper that writes principals declares the Principal domain in
 *  its concerns, and runs where actuality holds a store. */
function principalWrite(world: TWorld, p: TPrincipalIndividual) {
	if (world.domains[PRINCIPAL_DOMAIN] === undefined)
		throw new Error(`writing the principal ${p.id} requires the ${PRINCIPAL_DOMAIN} domain. Declare principalDomainDefinition in the concerns of the stepper that writes it`);
	return { store: world.shared.getStore(), node: { "@type": PRINCIPAL_LABEL, ...p, kind: SOFTWARE_AGENT_KIND, accessLevel: Access.unrestricted } };
}

/** Writes the Principal as a software agent, merged into the one the store holds of its DID. */
export async function persistPrincipalIndividual(world: TWorld, p: TPrincipalIndividual): Promise<void> {
	const { store, node } = principalWrite(world, p);
	await store.merge(node);
}

/** Writes the Principal of a software agent that the store doesn't hold. The store refuses one it holds. */
export async function createPrincipalIndividual(world: TWorld, p: TPrincipalIndividual): Promise<void> {
	const { store, node } = principalWrite(world, p);
	await store.create(node);
}
