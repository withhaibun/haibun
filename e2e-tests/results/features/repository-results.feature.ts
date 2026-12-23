import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResultsStepper from "@haibun/cli/results-stepper.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";

const { feature } = withAction(new Haibun());
const { importResults } = withAction(new ResultsStepper());

export const features: TKirejiExport = {
	"A run imports its repository's test results": [
		feature({ feature: "A run imports its repository's test results" }),
		"Each group of features keeps how its features ended in its actualities.json, which the repository holds with the features. An instance starts with a store that holds none of them.",
		`set before from counting individuals of "${EARL_LABEL.testCase}"`,
		'variable before.total is "0"',
		"The import records how each feature ended as an EARL assertion, so the store then holds each feature as a test case.",
		importResults({ path: '"."' }),
		`set after from counting individuals of "${EARL_LABEL.testCase}"`,
		'variable after.total is more than "0"',
	],
};
