import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";

const { feature } = withAction(new Haibun());

export const features: TKirejiExport = {
	"A run reads its own records": [
		feature({ feature: "A run reads its own records" }),
		"The config doesn't state readsRecords, so actuality's store reads only what its own features wrote. The repository's store holds this config as a test subject, written as actuality started, and actuality reads no test subject.",
		`set subjects from counting individuals of "${EARL_LABEL.testSubject}"`,
		'variable subjects.total is "0"',
	],
};
