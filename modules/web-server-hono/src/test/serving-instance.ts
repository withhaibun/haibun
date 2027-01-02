/** An instance a test file serves: a feature in progress over the test's steppers, whose web server listens until the test stops it. A test then
 *  reads the instance as a client of it does, over HTTP, with one instance for the file's cases. */
import { AStepper } from "@haibun/core/lib/astepper.js";
import { declareSteps, type CStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { freePort, getTestWorldWithOptions, reachingFiles, testWithWorld } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import WebServerStepper from "../web-server-stepper.js";

/** What a test states of the instance: the steppers it loads beside the web server, its module options, the directories its steps may read, the lines its feature runs before it
 *  serves, and the records its store holds, written within a step as a stepper's action writes them. */
type TServingInstanceOf = { steppers: CStepper[]; options?: Record<string, string>; reads?: string[]; lines: readonly string[]; holds?: (world: TWorld) => Promise<void> };

/** A served instance: its origin, its world, and what ends its feature. */
export type TServingInstance = { origin: string; world: TWorld; stop: () => Promise<void> };

/** Starts the instance, and returns it once it serves. Throws the feature's failure where it ends before that. */
export async function servingInstance({ steppers, options = {}, reads = [], lines, holds }: TServingInstanceOf): Promise<TServingInstance> {
	const port = await freePort();
	const world = getTestWorldWithOptions({ options: reachingFiles({ read: reads }), moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), ...options } });
	const serving = Promise.withResolvers<void>();
	const stopped = Promise.withResolvers<void>();
	class ServesUntilStopped extends AStepper {
		description = "Holds the feature of a served instance in progress until its test stops it.";
		steps = declareSteps({
			serveUntilStopped: {
				description: TEST_STEP,
				gwta: "serve until the test stops it",
				action: async () => {
					await holds?.(this.getWorld());
					serving.resolve();
					await stopped.promise;
					return OK;
				},
			},
		});
	}
	const content = ["Feature: An instance a test serves", 'webserver is listening for "the test"', ...lines, "serve until the test stops it"].join("\n");
	const ran = testWithWorld(world, [{ path: "/features/served.feature", content }], [...steppers, WebServerStepper, ServesUntilStopped]);
	const ended = async (): Promise<void> => {
		const { ok, failure, featureResults } = await ran;
		if (!ok)
			throw new Error(
				`the served instance's feature failed: ${JSON.stringify({ failure, steps: featureResults.flatMap(({ stepResults }) => stepResults.filter((step) => !step.ok)) })}`,
			);
	};
	await Promise.race([serving.promise, ended()]);
	return {
		origin: localOrigin(port),
		world,
		stop: async () => {
			stopped.resolve();
			await ended();
		},
	};
}
