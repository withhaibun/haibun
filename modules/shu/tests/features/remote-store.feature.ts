import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { movedPort } from "@haibun/core/lib/held-module-options.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import FakeAuthorityStepper from "@haibun/core/lib/test/fake-authority.js";
import GraphSourceStepper from "@haibun/shu/graph-source-stepper.js";

const { feature, useStoreAt } = withAction(new Haibun());
const { presentAuthorityAs } = withAction(new FakeAuthorityStepper());
const { clusteredGraphHoldsFromSite } = withAction(new GraphSourceStepper());

const PEER_PORT = movedPort(8252);
const PEER_URL = `"http://localhost:${PEER_PORT}"`;

export const features: TKirejiExport = {
	"A satellite instance keeps its records in the main instance's store": [
		feature({ feature: "Keep records in another instance's store" }),
		"A main instance starts and accepts this satellite for reading and writing its store. The satellite mounts the main's store for its principal records, so anything it persists lands in the main's store, one store, one custodian, under the grant the main accepts.",
		presentAuthorityAs({ holder: '"satellite"' }),
		`start a haibun instance from "federate-peer" on port ${PEER_PORT} as host 7`,
		useStoreAt({ where: PEER_URL, types: '"Principal"' }),
		"The naming of a connecting site persists principal records; with the store mounted, they travel through to the main instance.",
		"name a connecting site",
		"The proof reads back through the mounted store itself: this instance's own view now shows the record it wrote under the main's site, because that is where it is held: its location is a store fact.",
		clusteredGraphHoldsFromSite({ type: '"Principal"', subject: '"did:site:0.1"', site: '"did:site:7"' }),
	],
};
