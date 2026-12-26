/**
 * The conformance of the reads of records: each registered read that states the level of the records it reads is called as a caller confined to one audience, before and after the store holds a
 * private record that isn't posted there. A read whose answer changes tells that caller of the record: by its content, a count, or a refusal that names it. The instance's own calls show which of
 * the reads would tell of it. A read that isn't given a call fails the suite, so a new step is walked too.
 */
import { describe, expect, it } from "vitest";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { runSteppers } from "@haibun/core/lib/actuality/domains/world.js";
import { actionsRequired, isRead } from "@haibun/core/lib/domains/actions.js";
import { callerAt, runInCall, runUnrecorded } from "@haibun/core/lib/domains/capability-context.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { principalAddress, SOFTWARE_AGENT_KIND } from "@haibun/core/lib/domains/principal-record.js";
import { OK, Origin } from "@haibun/core/lib/domains/protocol.js";
import { Access, AccessQuery, type AccessLevel, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { NODE_KEY } from "@haibun/core/lib/records/domains/unit.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import { AStepper, type CStepper, declareSteps, type TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { StepCalls } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { performingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import { DEF_PROTO_OPTIONS, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "../logic-stepper.js";

/** The record the caller doesn't read, whose id is one a caller can guess. */
export const UNREAD_RECORD = { label: PRINCIPAL_LABEL, id: "did:example:unread" };
const principalAt = (id: string, accessLevel: AccessLevel) => ({
	[NODE_KEY.type]: PRINCIPAL_LABEL,
	id,
	controller: id,
	kind: SOFTWARE_AGENT_KIND,
	generatedAtTime: "2026-01-02T00:00:00.000Z",
	accessLevel,
});
const [MEMBER, AUDIENCE] = ["did:example:member", "https://a.example/actors/the-callers-group"];

/** The variable whose value states the record, which a step stores at private. */
const UNREAD_VARIABLE = "unread";

export type TReadCalls = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** What a walk found: the reads it isn't given a call of, the calls whose answer to the confined caller changes, each with both answers, and the calls whose answer to the instance does. */
type TConfinedReads = { uncalled: string[]; telling: Record<string, { before: string; after: string }>; reading: string[] };

/** What a call's answer states of the call itself, which differs from one call to the next. */
const OF_THE_CALL: ReadonlySet<string> = new Set(["_seqPath", "seqPath"]);
const said = (answer: unknown): string => JSON.stringify(answer, (key, value) => (OF_THE_CALL.has(key) ? undefined : value));

/** Walks the reads of `world` under the step `walk`, apart from those that also read what the instance itself holds, which the gate refuses to such a caller. Each call leaves no
 *  record, as a view that follows actuality reads its step, since a later read of the walk returns what an earlier call records. `calls` states the arguments of a call of each read,
 *  by its method, as a caller states them, and a call whose arguments don't validate throws. */
async function confinedReads(world: TWorld, walk: TFeatureStep, calls: TReadCalls): Promise<TConfinedReads> {
	const store = world.shared.getStore();
	await store.create(principalAt("did:example:read", Access.public));
	const reads = runRegistry(world)
		.list()
		.filter(({ descriptor, stepDef }) => stepDef !== undefined && isRead(stepDef) && descriptor.readsRecordsAt !== undefined && descriptor.readsAt === undefined);
	const answers = async (confined: boolean): Promise<Map<string, string>> => {
		const found = new Map<string, string>();
		for (const { descriptor } of reads) {
			const input = calls[descriptor.method];
			if (input === undefined) continue;
			const read = () => runUnrecorded(() => StepCalls.of(world, runSteppers(world)).stated(descriptor.method, input));
			const made = confined ? () => runInCall(callerAt({ held: actionsRequired(descriptor), principal: MEMBER, audience: AUDIENCE }), read) : read;
			found.set(descriptor.method, await made().then(({ result }) => said(result.ok ? result.products : result.errorMessage)));
		}
		return found;
	};
	const [confined, instance] = [await answers(true), await answers(false)];
	// A caller holds the record of itself alone, so the walk also stores one of each of the two callers, which the member may not read and the instance reads.
	for (const id of [UNREAD_RECORD.id, MEMBER, performingPrincipal(world)]) await store.create(principalAt(id, Access.private));
	await world.shared.setJSON(UNREAD_VARIABLE, UNREAD_RECORD, Origin.var, walk);
	const [confinedAfter, instanceAfter] = [await answers(true), await answers(false)];
	return {
		uncalled: reads.map(({ descriptor }) => descriptor.method).filter((method) => calls[method] === undefined),
		telling: Object.fromEntries(
			[...confined].flatMap(([method, before]) => (confinedAfter.get(method) === before ? [] : [[method, { before, after: String(confinedAfter.get(method)) }]])),
		),
		reading: [...instance].filter(([method, before]) => instanceAfter.get(method) !== before).map(([method]) => method),
	};
}

/** The records of the type of the record the caller doesn't read. */
export const PRINCIPALS = { label: PRINCIPAL_LABEL };
/** A query of those records, at each level the caller reads. */
export const LISTING = { ...PRINCIPALS, accessLevel: AccessQuery.all, bound: pageBound(10) };
/** The list that a combinator's statement returns, in which the record the caller doesn't read is a row and a count. */
const LISTED = { statement: `graph query ${JSON.stringify(LISTING)}` };
const NAMED = { what: UNREAD_VARIABLE };
const ADDRESS = principalAddress(UNREAD_RECORD.id);
/** The arguments of a call of each read of core and of the logic engine, of the record or the variable the caller doesn't read where it names one. */
const CALLS: TReadCalls = {
	"Haibun-matching": { text: UNREAD_RECORD.id, ...LISTED },
	"Haibun-counting": LISTED,
	"Haibun-limitedTo": { count: 1, ...LISTED },
	"Haibun-orderedBy": { field: "kind", ...LISTED },
	"Haibun-orderedByDescending": { field: "kind", ...LISTED },
	"Haibun-skipping": { count: 1, ...LISTED },
	"Haibun-limitedPer": { count: 1, field: "id", ...LISTED },
	"Haibun-whose": { field: "id", comparison: `is "${UNREAD_RECORD.id}"`, ...LISTED },
	"Haibun-exactly": { count: 2, ...LISTED },
	"Haibun-atLeast": { count: 2, ...LISTED },
	"Haibun-since": { time: "2026-01-01", ...LISTED },
	"Haibun-before": { time: "2026-02-01", ...LISTED },
	"Haibun-asOf": { asOf: "2026-02-01T00:00:00.000Z", statement: `variable ${UNREAD_VARIABLE} is less than "1"` },
	"Haibun-assuming": { set: ADDRESS, statements: `"${UNREAD_RECORD.id}" states passed against "a"` },
	"Haibun-statesOutcome": { subject: UNREAD_RECORD.id, outcome: "passed", test: UNREAD_RECORD.id },
	"LogicStepper-recordedDerivation": { step: ADDRESS },
	"LogicStepper-requirementDerivation": { requirement: ADDRESS },
	"LogicStepper-individualsOf": { expression: PRINCIPAL_LABEL },
	"LogicStepper-individualIsA": { address: ADDRESS, expression: PRINCIPAL_LABEL },
	"LogicStepper-everyIsA": { sub: PRINCIPAL_LABEL, sup: "Note" },
	"LogicStepper-someOf": { expression: `${PRINCIPAL_LABEL} and (id value "${UNREAD_RECORD.id}")` },
	"LogicStepper-showUnification": {},
	"LogicStepper-showHoldings": {},
	"LogicStepper-featureEntails": { feature: "/features/none.feature.ts", claim: "controller(x, y)" },
	"ResourcesStepper-annotations": UNREAD_RECORD,
	"ResourcesStepper-checkCitations": {},
	"ResourcesStepper-statements": { rel: LinkRelations.CONTROLLER.rel },
	"VariablesStepper-showVars": {},
	"VariablesStepper-is": { ...NAMED, value: "1" },
	"VariablesStepper-isLessThan": { ...NAMED, value: "1" },
	"VariablesStepper-isMoreThan": { ...NAMED, value: "1" },
	"VariablesStepper-exists": NAMED,
	"VariablesStepper-contains": { ...NAMED, text: UNREAD_RECORD.id },
	"VariablesStepper-showVar": NAMED,
	"VariablesStepper-isIn": { value: "1", domain: UNREAD_VARIABLE },
	"VariablesStepper-matches": { value: `{${UNREAD_VARIABLE}.id}`, pattern: `{${UNREAD_VARIABLE}.id}` },
};

/** The reads whose answer comes from records of a type of their own, such as an assertion or a step's record, so neither the record nor the variable changes it. A call of `matches` states
 *  its value and its pattern as data, so it reads no variable. */
const OF_OTHER_TYPES: readonly string[] = [
	"Haibun-assuming",
	"Haibun-statesOutcome",
	"LogicStepper-recordedDerivation",
	"LogicStepper-requirementDerivation",
	"LogicStepper-featureEntails",
	"ResourcesStepper-annotations",
	"ResourcesStepper-checkCitations",
	"VariablesStepper-matches",
];

/** What a host adds to the walk: its steppers, the calls of their reads, those of them whose answer comes from records of other types, and the options it runs with. */
type TWalked = { steppers: readonly CStepper[]; calls: TReadCalls; ofOtherTypes: readonly string[]; options?: typeof DEF_PROTO_OPTIONS };

/** The steppers each host's walk loads, whose graph a host that stores one holds. */
export const CONFINED_READS_STEPPERS: readonly CStepper[] = [Haibun, ResourcesStepper, VariablesStepper, LogicStepper];

export function describeConfinedReads(name: string, { steppers, calls, ofOtherTypes, options = DEF_PROTO_OPTIONS }: TWalked): void {
	const walked = { ...CALLS, ...calls };
	let found: TConfinedReads | undefined;
	class WalkStepper extends AStepper {
		description = "Walks the reads of records as a caller confined to an audience.";
		steps = declareSteps({
			walk: {
				description: TEST_STEP,
				gwta: "walk the reads of records",
				action: async (_args, featureStep) => {
					found = await confinedReads(this.getWorld(), featureStep, walked);
					return OK;
				},
			},
		});
	}
	describe(`${name}: a read of records, called by a caller confined to an audience`, () => {
		it("answers the same whether or not the store holds a private record posted outside that audience", { timeout: 60_000 }, async () => {
			const result = await passWithDefaults("walk the reads of records", [...CONFINED_READS_STEPPERS, ...steppers, WalkStepper], options);
			expect(result.ok, JSON.stringify(result.failure)).toBe(true);
			expect(found?.uncalled, "a read this suite is given no call of").toEqual([]);
			expect(found?.telling, "a read that tells a caller of a record posted outside its audience").toEqual({});
			// The instance's answer to each of the others changes, so the walk would show one that isn't confined.
			expect(
				Object.keys(walked)
					.filter((method) => !found?.reading.includes(method))
					.sort(),
			).toEqual([...OF_OTHER_TYPES, ...ofOtherTypes].sort());
		});
	});
}
