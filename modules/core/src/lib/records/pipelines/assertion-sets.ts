/**
 * Reads the assertion set a call under `assuming {set}, {statements}` composes, once, where the combinator opens (Slice 5 part 2): at
 * every level the caller holds, which the call's ceiling bounds, so a caller reads a hypothesis it may read and is refused one it may not.
 */
import { ASSERTION_SET_EDGE, AssertionSetSchema, AssumedSetSchema, EARL_LABEL, type TAssumedSet } from "../../domains/earl.js";
import { parsedRecord } from "../../domains/json-text.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy, type TIndividualAddress } from "../../domains/typed-links.js";
import { ASSUMING_PLACEHOLDER } from "../../domains/capability-context.js";
import { fieldsOfNode, GraphQuerySchema, pageBound } from "../../steps/domains/quad-types.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { referencedNames } from "../domains/unit.js";
import type { TRecordReader } from "./record-reads.js";

/** Why the address `assuming` names isn't an assertion set's. */
const NOT_A_SET = "not-assertion-set";

/**
 * Returns the assertion set `address` names as a call under `assuming` holds it, read from `store` within the call in progress. Refuses an
 * address of another type as `invalid` at the set's placeholder, and a set the caller doesn't read as `unheld`, whose remedy opens it.
 * Throws where the stored set doesn't name its maker, which the store states as it writes the set.
 */
export async function assumedSetOf(store: TRecordReader, address: TIndividualAddress): Promise<TAssumedSet> {
	const label = EARL_LABEL.assertionSet;
	if (address.persistedAs !== label)
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.invalid, field: ASSUMING_PLACEHOLDER.set, issue: NOT_A_SET },
			{ do: REMEDY.edit, field: ASSUMING_PLACEHOLDER.set },
			`assuming reads an ${label}, and ${address.persistedAs} "${address.id}" isn't one`,
		);
	// X-DECISION: the set is read at every level (`AccessQuery.all`), which the call's ceiling bounds, so the caller reads a set at any level it holds.
	const query = GraphQuerySchema.parse({ label, named: [address.id], bound: pageBound(1), skipCount: true, accessLevel: AccessQuery.all });
	const [vertex] = (await store.readRecords(query)).vertices;
	if (vertex === undefined) throw new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref: address }, individualRemedy(address));
	const { id, mode, testMode, members, accessLevel, generatedAtTime } = parsedRecord(AssertionSetSchema, label, fieldsOfNode(vertex, AssertionSetSchema), false);
	const [maker, ...others] = referencedNames(vertex[ASSERTION_SET_EDGE.attributedTo]);
	if (maker === undefined || others.length > 0) throw new Error(`the ${label} "${id}" names ${others.length + (maker === undefined ? 0 : 1)} makers, and the store states one`);
	if (accessLevel === undefined) throw new Error(`the ${label} "${id}" doesn't state its level, which the store states as it writes it`);
	return AssumedSetSchema.parse({ set: { label, id }, mode, testMode, members, maker, accessLevel, generatedAtTime });
}
