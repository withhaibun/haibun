import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";

const { feature } = withAction(new Haibun());

export const features: TKirejiExport = {
	"A run reads its repository's records": [
		feature({ feature: "A run reads its repository's records" }),
		"The config states readsRecords, so actuality's store reads the repository's store of records beside its own. A config is the test subject of the assertions of its features, and that subject is written to the repository's store as actuality starts. No feature here writes a test subject, so each one actuality reads is held by the repository's store.",
		`set subjects from counting individuals of "${EARL_LABEL.testSubject}"`,
		'variable subjects.total is more than "0"',
	],
};
