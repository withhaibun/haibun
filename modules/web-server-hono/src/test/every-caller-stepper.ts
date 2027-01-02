/**
 * Lets every caller of a test's server take the actions that the test states, without a proof. The server itself lets a visitor read unrestricted
 * records at most, so a test whose subject isn't the authority of its callers states here what they may do. Code outside a test doesn't
 * load it. A launched fixture's config loads it as `@haibun/web-server-hono/test/every-caller-stepper`.
 */
import { AStepper, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { DOMAIN_ACTIONS } from "@haibun/core/lib/domains/domains.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, findStepper } from "@haibun/core/lib/domains/util.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { VisitorAccess } from "../machines/visitor-access.js";
import type WebServerStepper from "../web-server-stepper.js";
import { isLoopback, WEB_SERVER_STEPPER } from "../domains/web-server.js";

/** The line that lets every caller take `actions`, a list separated by commas. */
export const everyCallerMay = (actions: string): string => `every caller of this test may take "${actions}"`;

/** The refusal to let every caller act on a server that other hosts reach without signing in. */
export const reachedWithoutSignInRefusal = (hostname: string): string =>
	`${WEB_SERVER_STEPPER}: other hosts can reach this server, which listens on INTERFACE ${hostname}, without signing in, so a test can't let every caller act on it. Listen on 127.0.0.1, or set BASIC_AUTH.`;

export default class EveryCallerStepper extends AStepper {
	description = "Lets every caller of a test's server take the actions the test states, without a proof.";
	private steppers: AStepper[] = [];

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	private server = (): WebServerStepper => findStepper<WebServerStepper>(this.steppers, WEB_SERVER_STEPPER);

	cycles: IStepperCycles = {
		startFeature: () => {
			this.server().visitors = new VisitorAccess();
			return Promise.resolve();
		},
	};

	steps = declareSteps({
		everyCallerMay: {
			description: TEST_STEP,
			gwta: `every caller of this test may take {actions: ${DOMAIN_ACTIONS}}`,
			action: ({ actions }) => {
				const { hostname, serving } = this.server();
				if (!isLoopback(hostname) && serving.admitted.length === 0) return actionNotOK(reachedWithoutSignInRefusal(hostname));
				const { withdrawn } = new VisitorAccess();
				this.server().visitors = { allowed: actions, withdrawn, set: () => false };
				return OK;
			},
		},
	});
}
