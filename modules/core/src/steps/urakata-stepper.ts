/**
 * UrakataStepper owns the urakata registry of each feature and serves its lifecycle steps. A stepper declares its tickers in its
 * concerns, and this stepper registers each one its options start once each stepper's startFeature has returned. A step that starts a
 * ticker reads the registry through urakataOf.
 */
import { listOf } from "../lib/domains/lists.js";
import { CountedFields, counted } from "../lib/domains/hypermedia.js";
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles, type TEndFeature, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionOK, actionOKWithProducts, actionRefuted } from "../lib/domains/util.js";
import { EVENT_ATTRIBUTE, STEP_FAILURE_EVENT } from "../lib/domains/protocol.js";
import { registerDeclaredTickers, UrakataRegistry } from "../lib/pipelines/urakata.js";
import {
	URAKATA,
	URAKATA_ID_DOMAIN,
	URAKATA_LABEL,
	UrakataSchema,
	type IHasUrakata,
	type IUrakataRegistry,
	urakataIdDomainDefinition,
	urakataTaskDomainDefinition,
} from "../lib/domains/urakata.js";
import { DOMAIN_DURATION, DOMAIN_STATEMENT } from "../lib/domains/domains.js";
import { runAsPart } from "../lib/domains/capability-context.js";
import { linesWrite, provedLater } from "../lib/actuality/pipelines/saved-lines.js";
import { proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import type { TFeatureStep } from "../lib/steps/domains/stepper.js";
import { recordChange } from "../lib/steps/domains/contract.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { Access } from "../lib/domains/resources.js";
import { declareDomain } from "../lib/domains/declared-at.js";

/** The argument of the statement that a repeating step proves. */
const REPEATED = "statement";
const DOMAIN_URAKATA_LIST = "urakata-list";
/** The attribute of an event that names the task it reports. */
const URAKATA_ID_ATTRIBUTE = "haibun.urakata.id";
const UrakataListSchema = z.object({ urakata: z.array(UrakataSchema), ...CountedFields });

/** The refusal of a feature whose urakata don't all tick, naming each that doesn't. */
export const urakataFailingRefusal = (failures: readonly string[]): string =>
	`these urakata don't tick: ${failures.join("; ")}. Correct what each one states, and its next tick clears it; start a stopped one again.`;

class UrakataStepper extends AStepper implements IHasCycles, IHasUrakata {
	description = "Steps that run outside the feature flow: tickers, with introspection and clean shutdown";

	private registry?: UrakataRegistry;
	/** The steppers of actuality, whose declared tickers each feature's registry registers. */
	private steppers: readonly AStepper[] = [];

	override async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	urakata(): IUrakataRegistry {
		if (!this.registry) throw new Error("UrakataStepper reads its registry before a feature started it; read it during a feature");
		return this.registry;
	}

	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: {
				repeatStatement: "repeat a statement at an interval",
				showUrakata: "show urakata",
				stopUrakata: "stop urakata",
				forgetUrakata: "forget urakata",
				urakataIsRunning: "urakata is running",
				everyUrakataTicks: "every urakata ticks",
			},
			domains: [
				urakataIdDomainDefinition,
				urakataTaskDomainDefinition,
				declareDomain({
					selectors: [DOMAIN_URAKATA_LIST],
					schema: UrakataListSchema,
					list: listOf(UrakataListSchema, "urakata"),
					description: "List of running urakata",
					ui: { component: "shu-result-table", summary: "Urakata", inspects: "The urakata this instance runs and the tick of each" },
				}),
			],
		}),
		startFeature: () => {
			const world = this.getWorld();
			this.registry = new UrakataRegistry(world, {
				failed: (id, seqPath, err) =>
					world.eventLogger.warn(`[urakata] ticks fail in "${id}": ${err.message}`, {
						[EVENT_ATTRIBUTE.event]: STEP_FAILURE_EVENT,
						[EVENT_ATTRIBUTE.seqPath]: seqPath.join("."),
						[URAKATA_ID_ATTRIBUTE]: id,
						"exception.type": err.name,
						"exception.message": err.message,
					}),
				recovered: (id, seqPath, held) =>
					world.eventLogger.info(`[urakata] ticks succeed again in "${id}" after ${held.occurrences} failed, the latest with: ${held.latest}`, {
						[EVENT_ATTRIBUTE.seqPath]: seqPath.join("."),
						[URAKATA_ID_ATTRIBUTE]: id,
					}),
				stopped: (id, seqPath, held) =>
					world.eventLogger.info(`[urakata] "${id}" stopped while its ticks failed, after ${held.occurrences} failed, the latest with: ${held.latest}`, {
						[EVENT_ATTRIBUTE.seqPath]: seqPath.join("."),
						[URAKATA_ID_ATTRIBUTE]: id,
					}),
			});
			world.runtime[URAKATA] = this.registry;
		},
		featureStarted: () => registerDeclaredTickers(this.urakata(), this.steppers),
		endFeature: async (endFeature?: TEndFeature) => {
			if (!endFeature?.shouldClose || !this.registry) return;
			await this.registry.stopAll();
			this.registry = undefined;
			delete this.getWorld().runtime[URAKATA];
		},
	};

	steps = declareSteps({
		// C-DECISION: what a statement read may change outside this instance, as a file that another program writes does, so the statement is proved again at an interval. One combinator repeats
		// any statement, so no stepper declares a watch of its own source, and a statement that finds nothing changed writes nothing.
		repeatStatement: {
			gwta: `repeating every {interval: ${DOMAIN_DURATION}}, {${REPEATED}: ${DOMAIN_STATEMENT}}`,
			description:
				"Proves the statement, and then proves it again at each interval while the feature runs, such as an import of a document that another program changes. It returns the id of the urakata that repeats it, which stops it. It fails, and repeats nothing, where the first proof fails. A later proof that fails is logged once, until one holds again. Each proof is proved inside each statement around the repetition, such as one that states the level its records are stored at. The proofs hold the actions that the statement requires, and the records they write name the urakata's work, since actuality doesn't record the steps of each proof.",
			contract: { products: { id: URAKATA_ID_DOMAIN }, changes: [recordChange(URAKATA_LABEL)] },
			action: async ({ interval, statement }: { interval: number; statement: TFeatureStep[] }, featureStep: TFeatureStep) => {
				const world = this.getWorld();
				const context = stepperContext(world, [...this.steppers]);
				const { needs, within } = provedLater("a repeated statement", REPEATED, statement, world.runtime.quorum);
				const first = await proveStatements(context, featureStep, statement);
				if (!first.ok) return first;
				const { id } = this.urakata().register({
					id: featureStep.in,
					description: featureStep.in,
					targetCollection: [...new Set([URAKATA_LABEL, ...linesWrite(statement, world.domains)])],
					intervalMs: interval,
					needs,
					tick: async ({ seqPath }) => {
						const proved = await within(() => runAsPart(() => proveStatements(context, { ...featureStep, seqPath }, statement)));
						if (!proved.ok) throw new Error(proved.errorMessage);
					},
				});
				return actionOKWithProducts({ id });
			},
		},

		showUrakata: {
			gwta: "show urakata",
			description: "Returns the urakata running in the feature, each with what it is, when it started, its tick and error counts, and its stop time.",
			readsAt: Access.confidential,
			contract: { products: DOMAIN_URAKATA_LIST },
			action: () => {
				const urakata = this.urakata().list();
				return actionOKWithProducts({ urakata, ...counted(urakata.length) });
			},
		},

		stopUrakata: {
			gwta: `stop urakata {id: ${URAKATA_ID_DOMAIN}}`,
			description: "Stops the urakata of the id, cancelling its ticks and recording its stop time. It fails where the id isn't registered.",
			// A stop persists the task's record with its stop time, which the registry's own transition writes.
			contract: { changes: [recordChange(URAKATA_LABEL)] },
			action: async ({ id }) => {
				await this.urakata().stop(id);
				return actionOK();
			},
		},

		forgetUrakata: {
			gwta: `forget urakata {id: ${URAKATA_ID_DOMAIN}}`,
			description: "Stops the urakata of the id and removes it from the registry. It fails where the id isn't registered.",
			contract: { changes: [recordChange(URAKATA_LABEL)] },
			action: async ({ id }) => {
				await this.urakata().forget(id);
				return actionOK();
			},
		},

		urakataIsRunning: {
			gwta: `urakata is running {id: ${URAKATA_ID_DOMAIN}}`,
			description: "Holds where the urakata of the id is running, and refuses where it was stopped. It fails where the id isn't registered.",
			refutedByRead: true,
			readsAt: Access.confidential,
			contract: {},
			action: ({ id }) => {
				const u = this.urakata().get(id);
				return u.stoppedAt === undefined ? actionOK() : actionRefuted(`urakata "${id}" was stopped at ${u.stoppedAt}, not running`);
			},
		},

		everyUrakataTicks: {
			gwta: "every urakata ticks",
			description:
				"Checks that the latest tick of each urakata of the feature succeeded, and that none stopped for a reason of its own, such as a permission that ended. An urakata that a step stopped isn't counted. When one fails, the message gives its id and its error.",
			refutedByRead: true,
			readsAt: Access.confidential,
			contract: {},
			action: () => {
				const failures = this.urakata().failures();
				return failures.length === 0 ? actionOK() : actionRefuted(urakataFailingRefusal(failures));
			},
		},
	});
}

export default UrakataStepper;
export { UrakataStepper };
