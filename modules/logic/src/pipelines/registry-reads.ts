/**
 * Reads of a proof and of the predicate registry for the logic stepper's steps: a statement's or a recorded step's derivation
 * from the records its proof wrote, and the refusal of steppers from whose declarations the registry doesn't derive each step once.
 */
import type { DispatchContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { nextSeqPath, proveStep } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { Resolver } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_FIELD, calledParts, actualityFeatureOf, formatRecordName, parseRecordName, type TRecordName } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import type { AStepper, TFeatureStep, TReading } from "@haibun/core/lib/steps/domains/stepper.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { statementOf } from "@haibun/core/lib/steps/pipelines/statement-asts.js";
import { derivationOf } from "../derivations/derivation.js";
import { ProofN3, ProofRecordSchema, type TProofRecord } from "../derivations/proof-n3.js";
import { declaredSteps, predicatesOf } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import type { TDerivation } from "../domains/logic.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { declarationFindings } from "../derivations/declarations.js";
import { LogicStore } from "./reads.js";
import { claimProofs } from "./assumed-claims.js";
import { checkFrames, contractProofs } from "./contract-checks.js";
import { checkedRelations } from "../derivations/contract-declarations.js";
import type { TReasoner } from "../ports.js";

/** The reading by which the engine proves the step a record states it called, and undefined for a call, which isn't a node of a proof. */
const readingOf =
	(steppers: AStepper[]) =>
	(called: string | undefined): TReading | undefined => {
		if (called === undefined) return undefined;
		const { stepperName, actionName } = calledParts(called);
		return steppers.find((one) => constructorName(one) === stepperName)?.steps[actionName]?.reading;
	};

/** Returns the derivation of the step whose record `name` names, from the records its proof wrote in its actuality feature, with
 *  EYE's proof of each check of its contract, which EYE proves from the facts the record states each check read. */
async function derivationRecorded(world: TWorld, steppers: AStepper[], reasoner: TReasoner, name: TRecordName): Promise<TDerivation> {
	const records = await new LogicStore(world.shared.getStore()).recordsWhere(SEQ_PATH_LABEL, SEQ_PATH_FIELD.actuality, name.actuality);
	const id = formatRecordName(name);
	const checks = records.find((record) => record[SEQ_PATH_FIELD.id] === id)?.[SEQ_PATH_FIELD.contract];
	const scope = { reasoner, store: world.shared.getStore(), domains: world.domains, records: world.runtime.records };
	const proofs = typeof checks === "string" ? (await Promise.all([contractProofs(checkedRelations(steppers), reasoner, checks), claimProofs(scope, checks)])).flat() : [];
	return derivationOf(records, id, (called) => readingOf(steppers)(called) !== undefined, await checkFrames(world.domains, proofs, { persistedAs: SEQ_PATH_LABEL, id }));
}

/** Proves a statement under a step, and returns its derivation from the records its proof wrote. */
export async function derivationUnder(ctx: DispatchContext, reasoner: TReasoner, parent: TFeatureStep, statement: TFeatureStep): Promise<TDerivation> {
	const { world, steppers } = ctx;
	const seqPath = nextSeqPath(world, parent.seqPath);
	const { runtimeArgs, argDomains } = parent;
	await proveStep(ctx, { ...statement, seqPath, isSubStep: true, ...(runtimeArgs === undefined ? {} : { runtimeArgs, argDomains }) });
	return derivationRecorded(world, steppers, reasoner, { actuality: actualityFeatureOf(world.tag), path: seqPath });
}

/** Returns the derivation of the step whose record `step` addresses, read from the records its proof wrote, without proving it again. */
export function derivationOfRecord(world: TWorld, steppers: AStepper[], reasoner: TReasoner, step: TIndividualAddress): Promise<TDerivation> {
	const name = step.persistedAs === SEQ_PATH_LABEL ? parseRecordName(step.id) : undefined;
	if (name === undefined)
		throw new Error(`${step.persistedAs} ${step.id} isn't a step's record. Address a ${SEQ_PATH_LABEL} record by its id, its actuality feature and its path.`);
	return derivationRecorded(world, steppers, reasoner, name);
}

/** Returns the proof of the step whose record is `id` as N3, over the records its verdict is judged by that the call in progress may read. The records are read a level of the
 *  proof at a time, then the records that hold the step, so no other record is read. */
export async function proofOfRecord(world: TWorld, steppers: AStepper[], id: string): Promise<string> {
	const store = new LogicStore(world.shared.getStore());
	const declarations = readDeclarationsOf(world.domains);
	const records = new Map<string, TProofRecord>();
	const reading = async (from: string[], next: (record: TProofRecord) => readonly string[]) => {
		for (let ids = from; ids.length > 0; ) {
			const read = (await store.recordsHoldingValues(declarations, SEQ_PATH_LABEL, SEQ_PATH_FIELD.id, ids)).map((record) => ProofRecordSchema.parse(record));
			for (const record of read) records.set(record[SEQ_PATH_FIELD.id], record);
			ids = read.flatMap(next);
		}
	};
	await reading([id], ({ premises }) => premises);
	// The records above the step state the values its statement was proved under.
	const holder = records.get(id)?.isPartOf;
	await reading(holder === undefined ? [] : [holder], ({ isPartOf }) => (isPartOf === undefined ? [] : [isPartOf]));
	const resolver = Resolver.within(steppers, world);
	const statement = (line: string) => {
		try {
			return statementOf(resolver.parsedStep(line, undefined, [0]), world.domains);
		} catch (caught) {
			return { unparsed: errorDetail(caught) };
		}
	};
	return new ProofN3({ records, address: (of) => recordAddress(world.runtime.records, SEQ_PATH_LABEL, of), readingOf: readingOf(steppers), statement }).text(id);
}

/** Refuses steppers from whose declarations the registry doesn't build, or whose declarations miss a face, repeat a pattern, or
 *  state a pattern whose own line parses two ways. */
export function refuseDeclarations(steppers: AStepper[]): void {
	predicatesOf(declaredSteps(steppers));
	const resolver = new Resolver(steppers, []);
	const findings = declarationFindings(steppers, (line) => resolver.parsedStepAction(line));
	if (findings.length > 0) {
		const listed = findings.map(({ method, finding }) => `${method} ${finding}`).join("; ");
		throw new Error(`Correct each of these step declarations: ${listed}`);
	}
}
