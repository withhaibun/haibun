/**
 * A test stepper that writes a record of every type an instance declares and walks the instance's addresses over HTTP. A group of any repository
 * loads it with the steppers whose types it reads, and a feature of the group states its two steps.
 */
// C-DECISION: the two steps are a test stepper's and not a shared background's, since every group that includes shu's backgrounds would have to load it.
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { COMPONENTS_PATH } from "@haibun/core/lib/domains/authority-types.js";
import { DOMAIN_JSON, DOMAIN_NUMBER, getPersistedDomains } from "@haibun/core/lib/domains/domains.js";
import { recordOf } from "@haibun/core/lib/domains/json-text.js";
import { egress } from "@haibun/core/lib/adapters/egress-gate.js";
import { connectionOf, DESTINATION_KIND } from "@haibun/core/lib/domains/egress.js";
import { Access, AccessQuery, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { edgeRanges, HELD_BY } from "@haibun/core/lib/domains/domain-topology.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { recordAddress, recordOfAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { readOneOver, recordOf as heldRecordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { UNITS_GIVEN } from "@haibun/core/lib/steps/domains/contract.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { walkAddresses, walkedOf } from "@haibun/core/lib/test/address-walk.js";
import { type TStatedFields, writeEveryType } from "@haibun/core/lib/test/every-type.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";

const EVERY_TYPE_WRITTEN = "every-type-written";
const ADDRESSES_WALKED = "addresses-walked";
const WrittenSchema = z.object({ types: z.number() });
const WalkedSchema = z.object({ types: z.number(), followed: z.number(), unheld: z.number(), outside: z.number(), left: z.number() });

// C-DECISION: the target of a capability can name an authority alone: the origin, as the target of the root of an instance's delegations does, and each path below the components', where the target of a component's delegation is and no
// route may be. The walk expects no document there.
const AUTHORITIES = new RegExp(`^/(?:${COMPONENTS_PATH.slice(1)}/.*)?$`);
/** How many of the newest records of a type whose records reply to one another the walk looks for a reply and another among. */
const NEWEST_READ = 100;
/** How many findings the refusal of a walk names. */
const FINDINGS_NAMED = 40;

/** Returns the fields a feature states of its types as JSON, in which a field left out is null. */
export const statedAsJson = (stated: TStatedFields): Record<string, z.output<ReturnType<typeof z.json>>> =>
	Object.fromEntries(
		Object.entries(stated).map(([label, of]) => [label, z.json().parse(Object.fromEntries(Object.entries(of).map(([key, value]) => [key, value === undefined ? null : value])))]),
	);

export default class EveryAddressStepper extends AStepper implements IHasCycles {
	description = "Writes a record of every type and reads the addresses the instance serves.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [EVERY_TYPE_WRITTEN], schema: WrittenSchema, description: "How many types a record was written of" }),
				declareDomain({ selectors: [ADDRESSES_WALKED], schema: WalkedSchema, description: "What a walk of an instance's addresses read" }),
			],
		}),
	};

	/** The types whose records a store holds, or core derives, by label. */
	private types() {
		return new Map(getPersistedDomains(this.getWorld().domains).map((domain) => [domain.topology.persistedAs, domain]));
	}

	steps = declareSteps({
		writeEveryType: {
			description: TEST_STEP,
			gwta: `a record of every type is held, stating {stated: ${DOMAIN_JSON}}`,
			contract: { products: EVERY_TYPE_WRITTEN, changes: [UNITS_GIVEN] },
			action: async ({ stated }) => {
				const { shared, domains } = this.getWorld();
				// JSON has no undefined, so a null states that the record leaves the field out.
				const fields = Object.fromEntries(
					Object.entries(recordOf(stated, "the stated fields")).map(([label, of]) => [
						label,
						Object.fromEntries(Object.entries(recordOf(of, label)).map(([key, value]) => [key, value === null ? undefined : value])),
					]),
				);
				const written = await writeEveryType(shared.getStore(), domains, { anyType: PRINCIPAL_LABEL, stated: fields });
				return actionOKWithProducts({ types: written.size });
			},
		},
		walkAddresses: {
			readsRecordsAt: Access.private,
			description: TEST_STEP,
			gwta: `every address of the instance leads where it says, following at most {limit: ${DOMAIN_NUMBER}}`,
			contract: { products: ADDRESSES_WALKED, changes: [] },
			action: async ({ limit }) => {
				const { shared, runtime } = this.getWorld();
				const [store, types, { records }] = [shared.getStore(), this.types(), runtime];
				const { origin } = new URL(records.namespace);
				const walked = new Map(
					[...types].map(([label, { topology }]) => {
						const replies = Object.entries(topology.edges ?? {}).flatMap(([key, edge]) =>
							edge.rel === LinkRelations.IN_REPLY_TO.rel && edgeRanges(edge).includes(label) ? [key] : [],
						);
						const recordsNow = async () => {
							const held = await readOneOver(store, { label, accessLevel: AccessQuery.all }, replies.length === 0 ? 0 : NEWEST_READ);
							return walkedOf(held, replies).map((record) => recordAddress(records, label, String(record[topology.id])));
						};
						return [label, { records: recordsNow, dropped: topology.heldBy === HELD_BY.accessRing }] as const;
					}),
				);
				const labels = new Map([...types.keys()].map((label) => [label.toLowerCase(), label]));
				const holds = async (address: string): Promise<boolean | undefined> => {
					const record = recordOfAddress(records, address);
					if (record === undefined) return undefined;
					const label = labels.get(record.lowerLabel);
					return label !== undefined && (await heldRecordOf(store, label, record.id, AccessQuery.all)) !== undefined;
				};
				const get = async (address: string, accept: string) => {
					const response = await egress({ kind: DESTINATION_KIND.party, ...connectionOf(origin) }, () => fetch(address, { headers: { accept } }));
					return { status: response.status, links: response.headers.get("link"), text: await response.text() };
				};
				const { findings, ...found } = await walkAddresses(
					{ get, holds },
					{ origin, terms: haibunNsForHost(origin), records: records.namespace, authorities: AUTHORITIES, types: walked },
					limit,
				);
				return findings.length === 0
					? actionOKWithProducts(found)
					: actionNotOK(`${findings.length} addresses don't lead where they say: ${findings.slice(0, FINDINGS_NAMED).join("; ")}`);
			},
		},
	});
}
