/**
 * The chain lint over an actuality's features and the waypoints they reach: a feature's status is read from its ended level, else from
 * its last trace, else it has no recorded verdict; a waypoint a feature uses without a wayfare or an establishing feature is unestablished;
 * a waypoint a feature states that no feature uses is unused; and each finding opens its declaration where a package holds its file.
 * A waypoint that takes parameters and whose proof reads none of them is a finding, as is one whose proof reads only variables that its own wayfare binds.
 */
import { describe, expect, it } from "vitest";
import { FEATURE_EVIDENCE, LINT_FINDING, type TFeatureEntry } from "../../domains/goal-resolution.js";
import { LEVEL_STATUS } from "../domains/level-status.js";
import { CAUSE, type TCause } from "../domains/feature-trace.js";
import { OPEN_DECLARATION } from "../../transport/domains/rpc-wire.js";
import type { TDeclaredLine } from "../../domains/source-link.js";
import type { TFeatureStep, TWaypointRule } from "../../steps/domains/stepper.js";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";
import { chainFindings, establishersOf, featureEntry, proofFindings, ruleDeclaration, usersOf } from "./chain-lint.js";
import { Resolver } from "../pipelines/resolver.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { getDefaultWorld } from "../../test/lib.js";
import { createSteppers, setStepperWorldsAndDomains } from "../../domains/util.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { LogicStepper } from "../../test/logic-stepper.js";
import { NO_TYPES } from "../../test/reached-types.js";

const linkOf = ({ path, lineNumber }: TDeclaredLine) => ({ package: "@haibun/example", path, line: lineNumber, href: `https://example.org${path}#L${lineNumber}` });
const unlinked = () => undefined;
const DECLARATION = linkOf({ path: "/features/a.feature.ts", lineNumber: 1 });
/** The relations the record of a feature's waypoints states: each outcome it uses, and each it establishes. */
const REACHED = { uses: ["Library", "Proved"], establishes: ["Proved"] };
const TRACE = { path: "/features/a.feature.ts", passed: false, source: undefined, sources: {}, used: {}, generated: {}, types: NO_TYPES, untested: undefined };
const CAUSE_SOURCE: TCause = { kind: CAUSE.source, of: "/features/a.feature.ts", was: "a", now: "b", age: 1 };
const AT = { path: "/features/a.feature.ts", name: "A" };

/** A parsed line whose step's contract states `actionType`, or none. */
const line = (text: string, actionType?: string) =>
	({ in: text, seqPath: [0, 1], action: { step: { contract: { actionType } } }, statements: new Map() }) as unknown as TFeatureStep;

/** A waypoint's rule with `outcome`, a wayfare where `wayfare` states its lines, stated at line `lineNumber` of `path`, in `scope` where
 *  a feature states it, proved by `proof`. */
const rule = (outcome: string, wayfare: string[], path: string, lineNumber: number, scope?: string, proof: TFeatureStep[] = [line("a read")]): TWaypointRule => ({
	outcome,
	description: outcome,
	pattern: outcome,
	proof,
	wayfare: wayfare.map((text) => line(text)),
	source: { path, lineNumber },
	library: scope === undefined ? "@haibun/example" : scope,
	...(scope === undefined ? {} : { scope }),
});

describe("a feature's entry", () => {
	it("reads its status from its ended level, else its trace, else states it has no recorded verdict", () => {
		const ended = featureEntry(AT, REACHED, { status: LEVEL_STATUS.completed, ended: true }, TRACE, CAUSE_SOURCE, DECLARATION);
		expect(ended).toEqual({
			...AT,
			uses: REACHED.uses,
			establishes: REACHED.establishes,
			cause: CAUSE_SOURCE,
			declaration: DECLARATION,
			status: LEVEL_STATUS.completed,
			evidence: FEATURE_EVIDENCE.actuality,
		});
		expect(featureEntry(AT, REACHED, { status: LEVEL_STATUS.running, ended: false }, TRACE, CAUSE_SOURCE, DECLARATION)).toMatchObject({
			status: LEVEL_STATUS.failed,
			evidence: FEATURE_EVIDENCE.trace,
		});
		expect(featureEntry(AT, REACHED, { status: LEVEL_STATUS.running, ended: false }, undefined, null, null)).toMatchObject({
			status: LEVEL_STATUS.running,
			evidence: FEATURE_EVIDENCE.none,
		});
		expect(featureEntry(AT, REACHED, undefined, undefined, null, null)).toMatchObject({ status: LEVEL_STATUS.pending, evidence: FEATURE_EVIDENCE.none, declaration: null });
	});
});

describe("the chain lint", () => {
	const feature = (path: string, uses: string[], establishes: string[], evidence: TFeatureEntry["evidence"]): TFeatureEntry => ({
		path,
		name: path,
		status: evidence === FEATURE_EVIDENCE.none ? LEVEL_STATUS.pending : LEVEL_STATUS.completed,
		evidence,
		cause: null,
		uses,
		establishes,
		declaration: linkOf({ path, lineNumber: 1 }),
	});
	const features = [
		feature("/features/a.feature.ts", ["Library", "Responds", "Stated", "Reached"], [], FEATURE_EVIDENCE.trace),
		feature("/features/b.feature.ts", [], ["Reached"], FEATURE_EVIDENCE.none),
	];
	const rules = [
		rule("Library", [], "/waypoints/backgrounds/library.feature.ts", 2),
		rule("Responds", [], "/waypoints/backgrounds/library.feature.ts", 6, undefined, [line("the service responds", OUTSIDE_ACTION.check)]),
		rule("Ensured", ["make it"], "/waypoints/backgrounds/library.feature.ts", 4),
		rule("Stated", ["make it"], "/features/a.feature.ts", 6, "/features/a.feature.ts"),
		rule("Reached", [], "/features/b.feature.ts", 3, "/features/b.feature.ts"),
		rule("Idle", [], "/features/b.feature.ts", 8, "/features/b.feature.ts"),
	];

	it("states the features that use and establish a waypoint", () => {
		expect(usersOf(features, "Reached")).toEqual(["/features/a.feature.ts"]);
		expect(establishersOf(features, "Reached")).toEqual(["/features/b.feature.ts"]);
	});

	it("finds an unestablished waypoint, an unused waypoint a feature states, and a feature without a recorded verdict, each opening its declaration", () => {
		const declared = (path: string, lineNumber: number) => ({ do: OPEN_DECLARATION, source: linkOf({ path, lineNumber }) });
		expect(
			chainFindings(features, rules, linkOf),
			"a library's unused waypoint serves other configs, a wayfare establishes its waypoint, and the environment one whose proof checks it",
		).toEqual([
			{ kind: LINT_FINDING.UNESTABLISHED_WAYPOINT, waypoint: "Library", usedBy: ["/features/a.feature.ts"], remedy: declared("/waypoints/backgrounds/library.feature.ts", 2) },
			{ kind: LINT_FINDING.UNUSED_WAYPOINT, waypoint: "Idle", remedy: declared("/features/b.feature.ts", 8) },
			{ kind: LINT_FINDING.FEATURE_WITHOUT_EVIDENCE, feature: "/features/b.feature.ts", remedy: declared("/features/b.feature.ts", 1) },
		]);
	});

	it("states a null remedy where a package doesn't hold a declaration's file, or a rule doesn't state its line", () => {
		expect(ruleDeclaration(rule("Idle", [], "/features/b.feature.ts", 8), unlinked)).toBeNull();
		expect(ruleDeclaration({ ...rule("Saved", ["make it"], "a saved waypoint", 1), source: { path: "a saved waypoint" } }, linkOf)).toBeNull();
	});
});

describe("what a waypoint's proof reads", () => {
	const LIBRARY = "/backgrounds/library.feature";
	/** The findings of the proofs of the waypoints that `wayfares` state, each a wayfare's lines and then its waypoints, as `[kind, waypoint, names]`. */
	async function found(...wayfares: string[][]) {
		const world = getDefaultWorld();
		world.runtime.backgrounds = [];
		const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		await setStepperWorldsAndDomains(steppers, world);
		const content = wayfares.flatMap((lines, at) => [`${FEATURE_HEADING.wayfare}: Library ${at}`, ...lines]).join("\n");
		new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures([{ path: LIBRARY, content }]));
		const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
		return proofFindings(wayfare.waypointRules(), linkOf).map((finding) => [finding.kind, finding.waypoint, "parameters" in finding ? finding.parameters : finding.bound]);
	}

	it("finds a waypoint that takes parameters and whose proof reads none of them, with its parameters", async () => {
		expect(
			await found([
				'given spoken as "yes"',
				'waypoint Said {text} in {voice} with variable spoken is "yes"',
				'waypoint Named {text} with variable spoken is "{text}"',
				"waypoint Bare {text} with variable text exists",
				'waypoint Within {text} with not that variable spoken is "{text}"',
				'waypoint Quoted {name} with variable spoken is "name"',
				"waypoint Through {text} with Named {text}",
				'waypoint Plain with variable door is "open"',
				"waypoint Run for {text}",
			]),
			"a proof reads a parameter in braces, as a name, inside a statement it holds, or as an argument of an outcome it names; a quoted text isn't a name, and a waypoint without a proof isn't judged",
		).toEqual([
			[LINT_FINDING.UNREAD_PARAMETERS, "Said {text} in {voice}", ["text", "voice"]],
			[LINT_FINDING.UNREAD_PARAMETERS, "Quoted {name}", ["name"]],
		]);
	});

	it("finds a waypoint whose proof reads only variables that its own wayfare binds, with those variables", async () => {
		expect(
			await found(
				[
					'given saved as "yes"',
					'given heard as "yes"',
					'waypoint Kept with variable saved is "yes" and variable heard.name exists',
					'waypoint Kept as {name} with variable saved is "{name}"',
				],
				[
					'given made as "yes"',
					'waypoint Held with variable door is "open"',
					"waypoint Shared with variable made exists and variable door exists",
					"waypoint Other with variable saved exists",
				],
			),
			"a proof that reads a parameter, or a variable its wayfare doesn't bind, can hold before the wayfare has run",
		).toEqual([[LINT_FINDING.OWN_WAYFARE_PROOF, "Kept", ["saved", "heard"]]]);
	});

	it("opens the waypoint's declaration", () => {
		const stated = { ...rule("Said {text}", [], "/waypoints/backgrounds/library.feature.ts", 2), pattern: "Said {text}" };
		expect(proofFindings([{ ...stated, proof: [] }], linkOf), "a waypoint that doesn't state a proof isn't judged").toEqual([]);
		expect(proofFindings([stated], linkOf)).toEqual([
			{
				kind: LINT_FINDING.UNREAD_PARAMETERS,
				waypoint: "Said {text}",
				parameters: ["text"],
				remedy: { do: OPEN_DECLARATION, source: linkOf({ path: "/waypoints/backgrounds/library.feature.ts", lineNumber: 2 }) },
			},
		]);
	});
});
