/**
 * A waypoint's proof reads: a line that runs a step that changes something, alone or inside a combinator, is an
 * `impure-proof` finding that names the waypoint and the line, and a run whose waypoints state one doesn't start. A proof whose
 * lines each read passes the check.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { passWithDefaults, warmSteppers } from "@haibun/core/lib/test/lib.js";
import { providesWaypoints, LINT_FINDING } from "@haibun/core/lib/domains/goal-resolution.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";
import { impureProofLines, impureProofs, impureProofsRefusal } from "./proof-reads.js";
import { OPEN_DECLARATION } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TDeclaredLine } from "@haibun/core/lib/domains/source-link.js";
import type { TWorld } from "@haibun/core/lib/world.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper];

/** The source link of a line of a test's feature, which a package doesn't hold. */
const linkOf = ({ path, lineNumber }: TDeclaredLine) => ({ package: "@haibun/example", path, line: lineNumber, href: `https://example.org${path}#L${lineNumber}` });

/** The `impure-proof` findings of the waypoints actuality's steppers offer, each linked through `linkOf`. */
const impureOf = (world: TWorld) => {
	const steppers = world.runtime.steppers ?? [];
	return impureProofs(impureProofLines(steppers.filter(providesWaypoints)), linkOf);
};

beforeAll(() => warmSteppers(STEPPERS));

describe("a waypoint's proof", () => {
	const proofs = (...waypoints: string[]) => [`${FEATURE_HEADING.wayfare}: Proofs`, 'set left to "yes"', ...waypoints].join("\n");
	const READ = 'waypoint Read with variable left is "yes"';

	it("is a finding where a line, alone or inside a combinator, runs a step that isn't a read, so a run doesn't start", async () => {
		const result = await passWithDefaults(proofs(READ, 'waypoint Written with set left to "yes"', 'waypoint Mixed with all of variable left is "yes", set left to "no"'), STEPPERS);
		const steppers = result.world.runtime.steppers ?? [];
		const lines = impureProofLines(steppers.filter(providesWaypoints));
		const written = itemAt(lines, 0).rule.source;
		const declared = (lineNumber: number) => ({ do: OPEN_DECLARATION, source: linkOf({ path: written.path, lineNumber }) });
		expect(impureProofs(lines, linkOf)).toEqual([
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Written", line: 'set left to "yes"', remedy: declared(4) },
			{ kind: LINT_FINDING.IMPURE_PROOF, waypoint: "Mixed", line: 'set left to "no"', remedy: declared(5) },
		]);
		expect(
			impureProofs(lines, () => undefined).map(({ remedy }) => remedy),
			"a line a package doesn't hold doesn't link",
		).toEqual([null, null]);
		expect(impureProofsRefusal(lines, linkOf).remedy, "the refusal opens the first declaration").toEqual(declared(4));
		expect(result.ok).toBe(false);
		expect(result.failure?.error.message).toContain(impureProofsRefusal(lines, () => undefined).error);
	});

	it("follows an outcome a proof names into its own proof", async () => {
		const result = await passWithDefaults(proofs(READ, "waypoint Names with Read", 'waypoint Writes with set left to "no"', "waypoint Inherits with Writes"), STEPPERS);
		expect(impureOf(result.world).map(({ kind, waypoint, line }) => [kind, waypoint, line])).toEqual([
			[LINT_FINDING.IMPURE_PROOF, "Writes", 'set left to "no"'],
			[LINT_FINDING.IMPURE_PROOF, "Inherits", 'set left to "no"'],
		]);
	});

	it("leaves a line the loaded steppers don't resolve to the waypoint's use, which states the resolution's error", async () => {
		const result = await passWithDefaults(proofs(READ, "waypoint Elsewhere with frobnicate the widget"), STEPPERS);
		expect(impureOf(result.world)).toEqual([]);
	});

	it("reads a statement whose term holds a comma as one line", async () => {
		expect((await passWithDefaults(proofs(READ, 'waypoint Within with where variable left is "yes", variable left is "yes, still"'), STEPPERS)).ok).toBe(true);
	});

	it("reads an `on host` line where the statement it carries reads, and refuses one that carries a write, alone or inside a context it sends the host, naming the write", async () => {
		const result = await passWithDefaults(
			proofs(
				READ,
				'waypoint Remote with on host 51, variable left is "yes"',
				'waypoint Nested with on host 51, all of variable left is "yes", variable left is "yes"',
				'waypoint Remote write with on host 51, set left to "no"',
				'waypoint Remote context write with on host 51, at access "public", set left to "no"',
			),
			STEPPERS,
		);
		expect(impureOf(result.world).map(({ waypoint, line }) => [waypoint, line])).toEqual([
			["Remote write", 'set left to "no"'],
			["Remote context write", 'set left to "no"'],
		]);
	});

	it("refuses a list combinator that wraps a write, naming the write", async () => {
		const result = await passWithDefaults(proofs(READ, 'waypoint Counted with counting set left to "no"'), STEPPERS);
		expect(impureOf(result.world).map(({ waypoint, line }) => [waypoint, line])).toEqual([["Counted", 'set left to "no"']]);
	});

	it("passes where each line reads, so a run starts", async () => {
		expect((await passWithDefaults(proofs(READ), STEPPERS)).ok).toBe(true);
	});
});
