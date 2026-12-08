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
import type { AStepper, TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { derivationOf } from "../derivations/derivation.js";
import { declaredSteps, predicatesOf } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import type { TDerivation } from "../domains/logic.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import { declarationFindings } from "../derivations/declarations.js";
import { recordsWhere } from "./reads.js";
import { claimProofs } from "./assumed-claims.js";
import { contractProofs } from "./contract-checks.js";
import { checkedRelations } from "../derivations/contract-declarations.js";
import { proofFrames } from "../derivations/proof-frames.js";
import { recordTermsOf } from "./record-terms.js";
import type { TReasoner } from "../ports.js";

/** Whether a record's call is of a step the engine proves by its reading, and so a node of a proof. */
const isNodeOf =
	(steppers: AStepper[]) =>
	(called: string | undefined): boolean => {
		if (called === undefined) return false;
		const { stepperName, actionName } = calledParts(called);
		return steppers.find((one) => constructorName(one) === stepperName)?.steps[actionName]?.reading !== undefined;
	};

/** Returns the derivation of the step whose record `name` names, from the records its proof wrote in its actuality feature, with
 *  EYE's proof of each check of its contract, which EYE proves from the facts the record states each check read. */
async function derivationRecorded(world: TWorld, steppers: AStepper[], reasoner: TReasoner, name: TRecordName): Promise<TDerivation> {
	const records = await recordsWhere(world.shared.getStore(), SEQ_PATH_LABEL, SEQ_PATH_FIELD.actuality, name.actuality);
	const id = formatRecordName(name);
	const checks = records.find((record) => record[SEQ_PATH_FIELD.id] === id)?.[SEQ_PATH_FIELD.contract];
	const scope = { reasoner, store: world.shared.getStore(), domains: world.domains, records: world.runtime.records };
	const proofs = typeof checks === "string" ? (await Promise.all([contractProofs(checkedRelations(steppers), reasoner, checks), claimProofs(scope, checks)])).flat() : [];
	return derivationOf(records, id, isNodeOf(steppers), proofFrames(proofs, { persistedAs: SEQ_PATH_LABEL, id }, await recordTermsOf(world.domains, world.runtime.records)));
}

/** Proves a statement under a step, and returns its derivation from the records its proof wrote. */
export async function derivationUnder(ctx: DispatchContext, reasoner: TReasoner, parent: TFeatureStep, statement: TFeatureStep): Promise<TDerivation> {
	const { world, steppers } = ctx;
	const seqPath = nextSeqPath(world, parent.seqPath);
	await proveStep(ctx, { ...statement, seqPath, isSubStep: true, ...(parent.runtimeArgs === undefined ? {} : { runtimeArgs: parent.runtimeArgs }) });
	return derivationRecorded(world, steppers, reasoner, { actuality: actualityFeatureOf(world.tag), path: seqPath });
}

/** Returns the derivation of the step whose record `step` addresses, read from the records its proof wrote, without proving it again. */
export function derivationOfRecord(world: TWorld, steppers: AStepper[], reasoner: TReasoner, step: TIndividualAddress): Promise<TDerivation> {
	const name = step.persistedAs === SEQ_PATH_LABEL ? parseRecordName(step.id) : undefined;
	if (name === undefined)
		throw new Error(`${step.persistedAs} ${step.id} isn't a step's record. Address a ${SEQ_PATH_LABEL} record by its id, its actuality feature and its path.`);
	return derivationRecorded(world, steppers, reasoner, name);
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
