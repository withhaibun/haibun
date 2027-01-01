/**
 * Proves what a deployment requires and states each verdict as an EARL assertion of the requirement's waypoint. A waypoint without a wayfare is a state to observe, so it is proved again at an
 * interval. One with a wayfare is brought about by running it, such as a backup, so its verdict is stated each time it is applied and its age is the age of what the wayfare made.
 */
import { AccessQuery } from "../../domains/access-levels.js";
import { runAsInstance } from "../../domains/capability-context.js";
import { EARL_LABEL, waypointAssertions, waypointTest } from "../../domains/earl.js";
import { VERDICT } from "../../domains/protocol.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { DEPLOYMENT_ASSERTOR, DEPLOYMENT_LEVEL, DEPLOYMENT_REQUIREMENT_LABEL, DeploymentRequirementRecord } from "../../records/domains/deployment-requirement.js";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { curieOf, NODE_KEY, referenceTo } from "../../records/domains/unit.js";
import { sharedTestCaseLevel, writeEachEarlAssertions } from "../../records/pipelines/earl-assertions.js";
import { readUpTo } from "../../records/pipelines/record-reads.js";
import { mergeAll } from "../../records/pipelines/write-many.js";
import { LinkRelations } from "../../domains/resources.js";
import type { TWaypointRule } from "../../steps/domains/stepper.js";
import type { TWorld } from "../domains/world.js";
import { recordTime, timeAfter } from "../domains/record-time.js";
import type { TWaypointVerdict } from "./prove-waypoint.js";

/** How often a requirement that is observed is proved: a stopped part is stated within about this time. */
export const DEPLOYMENT_TICK_MS = 60_000;

/** A verdict of a requirement's waypoint, when it was reached, the activity that reached it and the name of its proof. */
type TReached = { readonly verdict: TWaypointVerdict; readonly at: string; readonly step: string; readonly proof: string };
/** A requirement declared in this actuality, with the last verdict the store holds of it and those the store hasn't taken yet. */
type TRequired = { readonly rule: TWaypointRule; readonly validFor: string; asserted?: TReached; readonly unwritten: TReached[] };

const causeOf = (verdict: TWaypointVerdict): string | undefined => (verdict.verdict === VERDICT.proved ? undefined : verdict.cause);

/** What the deployment of one actuality requires. */
export class DeploymentRequirements {
	readonly #required = new Map<string, TRequired>();

	constructor(private readonly world: () => TWorld) {}

	/** Removes each requirement an earlier start stated, since the lines of this one state what it requires now. The verdicts stay, as assertions of the waypoints. */
	async clear(): Promise<void> {
		this.#required.clear();
		const store = this.world().shared.getStore();
		const held = await readUpTo(store, { label: DEPLOYMENT_REQUIREMENT_LABEL, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS);
		for (const { id } of held) await runEngineWrite(() => store.remove({ label: DEPLOYMENT_REQUIREMENT_LABEL, id: String(id) }));
	}

	/** States that the deployment requires the waypoint of `rule`, whose evidence is valid for `validFor`, and the test case it conforms to, so a requirement that nothing has shown names its test. */
	async declare(rule: TWaypointRule, validFor: string): Promise<void> {
		const { outcome, description } = rule;
		const world = this.world();
		const generatedAtTime = recordTime(world);
		const testCase = { [NODE_KEY.type]: EARL_LABEL.testCase, ...waypointTest(outcome), accessLevel: await this.#testCaseLevel(outcome), generatedAtTime };
		const record = DeploymentRequirementRecord.schema.parse({ id: outcome, description, validFor, accessLevel: DEPLOYMENT_LEVEL, generatedAtTime });
		const requirement = { [NODE_KEY.type]: DEPLOYMENT_REQUIREMENT_LABEL, ...record, [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, testCase.id) };
		await runEngineWrite(() => mergeAll(world.shared.getStore(), [testCase, requirement]));
		this.#required.set(outcome, { rule, validFor, unwritten: [] });
	}

	// X-DECISION: a proof each minute that finds the same again writes nothing until half the time its evidence is valid has passed, so a requirement stays current while its store keeps two
	// assertions for each such time and not one for each minute. A changed verdict is written as it is found.
	/** States that the waypoint `outcome` was found `verdict` by `step`, in the proof `proof`. A verdict the store doesn't take is held, and written with the time it was reached once the store
	 *  takes writes again, so a stop of the store is stated after it. A verdict of a waypoint the deployment doesn't require isn't kept. */
	async found(outcome: string, verdict: TWaypointVerdict, { step, proof }: Pick<TReached, "step" | "proof">): Promise<void> {
		const required = this.#required.get(outcome);
		if (required === undefined) return;
		const reached = { verdict, at: recordTime(this.world()), step, proof };
		const last = required.unwritten.at(-1) ?? required.asserted;
		if (last === undefined || this.#changed(last, reached, required.validFor)) required.unwritten.push(reached);
		for (const next of [...required.unwritten]) {
			await this.#assert(outcome, next);
			required.unwritten.shift();
			required.asserted = next;
		}
	}

	/** Whether `reached` states something `last` doesn't, or `last` has passed half the time it is valid for. */
	#changed(last: TReached, reached: TReached, validFor: string): boolean {
		const since = Date.parse(last.at);
		const halfway = since + ((timeAfter(since, validFor) ?? since) - since) / 2;
		return last.verdict.verdict !== reached.verdict.verdict || causeOf(last.verdict) !== causeOf(reached.verdict) || Date.parse(reached.at) >= halfway;
	}

	#testCaseLevel(outcome: string) {
		return sharedTestCaseLevel(this.world().shared.getStore(), { label: EARL_LABEL.testCase, id: waypointTest(outcome).id }, DEPLOYMENT_LEVEL);
	}

	async #assert(outcome: string, { verdict, at, step, proof }: TReached): Promise<void> {
		const store = this.world().shared.getStore();
		const testCaseLevel = await this.#testCaseLevel(outcome);
		const subject = { id: curieOf({ label: DEPLOYMENT_REQUIREMENT_LABEL, id: outcome }) };
		const stated = { step, outcome, verdict: verdict.verdict, info: causeOf(verdict) ?? outcome, used: [], accessLevel: DEPLOYMENT_LEVEL, testCaseLevel };
		await runAsInstance(() => writeEachEarlAssertions(store, [waypointAssertions(DEPLOYMENT_ASSERTOR, subject, stated)], at, proof));
	}
}
