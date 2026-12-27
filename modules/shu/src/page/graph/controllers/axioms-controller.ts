/**
 * The axioms a graph's views show, as they read them: those of what a graph view shows, in a source format, those of the records a view presents, those of a
 * derivation, and the verdict of a claim a frame carries, each under the page's key through its own step.
 */
import * as z from "zod";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { VERDICT, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { RefusalSchema, refusalReason } from "@haibun/logic/domains/readings.js";
import { RPC_METHOD, SHU_TAG } from "../../../domains/elements.js";
import { ViewAxiomsProductsSchema, type TGraphView, type TPresentedRecords, type TViewAxioms } from "../../../domains/graph-view.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { callStep } from "../../controllers/read-controller.js";
import type { TCallOutcome } from "../../pipelines/call-step.js";
import type { TFrameClaim } from "../derivations/frame-claims.js";
import { GivenAxiomsSchema, PaneAxiomsSchema, type TGivenAxioms, type TPaneAxioms, type TSourceFormat } from "../domains/sources.js";

/** A claim's verdict, and why the claim didn't hold, naming its witness, where it didn't. */
export type TEvaluated = { verdict: TVerdict; reason?: string };

/** The readings a claim that doesn't hold is proved under, in order, each with the verdict of the claim where the reading holds. */
const UNHELD_READINGS = [
	{ method: RPC_METHOD.NOT_THAT, verdict: VERDICT.refuted },
	{ method: RPC_METHOD.UNKNOWN_WHETHER, verdict: VERDICT.unknown },
] as const;

/** The steps an evaluation of `claim` calls: its own, then each reading a claim that doesn't hold is proved under. */
export const evaluationSteps = ({ method }: TFrameClaim): [string, ...string[]] => [method, ...UNHELD_READINGS.map((reading) => reading.method)];

/** Reads the axioms of what the graph view `view` shows, in `format`. */
export const viewAxioms = (view: TGraphView, format: TSourceFormat, signal?: AbortSignal): Promise<TCallOutcome<TViewAxioms>> =>
	callStep(format.step, { view }, `the graph as ${format.label}`, ViewAxiomsProductsSchema, signal);

/** Reads the axioms of the records `view` presents. */
export const presentedAxioms = (view: TPresentedRecords, signal?: AbortSignal): Promise<TCallOutcome<TPaneAxioms>> =>
	callStep(RPC_METHOD.SHOW_AXIOMS, { view }, "the axioms of the records a view presents", PaneAxiomsSchema, signal);

/** Reads the derivation actuality recorded for the step whose record's id is `step`. */
export const recordedDerivation = (step: string, signal?: AbortSignal): Promise<TCallOutcome<TGivenAxioms>> =>
	callStep(RPC_METHOD.RECORDED_DERIVATION, { step: { persistedAs: catalog().typeShownIn(SHU_TAG.STEP_DETAIL), id: step } }, `the derivation of ${step}`, GivenAxiomsSchema, signal);

/** Reads the derivation of the verdict of the test requirement `requirement`. */
export const requirementDerivation = (requirement: TIndividualAddress, signal?: AbortSignal): Promise<TCallOutcome<TGivenAxioms>> =>
	callStep(RPC_METHOD.REQUIREMENT_DERIVATION, { requirement }, `the derivation of the requirement ${requirement.id}`, GivenAxiomsSchema, signal);

/** Evaluates `claim` for `why` through its own step, and where it doesn't hold, through `not that` and then `unknown whether`, so the verdict states why it
 *  didn't hold. Returns the claim's own refusal where each of them refuses it. */
export async function evaluateClaim(claim: TFrameClaim, why: string, signal?: AbortSignal): Promise<TCallOutcome<TEvaluated>> {
	const held = await callStep(claim.method, claim.params, why, z.unknown(), signal);
	if (held.ok) return { ok: true, value: { verdict: VERDICT.proved } };
	for (const { method, verdict } of UNHELD_READINGS) {
		const read = await callStep(method, { statements: claim }, why, RefusalSchema, signal);
		if (read.ok) return { ok: true, value: { verdict, reason: refusalReason(read.value) } };
	}
	return held;
}
