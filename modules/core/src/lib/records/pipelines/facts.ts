/**
 * Writes facts: the products of steps, held in core's in-memory store. A fact's id is the record name of the step that
 * produced it, followed by the product's field where the step declares a domain for each field. So a step that runs again
 * replaces its fact. A fact is written within its step, so the store links that step through `prov:wasGeneratedBy`.
 */
import { runEngineWrite } from "../domains/engine-writes.js";
import { FACT_LABEL } from "../../domains/resources.js";
import { type IQuadStore } from "../../steps/ports.js";
import { factIdOf, type TRecordName } from "../../actuality/domains/seq-path.js";
import { FACT_FIELD, FACT_LEVELS } from "../domains/facts.js";
import { callLevelOf } from "../../domains/capability-context.js";
import { WRITE_VERB, type TUnitWrite } from "../domains/unit.js";
import { writeAll } from "./write-many.js";

/** One product of a step: its domain, its value, and the field of the product where the step declares a domain for each field. */
export type TProduct = { domain: string; value: unknown; field?: string };

/** The unit that writes the fact of one product of a step, produced at `at` (an ISO time), with its edge to the step's record, at the
 *  level the call writes a fact at. The fact is actuality's record of the step. */
const factWrite = (step: TRecordName, product: TProduct, at: string): TUnitWrite => ({
	verb: WRITE_VERB.merge,
	node: {
		"@type": FACT_LABEL,
		accessLevel: callLevelOf(FACT_LEVELS),
		[FACT_FIELD.id]: factIdOf(step, product.field),
		[FACT_FIELD.domain]: product.domain,
		[FACT_FIELD.value]: product.value,
		[FACT_FIELD.actuality]: step.actuality,
		[FACT_FIELD.generatedAtTime]: at,
	},
});

/** Writes the fact of one product of a step, produced at `at`, with its edge to the step's record, in one unit, and returns the
 *  fact's id. */
export async function assertFact(store: Pick<IQuadStore, "merge">, step: TRecordName, product: TProduct, at: string): Promise<string> {
	return await runEngineWrite(() => store.merge(factWrite(step, product, at).node));
}

/** Writes the fact of each product of a step, produced at `at`, in one batch, in one transaction where the store offers one, and
 *  returns the facts' ids in their order. Throws with the refusal of each fact the store refused. */
export const assertFacts = (store: Pick<IQuadStore, "writeMany">, step: TRecordName, products: readonly TProduct[], at: string): Promise<string[]> =>
	runEngineWrite(() =>
		writeAll(
			store,
			products.map((product) => factWrite(step, product, at)),
		),
	);
