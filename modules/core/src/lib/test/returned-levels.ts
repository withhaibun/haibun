/** Has each declared step return a marked value to a caller that reads unrestricted records alone, and reads what an unrestricted reader then finds of it. */
import { dispatchStep, nextSeqPath } from "../actuality/pipelines/step-dispatch.js";
import { actualityFeatureOf, formatRecordName } from "../actuality/domains/seq-path.js";
import { levelRequired, readAction, requiredAction } from "../domains/actions.js";
import { runAuthorizedWith, runReadingAt, runWritingAt } from "../domains/capability-context.js";
import { OK, type THaibunEvent } from "../domains/protocol.js";
import { FACT_LABEL, SEQ_PATH_LABEL } from "../domains/record-labels.js";
import { registeredDomain } from "../domains/domains.js";
import { Access, AccessQuery, LinkRelations } from "../domains/resources.js";
import { unwrapToShape } from "../domains/zod-unwrap.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { contractProducts } from "../steps/domains/contract.js";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles, type TFeatureStep } from "../steps/domains/stepper.js";
import { featureStepOfCall } from "../steps/pipelines/call-step.js";
import { StepRegistry } from "../steps/pipelines/step-registry.js";
import { passWithDefaults } from "./lib.js";
import { TEST_STEP } from "./test-step.js";

/** The value of each field a step returns in place of its own. */
const MARKER = "a value nobody stated a level for";
/** The value of each argument: a data URL, since a step's record reads a file's argument for its media type and size. */
const ARGUMENT = "data:text/plain;base64,YQ==";

/** The steps of `steppers` that return products and don't state who may read them, by method: each with the places an unrestricted reader finds the value the step returned. */
export async function publicReturns(steppers: AStepper[]): Promise<Record<string, string[]>> {
	const found: Record<string, string[]> = {};
	class ReturnsStepper extends AStepper implements IHasCycles {
		description = "Calls each declared step as a caller that reads unrestricted records alone, with a marked value in place of the step's own.";
		cycles: IStepperCycles = { getConcerns: () => ({ domains: steppers.flatMap((stepper) => (stepper as Partial<IHasCycles>).cycles?.getConcerns?.().domains ?? []) }) };
		steps = declareSteps({
			returnMarkers: {
				description: TEST_STEP,
				gwta: "every declared step returns a marked value",
				action: async (_: unknown, featureStep: TFeatureStep) => {
					const world = this.getWorld();
					const announced: THaibunEvent[] = [];
					world.eventLogger.subscribe((event) => void announced.push(event));
					const registry = new StepRegistry(steppers, world);
					for (const tool of registry.list()) {
						const { method, stepperName, stepName, paramDomains } = tool.descriptor;
						const seqPath = nextSeqPath(world, featureStep.seqPath);
						const input = Object.fromEntries(Object.keys(paramDomains).map((name) => [name, ARGUMENT]));
						const call = featureStepOfCall(tool, input, input, seqPath);
						const { step } = call.action;
						const { domain, fields } = contractProducts(step);
						if ((domain === undefined && fields === undefined) || levelRequired(step) !== undefined) continue;
						// A record that states no level is a value whose level nobody states.
						const returned = domain === undefined ? { ...fields } : { marker: MARKER, ...unwrapToShape(registeredDomain(world.domains, domain, method).schema) };
						const products = Object.fromEntries(Object.keys(returned).flatMap((field) => (field === LinkRelations.ACCESS_LEVEL.rel ? [] : [[field, MARKER]])));
						announced.length = 0;
						const held = [requiredAction(stepperName, stepName, step), ...(step.alsoRequires ?? []), readAction(Access.unrestricted)];
						const returning = () => dispatchStep({ registry, world, steppers: [] }, call, () => Promise.resolve({ ok: true, products }));
						const stated = step.requiresQualifiers?.includes("atAccess") ? () => runWritingAt(Access.unrestricted, returning) : returning;
						await runAuthorizedWith(held, () => runReadingAt(Access.unrestricted, stated));
						const name = formatRecordName({ actuality: actualityFeatureOf(world.tag), path: seqPath });
						const records = await Promise.all(
							[FACT_LABEL, SEQ_PATH_LABEL].map(async (label) => [label, await recordOf(world.shared.defaultStore(), label, name, AccessQuery.unrestricted)] as const),
						);
						const events = announced.filter(({ accessLevel }) => accessLevel === Access.unrestricted).map((event) => [event.kind, event] as const);
						found[method] = [...records, ...events].filter(([, stated]) => JSON.stringify(stated ?? null).includes(MARKER)).map(([place]) => place);
					}
					return OK;
				},
			},
		});
	}
	const { ok, failure } = await passWithDefaults("every declared step returns a marked value", [ReturnsStepper]);
	if (!ok) throw new Error(`the steps weren't called: ${JSON.stringify(failure)}`);
	return found;
}
