import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { testRuns } from "@haibun/cli/waypoints/backgrounds/test-runs.feature.ts";

const { feature, scenario } = withAction(new Haibun());

/** The config whose features open a page that loads its view from a chunk of its own. */
const PAGES = '"@haibun/e2e-tests/once-pages"';
/** The sources of the page's bundle: the view, which the chunk holds alone, and the page that every feature loads. */
const SOURCES = { view: '"@haibun/e2e-tests/once-pages/page/view.ts"', page: '"@haibun/e2e-tests/once-pages/page/page.ts"' };
const EDIT = '"// a line a feature appended"';

/** A test run of every feature of `PAGES` to its end, and the count of the features it ran as `examined.features`. */
const ranAgain = [`run all the tests in ${PAGES}`, 'until the test run has passed within "120s"', "set examined from examine the test run"];

export const features: TKirejiExport = {
	"A feature reads the bundle outputs its pages load": [
		feature({ feature: "A feature reads the bundle outputs its pages load" }),
		"A bundle's build writes an entry and chunks, and a page loads a chunk when it reaches the code the chunk holds. A feature's trace states the outputs its pages loaded, by the sources each holds, so a change to a chunk's source repeats the features whose pages loaded that chunk. The sources are read as they stand, without a build.",
		"Two features open one page. One presses the button that loads the view's chunk, and the other leaves it.",
		`note that the tests in ${PAGES} have changed`,
		testRuns.pass(PAGES, '"120s"'),

		scenario({ scenario: "A change to a chunk's source repeats the feature that loaded the chunk" }),
		`append ${EDIT} to the source ${SOURCES.view} until the feature ends`,
		...ranAgain,
		"variable examined.features is 1",

		scenario({ scenario: "A change to the entry's source repeats each feature that opened the page" }),
		`append ${EDIT} to the source ${SOURCES.page} until the feature ends`,
		...ranAgain,
		"variable examined.features is 2",
	],
};
