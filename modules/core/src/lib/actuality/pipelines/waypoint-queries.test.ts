/**
 * A waypoint as a standing query: a waypoint whose one proof line the read rule accepts registers that line's statement, a waypoint whose
 * proof isn't a read states the read rule's typed cause, and so does a waypoint that takes arguments or states no proof. A
 * registration of the statement the store holds already writes nothing, and the entries read each waypoint's standing query by its name,
 * with the verdict of its last evaluation, and not a standing query `watch` registered under the waypoint's outcome.
 */
import { describe, expect, it } from "vitest";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { readerAt, runInCall } from "../../domains/capability-context.js";
import { Resolver } from "./resolver.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { getDefaultWorld } from "../../test/lib.js";
import { createSteppers, setStepperWorldsAndDomains } from "../../domains/util.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { UNREAD_ISSUE } from "../../steps/derivations/read-statement.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { INVALIDATION_DOMAINS, STANDING_QUERY_LABEL } from "../../records/domains/invalidation.js";
import { readUpTo } from "../../records/pipelines/record-reads.js";
import { itemAt } from "../../domains/item-at.js";
import { VERDICT } from "../../domains/protocol.js";
import { curieOf, NODE_KEY } from "../../records/domains/unit.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { declaredStatementsOf, registerWaypointQuery, UNWATCHED_ISSUE, watchedQueries, waypointQueries, waypointQuery } from "./waypoint-queries.js";
import { EARL_OUTCOME, earlDomainDefinitions, waypointTestCase } from "../../domains/earl.js";
import { seqPathDomainDefinition } from "../domains/seq-path.js";
import { stalenessTick, type TStalenessPorts } from "../../records/pipelines/staleness.js";
import { outcomeStated } from "../../records/pipelines/corrections.js";
import { registeredQuery, registeredWaypointQuery, waypointQueryIdOf } from "../../records/derivations/dependencies.js";
import { Access, AccessQuery } from "../../domains/access-levels.js";

const AT = new Date("2026-12-06T00:00:00.000Z");
const LIBRARY = [
	`${FEATURE_HEADING.wayfare}: Library`,
	'set door to "open"',
	'waypoint The door is open with variable door is "open"',
	'waypoint The door is painted with set colour to "red"',
	"waypoint The {room} is lit with variable lit is set",
	"waypoint Nothing proves it",
].join("\n");

/** The world, the steppers and the rules of the library, resolved. */
async function library() {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
	await setStepperWorldsAndDomains(steppers, world);
	await new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "/backgrounds/library.feature", content: LIBRARY }]));
	const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
	const rule = (outcome: string) =>
		itemAt(
			wayfare.waypointRules().filter((one) => one.outcome === outcome),
			0,
		);
	return { world, steppers, rule };
}

describe("a waypoint as a standing query", () => {
	it("registers the statement of a proof that reads, and states the typed cause of one that writes, takes arguments or states no proof", async () => {
		const { world, steppers, rule } = await library();
		expect(waypointQuery(world, steppers, rule("The door is open"))).toMatchObject({ statement: { line: 'variable door is "open"' } });
		expect(waypointQuery(world, steppers, rule("The door is painted"))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, issue: UNREAD_ISSUE.notRead } });
		expect(waypointQuery(world, steppers, rule("The {room} is lit"))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNWATCHED_ISSUE.takesArguments } });
		expect(waypointQuery(world, steppers, rule("Nothing proves it"))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNREAD_ISSUE.unproved } });
	});

	it("doesn't read a standing query that watch registered under a waypoint's outcome as the waypoint's", async () => {
		const { world, steppers, rule } = await library();
		const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
		const query = waypointQuery(world, steppers, rule("The door is open"));
		if ("refused" in query) throw new Error("the door's proof reads");
		await runEngineWrite(() => store.merge(registeredQuery("The door is open", query.statement, Access.private, "did:key:subscriber", AT)));
		expect(await waypointQueries(store, ["The door is open"])).toEqual(new Map());
		const watched = registeredQuery("The door is open", query.statement, Access.private, "did:key:subscriber", AT);
		expect(await watchedQueries(store), "and reads it as a watched statement, by its own record and the name it is watched as").toEqual([
			{ address: { persistedAs: STANDING_QUERY_LABEL, id: watched.id }, name: "The door is open", statement: query.statement, evaluatedBy: null, verdict: null },
		]);
		await runEngineWrite(() => store.merge(registeredWaypointQuery("The door is open", query.statement, Access.private, AT)));
		expect(
			(await watchedQueries(store)).map(({ address }) => address.id),
			"a waypoint's standing query isn't a watched statement",
		).toEqual([watched.id]);
	});

	it("writes a registration once for one statement, and reads each waypoint's standing query by its name", async () => {
		const { world, steppers, rule } = await library();
		const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
		const query = waypointQuery(world, steppers, rule("The door is open"));
		if ("refused" in query) throw new Error("the door's proof reads");
		const registered = { outcome: "The door is open", statement: query.statement, sourcePath: "suite/features/door.feature" };
		await registerWaypointQuery(store, registered, AT);
		const [held] = await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10);
		expect(held?.id, "the registration is under the id the waypoint's outcome derives").toBe(waypointQueryIdOf("The door is open", Access.private));
		expect(held?.sourcePath, "with the path of the file that declares the waypoint").toBe(registered.sourcePath);
		await registerWaypointQuery(store, registered, new Date(AT.getTime() + 1_000));
		expect(await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10), "the second registration writes nothing").toEqual([held]);
		const queries = await waypointQueries(store, ["The door is open", "The door is painted"]);
		expect([...queries.keys()]).toEqual(["The door is open"]);
		expect(queries.get("The door is open")).toEqual({ address: { persistedAs: STANDING_QUERY_LABEL, id: held?.id }, statement: query.statement, evaluatedBy: null, verdict: null });
		await runEngineWrite(() =>
			store.merge({ accessLevel: Access.private, [NODE_KEY.type]: STANDING_QUERY_LABEL, id: held?.id, verdict: VERDICT.refuted, cause: "the door is shut", readKeys: [] }),
		);
		const evaluated = (await waypointQueries(store, ["The door is open"])).get("The door is open");
		expect(evaluated?.verdict, "the verdict of its last evaluation, with its cause").toEqual({ verdict: VERDICT.refuted, cause: "the door is shut" });
	});

	it("reads a waypoint registered at two levels by its query at the narrowest level the call reads", async () => {
		const { world, steppers, rule } = await library();
		const query = waypointQuery(world, steppers, rule("The door is open"));
		if ("refused" in query) throw new Error("the door's proof reads");
		const levels = [Access.private, Access.public];
		for (const written of [levels, [...levels].reverse()]) {
			const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
			for (const level of written) await runEngineWrite(() => store.merge(registeredWaypointQuery("The door is open", query.statement, level, AT)));
			const read = async () => (await waypointQueries(store, ["The door is open"])).get("The door is open")?.address.id;
			expect(await read()).toBe(waypointQueryIdOf("The door is open", Access.private));
			expect(await runInCall(readerAt(Access.public), read), "a public reader reads the public one").toBe(waypointQueryIdOf("The door is open", Access.public));
		}
	});

	it("states the statement of a feature's waypoint as declared while another feature is in scope, so its standing query's evaluation asserts it", async () => {
		const world = getDefaultWorld();
		world.runtime.backgrounds = [];
		const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
		await setStepperWorldsAndDomains(steppers, world);
		const window = [`${FEATURE_HEADING.wayfare}: Window`, 'set window to "open"', 'waypoint The window is open with variable window is "open"'].join("\n");
		await new Resolver(steppers, []).resolveStepsFromFeatures(
			asExpandedFeatures([
				{ path: "/features/window.feature", content: window },
				{ path: "/features/door.feature", content: 'set door to "shut"' },
			]),
		);
		const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
		wayfare.startFeatureResolution("/features/door.feature");
		expect(
			wayfare.waypointRules().map(({ outcome }) => outcome),
			"the window's rule isn't in the door's scope",
		).not.toContain("The window is open");
		const declared = declaredStatementsOf(world, steppers, wayfare.declaredWaypointRules("The window is open"));
		expect(declared.map(({ line }) => line)).toEqual(['variable window is "open"']);
		const store = storeOfDomains([...INVALIDATION_DOMAINS, ...earlDomainDefinitions, seqPathDomainDefinition], OPEN_TEST_LEVELS);
		const level = Access.public;
		await runEngineWrite(() => store.merge(registeredWaypointQuery("The window is open", itemAt(declared, 0), level, AT)));
		const ports: TStalenessPorts = {
			store,
			domains: world.domains,
			now: () => AT,
			atLevel: (_level, work) => work(),
			asInstance: (read) => read(),
			evaluate: () => Promise.resolve({ verdict: VERDICT.proved, readKeys: [], step: "1790000000000-1.1.1" }),
			declaredStatements: (outcome) => declaredStatementsOf(world, steppers, wayfare.declaredWaypointRules(outcome)),
			redispatch: () => Promise.reject(new Error("the test dispatches no step cell")),
		};
		await stalenessTick(ports, { now: () => AT, signal: new AbortController().signal, startsRoundsUntil: new Date(AT.getTime() + 60_000) });
		const subject = curieOf({ label: STANDING_QUERY_LABEL, id: waypointQueryIdOf("The window is open", level) });
		expect(await outcomeStated(store, subject, waypointTestCase("The window is open").id, EARL_OUTCOME.passed)).toEqual({ verdict: VERDICT.proved, stated: [EARL_OUTCOME.passed] });
	});
});
