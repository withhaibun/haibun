import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Time and concurrent callers": [
		feature({ feature: "Time and concurrent callers" }),
		`Until, whenever and ensure are one predicate with three bounds: a deadline, a count and once. A service feature holds its process until a signal ends it, and two callers' proofs interleave at each call.`,

		scenario({ scenario: "Until passes once its statements pass within the duration" }),
		'set ready to "yes"',
		'until variable ready is "yes" within 1s',

		scenario({ scenario: "Until fails when its statements don't pass within the duration" }),
		'not that until variable ready is "never" within 300ms',

		scenario({ scenario: "Two callers' proofs interleave at each call" }),
		'two callers prove "rpc ping" at once',

		scenario({ scenario: "A call its caller stops ends as stopped" }),
		"The caller stopped the call, so it didn't fail.",
		'call to ends with "not OK" that its caller stops ends as stopped',
	],
};
