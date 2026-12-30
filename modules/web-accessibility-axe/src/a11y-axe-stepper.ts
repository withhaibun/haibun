import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { AStepper, IHasCycles, IHasOptions, StepperKinds, TFeatureStep } from "@haibun/core/lib/astepper.js";
import { stringOrError, actionNotOK, actionOK, findStepperFromOptionOrKind, actionRefuted } from "@haibun/core/lib/domains/util.js";
import { earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import { checkPage } from "./pipelines/check-page.js";
import type { TReadsPage } from "./ports.js";
import { axePorts } from "./root.js";
import { actualityFeatureOf, formatRecordName } from "@haibun/core/lib/seq-path.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { saveStepArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

class A11yStepper extends AStepper implements IHasOptions, IHasCycles {
	description =
		"Checks the current page with axe, records the result of each rule that applies to it as an EARL assertion, and passes when the page's serious and moderate accessibility violations are within the given counts, a critical one counted as serious.";
	cycles = { getConcerns: () => ({ domains: earlDomainDefinitions, phrases: { checkA11yRuntime: "page is accessible" } }) };
	options = {
		[StepperKinds.STORAGE]: { base: OPTION_CATEGORY.storage, desc: "Storage for results", parse: stringOrError },
		[StepperKinds.BROWSER]: { base: OPTION_CATEGORY.run, desc: "The stepper that holds the page to check", parse: stringOrError },
	};
	browser?: { readPage: TReadsPage };
	storage?: AStorage;
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.browser = findStepperFromOptionOrKind(steppers, this, world, StepperKinds.BROWSER);
		this.storage = findStepperFromOptionOrKind(steppers, this, world, StepperKinds.STORAGE);
	}

	steps = declareSteps(
		{
			checkA11yRuntime: {
				gwta: `page is accessible accepting serious {serious: number} moderate {moderate: number}`,
				readsQualifiers: ["atAccess", "atStore"],
				description:
					"Checks the page the runtime holds with axe, records the result of each rule that applies to it as an EARL assertion, saves the report as an HTML artifact where a storage stepper keeps artifacts, and passes when the page's serious and moderate violations are within the given counts. A critical violation counts as a serious one. Fails where the runtime doesn't hold a page, and where the page's serious or moderate violations exceed the counts accepted, stating the counts found and the counts accepted.",
				// The check's EARL assertions record a check actuality made, which actuality writes in any step, so the contract's changes are empty.
				refutedByRead: true,
				contract: { actionType: OUTSIDE_ACTION.check, changes: [] },
				action: async ({ serious, moderate }, featureStep) => {
					const { browser } = this;
					if (browser === undefined) {
						return actionNotOK(`there is no page to check. Load a browser stepper and open a page before this step.`);
					}
					return await this.checkA11y((read) => browser.readPage(read), serious, moderate, featureStep);
				},
			},
		},
		OUTSIDE_ACTION.control,
	);
	/** Check the page with axe, record the result of each rule that applies to it as an assertion the step made, save the report, and pass where
	 *  the page's serious and moderate violations are within the counts accepted. A check that fails to run fails the
	 *  step, stating why. */
	async checkA11y(reads: TReadsPage, serious: number, moderate: number, featureStep: TFeatureStep) {
		const step = formatRecordName({ actuality: actualityFeatureOf(this.getWorld().tag), path: featureStep.seqPath });
		const { evaluation, report } = await checkPage(axePorts(this.getWorld().shared.getStore(), this.getWorld().clock), reads, { serious, moderate }, step);
		const artifact = await this.saveReport(report, featureStep);
		if (evaluation.ok) return actionOK({ artifact });
		const { found } = evaluation;
		return actionRefuted(
			`the page has ${found.serious} serious or critical and ${found.moderate} moderate accessibility violations, and the step accepts at most ${serious} serious or critical and ${moderate} moderate`,
			{ artifact },
		);
	}

	/** Save the check's report as an HTML artifact a reviewer reads, where a storage stepper keeps artifacts. */
	private async saveReport(report: string, featureStep: TFeatureStep) {
		if (!this.storage) {
			this.getWorld().eventLogger.warn("a storage stepper isn't defined, so the accessibility report isn't saved");
			return undefined;
		}
		const capture = { artifactType: "html", filename: "a11y-check.html", contents: report, mimetype: MEDIA_TYPE.html } as const;
		return await saveStepArtifact(this.getWorld(), this.storage, featureStep.seqPath, capture);
	}
}

export default A11yStepper;
