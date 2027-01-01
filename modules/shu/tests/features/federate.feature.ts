import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { movedPort } from "@haibun/core/lib/held-module-options.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import FakeAuthorityStepper from "@haibun/core/lib/test/fake-authority.js";
import GraphSourceStepper from "@haibun/shu/graph-source-stepper.js";

const { feature } = withAction(new Haibun());
const { presentAuthorityAs } = withAction(new FakeAuthorityStepper());
const { federateGraphReads, clusteredGraphHoldsFromSite } = withAction(new GraphSourceStepper());

const PEER_PORT = movedPort(8250);

export const features: TKirejiExport = {
	"Federated graph reads from a sibling instance": [
		feature({ feature: "Federate graph reads across haibun instances" }),
		"A second haibun instance starts the same way an operator would run one, its own configuration, port, and host number, and this instance merges the peer's graph reads into its own view. Each record the peer serves arrives stamped with the site that holds it, so a view can group what it shows by site. The peer keeps its own records: it named a connecting site once, so it holds two principals of its own.",
		"This instance reads the peer's confidential records as a reader the peer accepts for them.",
		presentAuthorityAs({ holder: '"reader"' }),
		`start a haibun instance from "federate-peer" on port ${PEER_PORT} as host 7`,
		federateGraphReads({ where: `"http://localhost:${PEER_PORT}"` }),
		clusteredGraphHoldsFromSite({ type: '"Principal"', subject: '"did:site:7"', site: '"did:site:7"' }),
	],
};
