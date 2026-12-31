/**
 * ResultsStepper reads the test results a repository keeps in its actualities files into actuality's store, as the EARL assertions a run writes
 * of its features, so a record that conforms to a feature's file, such as a row of a plan, reads the feature's verdict.
 */
import { AStepper, PROCESS_GRANT, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { DOMAIN_REPOSITORY } from "@haibun/core/lib/domains/domains.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import { actualityFeatureOf, stepRecordOf } from "@haibun/core/lib/seq-path.js";
import { stepRecordWriting } from "@haibun/core/lib/actuality/domains/step-in-flight.js";
import { refusedResult } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { writeRecordedResults } from "./pipelines/run-records.js";
import { resultsPorts } from "./root.js";

export default class ResultsStepper extends AStepper implements IHasCycles {
	description = "Imports the test results a repository keeps in its actualities files";

	cycles: IStepperCycles = { getConcerns: () => ({ domains: earlDomainDefinitions, phrases: { importResults: "import the test results of repository" } }) };

	steps = declareSteps({
		importResults: {
			processGrants: [PROCESS_GRANT.childProcess],
			gwta: `import the test results of repository {path: ${DOMAIN_REPOSITORY}}`,
			description:
				"Reads each actualities.json file of a git repository and records how each feature ended, as an EARL assertion that links the feature's file. Only runs of the feature as its file is now count: it failed if any of them failed, passed if at least one passed and none failed, and is untested otherwise. A feature whose latest assertion already states how it ended isn't asserted again.",
			alsoRequires: [READ_FILES_ACTION],
			contract: { assumed: true, changes: [] },
			readsQualifiers: ["atAccess"],
			action: async ({ path }, featureStep) => {
				const world = this.getWorld();
				const ports = resultsPorts(world);
				const importing = { step: stepRecordWriting(actualityFeatureOf(world.tag), "an import of test results"), proof: stepRecordOf(world.tag, featureStep.seqPath) };
				const refused = await writeRecordedResults(ports, await ports.resultsOf(path), importing, recordTime(world));
				return refused === undefined ? actionOK() : refusedResult(refused);
			},
		},
	});
}
