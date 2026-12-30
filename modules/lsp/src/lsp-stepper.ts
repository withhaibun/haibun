/**
 * The Language Server Protocol for haibun features in an editor: completion, hover, diagnostics and semantic highlighting.
 * As actuality starts, the stepper starts the language server over the connection the root builds, so a process that reads the features
 * without running them, such as the one that reads a run's grants, doesn't take the standard streams.
 */
import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { LanguageServer } from "./pipelines/language-server.js";
import { lspPorts } from "./root.js";
import { getStepperOption, getStepperOptionName, stringOrError } from "@haibun/core/lib/domains/util.js";

export default class LspStepper extends AStepper implements IHasCycles {
	/** Its language server runs a step an editor's tool call names. */
	servesStepCalls = true;
	description = "Provides completion, hover, diagnostics and semantic highlighting for haibun features in an IDE.";

	options = { INSTANCE: { base: OPTION_CATEGORY.hosts, desc: "the address of the running instance whose store a typed link's completion searches", parse: stringOrError } };

	steps = declareSteps({});

	private steppers: AStepper[] = [];

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		// The connection writes the protocol's messages to standard output, so the logger leaves the console to it.
		world.eventLogger.suppressConsole = true;
	}

	cycles: IStepperCycles = {
		startActuality: () => {
			const world = this.getWorld();
			const { backgrounds } = world.runtime;
			const instance = { base: getStepperOption(this, "INSTANCE", world), remedy: `Set ${getStepperOptionName(this, "INSTANCE")} to the address of a running instance.` };
			const ports = lspPorts(world, instance);
			new LanguageServer({ ports, world, steppers: this.steppers, backgrounds: backgrounds === undefined ? [] : [...backgrounds], log: world.eventLogger }).listen();
		},
	};
}
