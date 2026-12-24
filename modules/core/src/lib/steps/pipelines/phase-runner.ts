/**
 * Runs each phase of actuality's start, and turns a phase's error into the executor result that reports which phase
 * failed and why.
 */
import * as z from "zod";
import type { TWorld } from "../../actuality/domains/world.js";
import type { TExecutorResult } from "../../domains/protocol.js";
import type { AStepper } from "../domains/stepper.js";
import { INITIAL_ACTUALITY } from "../../actuality/machines/actuality.js";
import { runAsWork } from "../../domains/event-loop.js";
import { Refused } from "../../domains/util.js";
import { obscuredData } from "../derivations/obscured.js";
import { carriedRefusal } from "../../transport/domains/rpc-wire.js";

/** The error a phase throws once it fails. It carries the executor result that reports the failure. */
export class PhaseBailError extends Error {
	constructor(public result: TExecutorResult) {
		super(`the phase ${result.failure?.stage} failed: ${result.failure?.error.message}`);
	}
}

export class PhaseRunner {
	public steppers: AStepper[] = [];

	/** `world` is undefined until the phase that builds it has run. */
	constructor(public world?: TWorld) {}

	public async tryPhase<T>(stage: string, fn: () => Promise<T> | T): Promise<T> {
		try {
			return await runAsWork(`the phase ${stage}`, fn);
		} catch (error) {
			throw new PhaseBailError(this.createFailureResult(stage, error));
		}
	}

	/** An error as a phase's failure states it: each issue of a schema's refusal on its own line, or the error's message. */
	public static formatError(error: unknown): string {
		if (error instanceof z.ZodError) return error.issues.map((i: z.ZodIssue) => `  • ${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`).join("\n");
		return error instanceof Error ? error.message : String(error);
	}

	/** What a phase's failure states beside its message: the cause and the remedy of a refusal the error carries, which a caller reads as
	 *  data, or else the error's stack, apart from a refusal a domain states of a written term, which doesn't state one. */
	private static detailsOf(error: unknown): Record<string, unknown> {
		const { refused, remedy } = carriedRefusal(error);
		if (refused !== undefined && remedy !== undefined) return { refused, remedy };
		return error instanceof Refused ? {} : { stack: error instanceof Error ? error.stack : undefined };
	}

	/** The result of a phase that failed, whose error states each secret obscured, since a process reports it on its console. */
	private createFailureResult(stage: string, error: unknown): TExecutorResult {
		const secrets = this.world === undefined ? [] : this.world.shared.secretTexts();
		return {
			ok: false,
			// A phase that fails before the world is built fails before an actuality starts.
			actuality: this.world === undefined ? INITIAL_ACTUALITY : this.world.runtime.actuality.state.get(),
			shared: this.world?.shared,
			tag: this.world?.tag,
			failure: { stage, error: obscuredData({ message: PhaseRunner.formatError(error), details: PhaseRunner.detailsOf(error) }, secrets) },
			steppers: this.steppers,
			featureResults: [],
		};
	}
}
