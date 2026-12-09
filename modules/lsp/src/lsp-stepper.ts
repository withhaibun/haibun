/**
 * The Language Server Protocol for haibun features in an editor: completion, hover, diagnostics and semantic highlighting.
 * Once the world is set, the stepper starts the language server over the connection the root builds.
 */
import { AStepper } from "@haibun/core/lib/astepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { LanguageServer } from "./pipelines/language-server.js";
import { lspPorts } from "./root.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { getStepperOption, getStepperOptionName, stringOrError } from "@haibun/core/lib/domains/util.js";

export default class LspStepper extends AStepper {
	/** Its language server runs a step an editor's tool call names. */
	servesStepCalls = true;
	description = "Provides completion, hover, diagnostics and semantic highlighting for haibun features in an IDE.";

	options = { INSTANCE: { desc: "the address of the running instance whose store a typed link's completion searches", parse: (input: string) => stringOrError(input) } };

	steps = declareSteps({});

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		// The connection writes the protocol's messages to standard output, so the logger leaves the console to it.
		world.eventLogger.suppressConsole = true;
		const { backgrounds } = world.runtime;
		const instance = { base: getStepperOption(this, "INSTANCE", world.moduleOptions), remedy: `set ${getStepperOptionName(this, "INSTANCE")} to its address` };
		new LanguageServer({ ports: lspPorts(world, instance), world, steppers, backgrounds: backgrounds === undefined ? [] : [...backgrounds], log: world.eventLogger }).listen();
	}
}
