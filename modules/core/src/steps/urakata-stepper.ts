/**
 * UrakataStepper owns the urakata registry of each feature and serves its lifecycle steps. A stepper declares its tickers in its
 * concerns, and this stepper registers each one its options start once each stepper's startFeature has returned. A step that starts a
 * ticker reads the registry through urakataOf.
 */
import { listOf } from "../lib/domains/lists.js";
import { CountedFields, counted } from "../lib/domains/hypermedia.js";
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles, type TEndFeature, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOK, actionOKWithProducts } from "../lib/domains/util.js";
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
import { recordChange } from "../lib/steps/domains/contract.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { Access } from "../lib/domains/resources.js";
import { declareDomain } from "../lib/domains/declared-at.js";

const DOMAIN_URAKATA_LIST = "urakata-list";
/** The attribute of an event that names the task it reports. */
const URAKATA_ID_ATTRIBUTE = "haibun.urakata.id";
const UrakataListSchema = z.object({ urakata: z.array(UrakataSchema), ...CountedFields });

class UrakataStepper extends AStepper implements IHasCycles, IHasUrakata {
	/** Its steps stop and remove the tickers of the feature's registry, which each feature starts anew, and write each stop's record through actuality's store. */
	effectsStayInStore = true;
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
		showUrakata: {
			gwta: "show urakata",
			description: "Returns the urakata running in the feature, each with what it is, when it started, its tick and error counts, and its stop time.",
			readsAt: Access.private,
			contract: { read: true, products: DOMAIN_URAKATA_LIST },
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
			readsAt: Access.private,
			contract: { read: true },
			action: ({ id }) => {
				const u = this.urakata().get(id);
				return u.stoppedAt === undefined ? actionOK() : actionNotOK(`urakata "${id}" was stopped at ${u.stoppedAt}, not running`);
			},
		},
	});
}

export default UrakataStepper;
export { UrakataStepper };
