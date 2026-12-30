import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { create } from "xmlbuilder2";
import { EOL } from "os";
import { stripVTControlCharacters } from "node:util";

import { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { findStepperFromOptionOrKind, getStepperOption, stringOrError } from "@haibun/core/lib/domains/util.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { type TExecutorResult } from "@haibun/core/lib/domains/protocol.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { type TFeatureState } from "@haibun/core/lib/actuality/machines/actuality.js";
import { AStepper, IHasCycles, IHasOptions, StepperKinds, IStepperCycles } from "@haibun/core/lib/astepper.js";
import { declareSteps, keepsNothing } from "@haibun/core/lib/steps/domains/stepper.js";

type TFailResult = { "@message": string; "@type": string };

type TTestCase = { "@name": string; "@id": string; failure?: TFailResult };

type TJunit = {
	testsuites: { "@tests": number; "@name": string; "@failures": number; testsuite: { "@name": string; "@tests": number; "@failures": number; testcase: TTestCase[] } };
};

/** The character that stands for one XML 1.0 doesn't allow in a document. */
const NOT_IN_XML = "\uFFFD";

/** A feature's test case: failed where the feature failed, with the step the machine holds as its first failure. */
function testCaseOf(feature: TFeatureState): TTestCase {
	const testCase: TTestCase = { "@name": feature.path ?? feature.id, "@id": feature.id };
	if (feature.status !== LEVEL_STATUS.failed) return testCase;
	const first = feature.firstFailure;
	// A feature fails without a failure of its own where only a handed-out call or a nested call failed in it.
	const message =
		first === undefined ? `${feature.id} failed without a failed step of its own` : [first.id, first.step, first.message].filter((part) => part !== undefined).join(": ");
	return { ...testCase, failure: { "@message": stripVTControlCharacters(message), "@type": "fail" } };
}

/** The file the report is written to, which the OUTPUT_FILE option declares as its default. */
const JUNIT_OUTPUT_FILE = "junit.xml";

export default class OutJUnit extends AStepper implements IHasOptions, IHasCycles {
	description = "Generate JUnit XML reports from test results";

	cycles: IStepperCycles = {
		endActuality: async (results: TExecutorResult) => {
			const junit = await this.featureResultAsJunit(results);
			if (this.storage && this.outputFile) {
				await this.storage.writeFileBuffer(this.outputFile, Buffer.from(junit));
			} else {
				console.info(junit);
			}
		},
	};
	options = {
		OUTPUT_FILE: { base: OPTION_CATEGORY.storage, desc: "output file", default: JUNIT_OUTPUT_FILE, parse: stringOrError, keeps: keepsNothing },
		[StepperKinds.STORAGE]: { base: OPTION_CATEGORY.storage, desc: "Storage for output. Unset, the one loaded stepper of kind storage", parse: stringOrError },
	};

	storage?: AStorage;
	name = "Haibun-Junit";
	prettyPrint = true;
	classname = "Haibun-Junit-Suite";
	/** The file the report is written to, which setWorld reads from the OUTPUT_FILE option. */
	outputFile: string | undefined;

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.outputFile = getStepperOption(this, "OUTPUT_FILE", world);
		this.storage = findStepperFromOptionOrKind(steppers, this, world, StepperKinds.STORAGE);
		await Promise.resolve();
	}

	/** The report of an actuality's features, as the actuality machine held them once the actuality ended: a test case for
	 *  each feature that ran, failed where the feature failed, with its first failed step. */
	featureResultAsJunit(result: TExecutorResult) {
		const { features } = result.actuality;
		const failures = features.filter((feature) => feature.status === LEVEL_STATUS.failed).length;
		const forXML: TJunit = {
			testsuites: {
				"@tests": features.length,
				"@name": this.name,
				"@failures": failures,
				testsuite: { "@name": this.classname, "@tests": features.length, "@failures": failures, testcase: features.map((feature) => testCaseOf(feature)) },
			},
		};
		return Promise.resolve(create({ invalidCharReplacement: NOT_IN_XML }, forXML).end({ prettyPrint: this.prettyPrint, newline: EOL }));
	}

	steps = declareSteps({});
}
