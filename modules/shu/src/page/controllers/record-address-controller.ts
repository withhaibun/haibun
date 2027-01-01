/** The record that an address of this page's instance names, as a grant's target and a graph's individual state one. */
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordOfAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { catalog } from "./catalog-controller.js";
import { pageOrigin } from "./route-controller.js";

/** Returns the record `address` names, or undefined where it isn't the address of a record of a type this instance declares. */
export function recordAtAddress(address: string): TIndividualAddress | undefined {
	const named = recordOfAddress(recordsAt(pageOrigin()), address);
	const persistedAs = named === undefined ? undefined : catalog().labels.find((each) => each.toLowerCase() === named.lowerLabel);
	return named === undefined || persistedAs === undefined ? undefined : { persistedAs, id: named.id };
}
