/**
 * States what a deployment requires as waypoints, each with how long its evidence is valid, and keeps their verdicts current. Unification lists each requirement with its verdict, what shows it
 * and the waypoint that brings it about.
 */
import { AStepper, declareSteps, CycleWhen, READING, isUnresolved, type IHasCycles, type IStepperCycles, type TFeatureStep } from "../lib/steps/domains/stepper.js";
import { recordChange } from "../lib/steps/domains/contract.js";
import { phraseParts } from "../lib/steps/domains/phrase.js";
import { actionsApart, linesWrite } from "../lib/actuality/pipelines/saved-lines.js";
import { DEPLOYMENT_TICK_MS, DeploymentRequirements } from "../lib/actuality/pipelines/deployment-requirements.js";
import { proveWaypoint } from "../lib/actuality/pipelines/prove-waypoint.js";
import { heldToDomains } from "../lib/actuality/pipelines/resolver.js";
import { stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import { actualityFeatureOf, formatRecordName, stepRecordOf } from "../lib/actuality/domains/seq-path.js";
import { activityInFlight } from "../lib/actuality/domains/step-in-flight.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { runAsPart } from "../lib/domains/capability-context.js";
import { DOMAIN_CLAUSE } from "../lib/domains/domains.js";
import { OK, VERDICT, verdictOf } from "../lib/domains/protocol.js";
import { fieldRefusal } from "../lib/domains/refusal-terms.js";
import { URAKATA_LABEL } from "../lib/domains/urakata.js";
import { refusedResult } from "../lib/transport/domains/rpc-wire.js";
import { urakataOf } from "../lib/pipelines/urakata.js";
import { DEPLOYMENT_DOMAINS, DEPLOYMENT_REQUIREMENT_LABEL, DOMAIN_VALID_FOR } from "../lib/records/domains/deployment-requirement.js";

/** The placeholder that states the waypoint a requirement conforms to. */
const OUTCOME = "outcome";
/** Why a statement isn't a requirement: it isn't the outcome of one waypoint, or the waypoint takes arguments, which a test case of its outcome doesn't state. */
export const REQUIRED_ISSUE = { notWaypoint: "not-a-waypoint", takesArguments: "takes-arguments" } as const;

export class DeploymentStepper extends AStepper implements IHasCycles {
	description = "States what a deployment requires as waypoints, and keeps the verdict of each current.";
	private steppers: AStepper[] = [];
	private readonly requirements = new DeploymentRequirements(() => this.getWorld());

	override async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	cyclesWhen = { startFeature: CycleWhen.LAST };
	cycles: IStepperCycles = {
		getConcerns: () => ({ domains: DEPLOYMENT_DOMAINS, phrases: { requires: "deployment requires" } }),
		startFeature: () => this.requirements.clear(),
		// A waypoint with a wayfare is judged by each step that applies it, whose result is its verdict: a line's, `ensure`'s or a statement's that an urakata repeats.
		afterStep: async ({ featureStep, actionResult }) => {
			const { reading, rule } = featureStep.action.step;
			if (reading !== READING.apply || rule === undefined || rule.wayfare.length === 0) return undefined;
			const step = stepRecordOf(this.getWorld().tag, featureStep.seqPath);
			const verdict = verdictOf(actionResult);
			const found = actionResult.ok || verdict === VERDICT.proved ? { verdict: VERDICT.proved } : { verdict, cause: actionResult.errorMessage };
			await this.requirements.found(rule.outcome, found, { step, proof: step });
			return undefined;
		},
	};

	steps = declareSteps({
		requires: {
			gwta: `deployment requires {${OUTCOME}: ${DOMAIN_CLAUSE}} within {validFor: ${DOMAIN_VALID_FOR}}`,
			description:
				"States that this deployment requires a waypoint's outcome, and how long what shows it is valid. Unification lists the requirement with its verdict. It is stale once its latest evidence is older than that, and unknown while nothing has shown it. A waypoint without a wayfare is proved now and again each minute while the feature runs, and a failed proof is the requirement's verdict and doesn't fail the line. A waypoint with a wayfare, such as one that makes a backup, is judged each time it is applied, so the line runs no wayfare. It refuses a statement that isn't one waypoint without arguments.",
			judges: true,
			contract: { changes: [recordChange(DEPLOYMENT_REQUIREMENT_LABEL), recordChange(URAKATA_LABEL)] },
			action: async ({ outcome, validFor }: { outcome: TFeatureStep[]; validFor: string }, featureStep: TFeatureStep) => {
				const world = this.getWorld();
				const rule = outcome.length === 1 ? outcome[0]?.action.step.rule : undefined;
				if (rule === undefined) return refusedResult(fieldRefusal(OUTCOME, REQUIRED_ISSUE.notWaypoint));
				if (phraseParts(rule.pattern).length > 0) return refusedResult(fieldRefusal(OUTCOME, REQUIRED_ISSUE.takesArguments));
				await this.requirements.declare(rule, validFor);
				if (rule.wayfare.length > 0) return OK;
				const context = stepperContext(world, this.steppers);
				const proof = heldToDomains(this.steppers, rule.proof).filter((line): line is TFeatureStep => !isUnresolved(line));
				const observe = async (seqPath: number[]): Promise<void> => {
					const verdict = await proveWaypoint(context, { ...featureStep, seqPath }, rule);
					const actuality = actualityFeatureOf(world.tag);
					await this.requirements.found(rule.outcome, verdict, { step: activityInFlight(actuality), proof: formatRecordName({ actuality, path: seqPath }) });
				};
				await observe(featureStep.seqPath);
				urakataOf(world).register({
					id: featureStep.in,
					description: featureStep.in,
					targetCollection: [...new Set([URAKATA_LABEL, ...linesWrite(proof, world.domains)])],
					intervalMs: DEPLOYMENT_TICK_MS,
					needs: actionsApart("a requirement of the deployment", OUTCOME, proof, world.runtime.quorum),
					tick: ({ seqPath }) => runAsPart(() => observe([...seqPath])),
				});
				return OK;
			},
		},
	});
}

export default DeploymentStepper;
