/**
 * A waypoint as a standing query: a waypoint whose one proof line the read rule accepts registers that line's statement, a waypoint whose
 * proof isn't a read states the read rule's typed cause, and so does a waypoint that takes arguments or states no proof. A
 * registration of the statement the store holds already writes nothing, and the entries read each waypoint's standing query by its name,
 * with the verdict of its last evaluation, and not a standing query `watch` registered under the waypoint's outcome.
 */
import { describe, expect, it } from "vitest";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { readAction } from "../../domains/actions.js";
import { callerAt, readerAt, runInCall } from "../../domains/capability-context.js";
import { Resolver } from "./resolver.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { registerDomains } from "../../domains/domains.js";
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
import { UNWATCHED_ISSUE, watchedQueries, WaypointQueries } from "./waypoint-queries.js";
import { EARL_OUTCOME, earlDomainDefinitions, waypointTestCase } from "../../domains/earl.js";
import { seqPathDomainDefinition } from "../domains/seq-path.js";
import { stalenessTick, type TStalenessPorts } from "../../records/pipelines/staleness.js";
import { outcomeStated } from "../../records/pipelines/corrections.js";
import { registeredQuery, registeredWaypointQuery, waypointQueryIdOf } from "../../records/derivations/dependencies.js";
import { Access, AccessQuery } from "../../domains/access-levels.js";
import { NOTE_LABEL } from "../../domains/resources.js";

const AT = new Date("2026-12-06T00:00:00.000Z");
const LIBRARY = [
	`${FEATURE_HEADING.wayfare}: Library`,
	'given door as "open"',
	'waypoint The door is open with variable door is "open"',
	'waypoint The door is painted with given colour as "red"',
	"waypoint The {room} is lit with variable lit is set",
	"waypoint Nothing proves it",
].join("\n");

/** The world, the steppers and the rules of the library, resolved. */
async function library() {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
	await setStepperWorldsAndDomains(steppers, world);
	registerDomains(world, [INVALIDATION_DOMAINS]);
	new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "/backgrounds/library.feature", content: LIBRARY }]));
	const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
	const queries = new WaypointQueries(world, steppers);
	const rule = (outcome: string) =>
		itemAt(
			wayfare.waypointRules().filter((one) => one.outcome === outcome),
			0,
		);
	const store = world.shared.getStore();
	/** The standing query the waypoint of `outcome` is registered as, as a view reads it. */
	const registeredAs = async (outcome: string) => itemAt(await queries.standing([rule(outcome)]), 0).registered;
	return { world, queries, rule, store, registeredAs };
}

describe("a waypoint as a standing query", () => {
	it("registers the statement of a proof that reads, and states the typed cause of one that writes, takes arguments or states no proof", async () => {
		const { queries, rule } = await library();
		expect(queries.queryOf(rule("The door is open"))).toMatchObject({ statement: { line: 'variable door is "open"' } });
		expect(queries.queryOf(rule("The door is painted"))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, issue: UNREAD_ISSUE.notRead } });
		expect(queries.queryOf(rule("The {room} is lit"))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNWATCHED_ISSUE.takesArguments } });
		expect(queries.queryOf(rule("Nothing proves it"))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNREAD_ISSUE.unproved } });
	});

	it("doesn't read a standing query that watch registered under a waypoint's outcome as the waypoint's", async () => {
		const { queries, rule, store, registeredAs } = await library();
		const statement = itemAt(queries.statementsOf([rule("The door is open")]), 0);
		await runEngineWrite(() => store.merge(registeredQuery("The door is open", statement, Access.confidential, "did:key:subscriber", AT)));
		expect(await registeredAs("The door is open")).toBeNull();
		const watched = registeredQuery("The door is open", statement, Access.confidential, "did:key:subscriber", AT);
		expect(await watchedQueries(store), "and reads it as a watched statement, by its own record and the name it is watched as").toEqual([
			{ address: { persistedAs: STANDING_QUERY_LABEL, id: watched.id }, name: "The door is open", statement, evaluatedBy: null, verdict: null },
		]);
		await runEngineWrite(() => store.merge(registeredWaypointQuery("The door is open", statement, Access.confidential, AT)));
		expect(
			(await watchedQueries(store)).map(({ address }) => address.id),
			"a waypoint's standing query isn't a watched statement",
		).toEqual([watched.id]);
	});

	it("writes a registration once for one statement, and reads each waypoint's standing query by its name", async () => {
		const { world, queries, rule, store, registeredAs } = await library();
		const undeclared = () => undefined;
		world.runtime.declaredSources = {
			step: undeclared,
			domain: undeclared,
			line: undeclared,
			linkOf: undeclared,
			read: undeclared,
			path: () => "suite/backgrounds/library.feature",
		};
		const stored = () => readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10);
		await queries.register(rule("The door is open"));
		const [held] = await stored();
		expect(held?.id, "the registration is under the id the waypoint's outcome derives").toBe(waypointQueryIdOf("The door is open", Access.confidential));
		expect(held?.sourcePath, "with the path of the file that declares the waypoint").toBe("suite/backgrounds/library.feature");
		world.clock = { ...world.clock, now: () => AT.getTime() };
		await queries.register(rule("The door is open"));
		await queries.register(rule("The door is painted"));
		expect(await stored(), "a second registration, and one of a proof that isn't a read, write nothing").toEqual([held]);
		expect(await queries.standing([rule("The door is open"), rule("The door is painted")])).toMatchObject([
			{ rule: { outcome: "The door is open" }, registered: { address: { persistedAs: STANDING_QUERY_LABEL, id: held?.id }, evaluatedBy: null, verdict: null }, refused: null },
			{ rule: { outcome: "The door is painted" }, registered: null, refused: { cause: REFUSAL_CAUSE.invalid, issue: UNREAD_ISSUE.notRead } },
		]);
		await runEngineWrite(() =>
			store.merge({ accessLevel: Access.confidential, [NODE_KEY.type]: STANDING_QUERY_LABEL, id: held?.id, verdict: VERDICT.refuted, cause: "the door is shut", readKeys: [] }),
		);
		expect((await registeredAs("The door is open"))?.verdict, "the verdict of its last evaluation, with its cause").toEqual({
			verdict: VERDICT.refuted,
			cause: "the door is shut",
		});
	});

	it("registers an unrestricted standing query for a call that names the confidential records it reads, since its evaluation reads each record at its level", async () => {
		const { queries, rule, store } = await library();
		const caller = callerAt({ held: [readAction(Access.confidential)], principal: undefined, records: [{ label: NOTE_LABEL, id: "a-note" }] });
		await runInCall(caller, () => queries.register(rule("The door is open")));
		const stored = await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10);
		expect(stored).toMatchObject([{ id: waypointQueryIdOf("The door is open", Access.unrestricted), accessLevel: Access.unrestricted }]);
	});

	it("reads a waypoint registered at two levels by its query at the narrowest level the call reads", async () => {
		const levels = [Access.confidential, Access.unrestricted];
		for (const written of [levels, [...levels].reverse()]) {
			const { queries, rule, store, registeredAs } = await library();
			const statement = itemAt(queries.statementsOf([rule("The door is open")]), 0);
			for (const level of written) await runEngineWrite(() => store.merge(registeredWaypointQuery("The door is open", statement, level, AT)));
			const read = async () => (await registeredAs("The door is open"))?.address.id;
			expect(await read()).toBe(waypointQueryIdOf("The door is open", Access.confidential));
			expect(await runInCall(readerAt(Access.unrestricted), read), "an unrestricted reader reads the unrestricted one").toBe(
				waypointQueryIdOf("The door is open", Access.unrestricted),
			);
		}
	});

	it("states the statement of a feature's waypoint as declared while another feature is in scope, so its standing query's evaluation asserts it", async () => {
		const world = getDefaultWorld();
		world.runtime.backgrounds = [];
		const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
		await setStepperWorldsAndDomains(steppers, world);
		const window = [`${FEATURE_HEADING.wayfare}: Window`, 'given window as "open"', 'waypoint The window is open with variable window is "open"'].join("\n");
		new Resolver(steppers, []).resolveStepsFromFeatures(
			asExpandedFeatures([
				{ path: "/features/window.feature", content: window },
				{ path: "/features/door.feature", content: 'given door as "shut"' },
			]),
		);
		const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
		wayfare.startFeatureResolution("/features/door.feature");
		expect(
			wayfare.waypointRules().map(({ outcome }) => outcome),
			"the window's rule isn't in the door's scope",
		).not.toContain("The window is open");
		const queries = new WaypointQueries(world, steppers);
		const declared = queries.statementsOf(wayfare.declaredWaypointRules("The window is open"));
		expect(declared.map(({ line }) => line)).toEqual(['variable window is "open"']);
		const store = storeOfDomains([...INVALIDATION_DOMAINS, ...earlDomainDefinitions, seqPathDomainDefinition], OPEN_TEST_LEVELS);
		const level = Access.unrestricted;
		await runEngineWrite(() => store.merge(registeredWaypointQuery("The window is open", itemAt(declared, 0), level, AT)));
		const ports: TStalenessPorts = {
			store,
			domains: world.domains,
			now: () => AT,
			atLevel: (_level, work) => work(),
			asInstance: (read) => read(),
			evaluate: () => Promise.resolve({ verdict: VERDICT.proved, readKeys: [], step: "1790000000000-1.1.1" }),
			declaredStatements: (outcome) => queries.statementsOf(wayfare.declaredWaypointRules(outcome)),
			redispatch: () => Promise.reject(new Error("the test dispatches no step cell")),
		};
		await stalenessTick(ports, { now: () => AT, signal: new AbortController().signal, startsRoundsUntil: new Date(AT.getTime() + 60_000) });
		const subject = curieOf({ label: STANDING_QUERY_LABEL, id: waypointQueryIdOf("The window is open", level) });
		expect(await outcomeStated(store, subject, waypointTestCase("The window is open").id, EARL_OUTCOME.passed)).toEqual({ verdict: VERDICT.proved, stated: [EARL_OUTCOME.passed] });
	});
});
