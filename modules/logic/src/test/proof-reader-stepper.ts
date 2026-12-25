/**
 * A test stepper that reads a proof as another party reads it: it names the address of a step's record and of the result the record's proof states, and runs EYE over N3 it is
 * given. A feature fetches the proof between the two over HTTP, so nothing of the instance but the served text reaches the reasoner.
 */
import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import * as z from "zod";
import type { Quad } from "@rdfjs/types";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { EARL, NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { quadsOf } from "../derivations/n3.js";
import { proofPartAddress } from "../derivations/proof-n3.js";
import { neededBy } from "../domains/reasoning.js";
import type { TReasoner } from "../ports.js";
import { reasoner } from "../root.js";

const PROOF_ADDRESS = "proof-address";
const PROOF_ACCEPTED = "proof-accepted";
const PASSED = `${NAMESPACE.earl}${EARL_OUTCOME.passed}`;
/** The query that selects every triple that states a result passed. */
const PASSED_QUERY = `{ ?result <${EARL.outcome}> <${PASSED}> } => { ?result <${EARL.outcome}> <${PASSED}> } .`;

/** Whether a proof states, as a fact and not by a rule, that a result passed. */
export const statesPassed = ({ graph, predicate, object }: Quad): boolean => graph.termType === "DefaultGraph" && predicate.value === EARL.outcome && object.value === PASSED;

/** Runs EYE over a proof, and returns the address of each result it derives as passed. */
export const derivedAsPassed = (eye: Pick<TReasoner, "session">, n3: string): Promise<string[]> =>
	eye.session(async (session) => {
		const state = await session.start(n3, PASSED_QUERY, false);
		if ("need" in state) throw new Error(`the proof doesn't read the store, and EYE requested ${neededBy(state)}`);
		return [...new Set(quadsOf(state.derived).map(({ subject }) => subject.value))].sort();
	});

export default class ProofReaderStepper extends AStepper implements IHasCycles {
	description = "Reads a served proof as another party reads it.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: [PROOF_ADDRESS],
					schema: z.object({ record: z.string(), result: z.string() }),
					description: "The address of a step's record and of its result",
				}),
				declareDomain({
					selectors: [PROOF_ACCEPTED],
					schema: z.object({ derived: z.array(z.string()), stated: z.array(z.string()) }),
					description: "The results EYE derives from a proof as passed, and those the proof states as facts",
				}),
			],
		}),
	};

	steps = declareSteps({
		addressOfProof: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: `address of the proof of {step: ${DOMAIN_INDIVIDUAL_ADDRESS}}`,
			contract: { products: PROOF_ADDRESS, changes: [] },
			action: ({ step }) => {
				const record = recordAddress(this.getWorld().runtime.records, step.persistedAs, step.id);
				return Promise.resolve(actionOKWithProducts({ record, result: proofPartAddress(record, "result") }));
			},
		},
		acceptProof: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: `what EYE derives from {proof: ${DOMAIN_TEXT}}`,
			contract: { products: PROOF_ACCEPTED, changes: [] },
			action: async ({ proof }) => {
				const stated = quadsOf(proof)
					.filter(statesPassed)
					.map(({ subject }) => subject.value);
				return actionOKWithProducts({ derived: await derivedAsPassed(reasoner(), proof), stated });
			},
		},
	});
}
