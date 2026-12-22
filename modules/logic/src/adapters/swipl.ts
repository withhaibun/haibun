/**
 * The logic engine's adapter: one SWI-Prolog runtime through swipl-wasm 8.2.3, which consults the engine's program once.
 * The runtime starts with autoload off, so a library the program calls without importing it fails at consult. Each query
 * runs until the proof completes or reaches an effect, without awaiting, so the proofs of several callers interleave at each
 * effect.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import SWIPL from "swipl-wasm";
import * as z from "zod";
import { DIFFERENT_BUILDS, ProofExportSchema, ProofStateSchema } from "../domains/logic.js";
import type { TLogicEngine } from "../ports.js";
import { N3_BUILTINS_SOURCE } from "../domains/reasoning.js";

/** The program's file in the runtime's file system, and the file of the N3 built-ins that translated clauses call. */
const [PROGRAM, N3_BUILTINS] = ["haibun.pl", "n3-builtins.pl"];
/** The program's source, which the package exports from its source folder, since the TypeScript build copies only TypeScript. */
const PROGRAM_SOURCE = "@haibun/logic/haibun.pl";
/** The libraries translated clauses read. A recursive predicate's `table/1` is built into the runtime, which warns of its library as
 *  deprecated where a program loads it. */
const TRANSLATED_LIBRARIES = ["lists"];

type TRuntime = Awaited<ReturnType<typeof SWIPL>>;

const PrologAnswerSchema = z.record(z.string(), z.unknown()).nullable();

/** The phrase of a goal that fails in the step program, which the refusal of the goal states with its cause. */
export const STEP_PROGRAM_FAILED = "failed in the step program";

/** Runs a goal once and returns its bindings. Throws with the goal and the runtime's result where the goal doesn't succeed. */
function once(runtime: TRuntime, goal: string, input?: Record<string, unknown>): Record<string, unknown> {
	const answer = PrologAnswerSchema.parse(runtime.prolog.query(goal, input).once());
	if (answer === null || answer.success !== true) {
		const cause = answer?.error;
		const error = cause === undefined ? "" : `: ${typeof cause === "string" ? cause : JSON.stringify(cause)}`;
		throw new Error(`The query \`${goal}\` ${STEP_PROGRAM_FAILED}${error}. ${DIFFERENT_BUILDS}`);
	}
	return answer;
}

/** Starts a runtime and consults the engine's program in it. */
export async function startSwipl(): Promise<TLogicEngine> {
	const runtime = await SWIPL({ arguments: ["-q"] });
	once(runtime, "set_prolog_flag(autoload, false)");
	const resolve = createRequire(import.meta.url).resolve;
	runtime.FS.writeFile(PROGRAM, readFileSync(resolve(PROGRAM_SOURCE), "utf8"));
	once(runtime, `consult('${PROGRAM}')`);
	for (const library of TRANSLATED_LIBRARIES) once(runtime, `use_module(library(${library}))`);
	runtime.FS.writeFile(N3_BUILTINS, readFileSync(resolve(N3_BUILTINS_SOURCE), "utf8"));
	once(runtime, `consult('${N3_BUILTINS}')`);
	/** The facts each module of translated clauses holds, as the array that stated them. */
	const holding = new Map<string, readonly string[]>();
	return {
		prove: (top, term) => ProofStateSchema.parse(once(runtime, "haibun:prove(Top, Term, Outcome)", { Top: top, Term: term }).Outcome),
		resume: (top, outcome) => ProofStateSchema.parse(once(runtime, "haibun:resume(Top, Outcome, Next)", { Top: top, Outcome: outcome }).Next),
		forget: (top) => {
			once(runtime, "haibun:forget(Top)", { Top: top });
		},
		exported: (top) => ProofExportSchema.parse(once(runtime, "haibun:n3_export(Top, Export)", { Top: top }).Export),
		load: ({ module, clauses }) => {
			runtime.FS.writeFile(`${module}.pl`, clauses);
			once(runtime, `consult('${module}.pl')`);
		},
		select: (module, facts, held) => {
			if (holding.get(module) !== held) {
				once(runtime, `atom_string(M, Module), n3_builtins:n3_hold(M, [${held.join(", ")}])`, { Module: module });
				holding.set(module, held);
			}
			return String(once(runtime, `atom_string(M, Module), n3_builtins:n3_check(M, [${facts.join(", ")}], Text)`, { Module: module }).Text);
		},
	};
}
