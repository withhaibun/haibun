/**
 * The specification of who reads what the records of a proof state beside their lines: the values a statement binds and the parts its verdict is judged by. It holds of each store that
 * keeps the records, as JSON and as the proof's N3.
 */
import { describe, expect, it } from "vitest";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EARL, LOG, PROOF_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { AStepper, declareSteps, type CStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { quadsOf } from "../derivations/n3.js";
import { ProofRecordSchema } from "../derivations/proof-n3.js";
import LogicStepper from "../logic-stepper.js";

const PUBLIC_READER = callerAt({ held: [readAction(Access.public)], principal: undefined });

type TReads = (world: TWorld) => Promise<void>;
const PROBE = "read the records of the lines before this one";
/** What the test in progress reads once its feature's lines ended, while the feature's store is open. */
let reads: TReads | undefined;
class RecordsReader extends AStepper {
	description = "Reads the records of the lines before its own, as a test states.";
	steps = declareSteps({
		readRecords: {
			description: TEST_STEP,
			gwta: PROBE,
			action: async () => {
				await reads?.(this.getWorld());
				reads = undefined;
				return actionOK();
			},
		},
	});
}

/** The steppers of the features the specification runs, beside those that hold a store's records. */
export const PROOF_READERS_STEPPERS: CStepper[] = [Haibun, TestSteps, VariablesStepper, AuthorityStepper, LogicStepper, RecordsReader];

/** Runs `lines`, then `within` with the feature's store, a read of its step records and the proof of one as N3, each as the call in progress reads them. */
async function afterLines(
	steppers: CStepper[],
	lines: string,
	within: (held: { store: IQuadStore; steps: () => Promise<Record<string, unknown>[]>; proof: (id: string) => Promise<string> }) => Promise<void>,
): Promise<void> {
	reads = async (world) => {
		const store = world.shared.getStore();
		await within({
			store,
			steps: () => readUpTo(store, { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS),
			proof: async (id) => (await world.runtime.representations?.of(SEQ_PATH_LABEL)?.text(id)) ?? "",
		});
	};
	const { ok, failure } = await passWithDefaults(`${lines}\n${PROBE}`, steppers);
	expect(ok, JSON.stringify(failure)).toBe(true);
	expect(reads, "the feature reached the reads").toBeUndefined();
}

/** Runs the specification with `steppers`, those that hold the store's records among them. */
export function describeProofReaders(name: string, steppers: CStepper[]): void {
	describe(`what a proof's records state to a public reader (${name})`, () => {
		it.each([
			["a quantifier's member", 'given names as "Ada" and "Grace"\nevery name in names is reading at "public", passes'],
			["an item of a list", 'for each step of limited to 2, show steps: reading at "public", passes'],
		])("leaves out %s that was read above public, and states it to a reader who reads that level", { timeout: 60_000 }, (_name, lines) =>
			afterLines(steppers, lines, async ({ steps, proof }) => {
				const read = await runInCall(PUBLIC_READER, steps);
				const stated = read.filter((record) => record[SEQ_PATH_FIELD.stepText] === "passes");
				expect(stated).toHaveLength(2);
				expect(read.filter((record) => record[SEQ_PATH_FIELD.bindings] !== undefined)).toEqual([]);
				expect(JSON.stringify(read)).not.toMatch(/Ada|Grace/);
				for (const { id } of stated) {
					expect(await runInCall(PUBLIC_READER, () => proof(String(id)))).not.toContain(PROOF_TERMS.binding);
					expect(await proof(String(id)), "the records above the step state it").toContain(PROOF_TERMS.binding);
				}
			}),
		);

		it("doesn't name a premise the reader can't read, and states the outcome as a fact without a rule", { timeout: 60_000 }, () =>
			afterLines(steppers, "passes and not that fails", async ({ store, steps, proof }) => {
				const root = (await steps()).map((record) => ProofRecordSchema.parse(record)).find(({ premises }) => premises.length === 2);
				if (root === undefined) throw new Error("no record states two premises");
				const [call, negation] = root.premises;
				const id = root[SEQ_PATH_FIELD.id];
				for (const opened of [id, call]) await runEngineWrite(() => store.merge({ "@type": SEQ_PATH_LABEL, id: opened, accessLevel: Access.public }));
				const read = await runInCall(PUBLIC_READER, steps);
				expect(read.map((record) => record[SEQ_PATH_FIELD.id]).sort()).toEqual([id, call].sort());
				expect(JSON.stringify(read)).not.toContain(negation);
				expect(read.map((record) => ProofRecordSchema.parse(record)).find((record) => record.id === id)).toMatchObject({ premises: [call], [SEQ_PATH_FIELD.premiseCount]: 2 });
				const n3 = await runInCall(PUBLIC_READER, () => proof(id));
				expect(n3).toContain(call);
				expect(n3).not.toContain(negation);
				const stated = quadsOf(n3).map(({ predicate }) => predicate.value);
				expect([stated.includes(LOG.implies), stated.includes(EARL.outcome)]).toEqual([false, true]);
			}),
		);
	});
}
