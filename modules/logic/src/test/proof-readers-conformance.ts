/**
 * The specification of who reads what the records of a proof state beside their lines: the values a statement binds and the parts its verdict is judged by. It holds of each store that
 * keeps the records, as JSON and as the proof's N3.
 */
import { describe, expect, it } from "vitest";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, AccessQuery, FACT_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { endOf, stateEnd, unelapsedRefusal } from "@haibun/core/lib/actuality/domains/verification-time.js";
import { refusedResult } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { EARL, LOG, PROOF_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { AStepper, declareSteps, type CStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import { hostScopedMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { quadsOf } from "../derivations/n3.js";
import { ProofRecordSchema } from "../derivations/proof-n3.js";
import LogicStepper from "../logic-stepper.js";

const PUBLIC_READER = callerAt({ held: [readAction(Access.public)], principal: undefined });

type TReads = (world: TWorld, events: readonly THaibunEvent[]) => Promise<void>;
const PROBE = "read the records of the lines before this one";
const CHECKS_LINE = "Haibun-validateStep";
const ON_HOST = 51;
/** What the test in progress reads once its feature's lines ended, while the feature's store is open. */
let reads: TReads | undefined;
class RecordsReader extends AStepper {
	description = "Reads the records and the events of the lines before its own, as a test states.";
	private readonly events: THaibunEvent[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		world.eventLogger.subscribe((event) => void this.events.push(event));
	}
	/** Injects a copy of the step that checks a line as another host's step, which `on host` sends the line's values to. */
	attach(registry: StepRegistry) {
		const local = registry.get(CHECKS_LINE);
		if (local !== undefined) registry.inject([{ ...local, descriptor: { ...local.descriptor, method: hostScopedMethodName(ON_HOST, CHECKS_LINE) } }]);
	}
	detach() {
		// The injected step stays in the registry of the feature that ends.
	}
	steps = declareSteps({
		periodEnded: {
			readsAt: Access.public,
			description: TEST_STEP,
			gwta: `the period from {start: ${DOMAIN_TEXT}} has ended`,
			contract: {},
			action: ({ start }) => {
				const verified = { at: recordTime(this.getWorld()), period: "P14D" };
				const ends = endOf(new Date(String(start)), verified);
				stateEnd(ends, verified);
				return Promise.resolve({ ...refusedResult(unelapsedRefusal(ends, verified)), verdict: VERDICT.unknown });
			},
		},
		readRecords: {
			description: TEST_STEP,
			gwta: PROBE,
			action: async () => {
				await reads?.(this.getWorld(), this.events);
				reads = undefined;
				return actionOK();
			},
		},
	});
}

/** The steppers of the features the specification runs, beside those that hold a store's records. */
export const PROOF_READERS_STEPPERS: CStepper[] = [Haibun, TestSteps, VariablesStepper, AuthorityStepper, LogicStepper, WayfareStepper, RecordsReader];

/** Runs `lines`, then `within` with the feature's store, a read of its step records and the proof of one as N3, each as the call in progress reads them, and the feature's events. */
async function afterLines(
	steppers: CStepper[],
	lines: string,
	within: (held: { store: IQuadStore; steps: () => Promise<Record<string, unknown>[]>; proof: (id: string) => Promise<string>; events: readonly THaibunEvent[] }) => Promise<void>,
): Promise<void> {
	reads = async (world, events) => {
		const store = world.shared.getStore();
		await within({
			store,
			steps: () => readUpTo(store, { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS),
			proof: async (id) => (await world.runtime.representations?.of(SEQ_PATH_LABEL)?.text(id)) ?? "",
			events,
		});
	};
	const { ok, failure } = await passWithDefaults(`${lines}\n${PROBE}`, steppers);
	expect(ok, JSON.stringify(failure)).toBe(true);
	expect(reads, "the feature reached the reads").toBeUndefined();
}

/** The waypoints the lines below apply, and the private values they read. */
const PRIVATE_VALUES = `${FEATURE_HEADING.wayfare}: Passed
every name in names is passes
waypoint Names are passed
${FEATURE_HEADING.wayfare}: Read
validate step one
waypoint A line is checked
${FEATURE_HEADING.wayfare}: Parsed
validate step line
waypoint It checks {line}
${FEATURE_HEADING.wayfare}: Open
waypoint The period is open with unknown whether the period from began has ended
Scenario: Reads
given one as "Ada"
given began as "2099-01-01T00:00:00.000Z"
given names as "Ada" and "Grace"`;

/** A private value the lines read, or the end of a period from one. */
const PRIVATE_VALUE = /Ada|Grace|2099-01/;

/** Runs the specification with `steppers`, those that hold the store's records among them. */
export function describeProofReaders(name: string, steppers: CStepper[]): void {
	describe(`what a proof's records state to a public reader (${name})`, () => {
		it.each([
			["a quantifier's member", 'given names as "Ada" and "Grace"\nevery name in names is reading at "public", passes'],
			["an item of a list", 'for each step of limited to 2, show steps: reading at "public", passes'],
		])("leaves out %s that was read above public, and states it to a reader who reads that level", { timeout: 60_000 }, (_name, lines) =>
			afterLines(steppers, lines, async ({ steps, proof }) => {
				const read = await runInCall(PUBLIC_READER, steps);
				const stated = read.filter((record) => record[SEQ_PATH_FIELD.stepText] === "passes");
				expect(stated).toHaveLength(2);
				expect(read.filter((record) => record[SEQ_PATH_FIELD.bindings] !== undefined)).toEqual([]);
				expect(JSON.stringify(read)).not.toMatch(/Ada|Grace/);
				for (const { id } of stated) {
					expect(await runInCall(PUBLIC_READER, () => proof(String(id)))).not.toContain(PROOF_TERMS.binding);
					expect(await proof(String(id)), "the records above the step state it").toContain(PROOF_TERMS.binding);
				}
			}),
		);

		// C-DECISION: a line that would fail is stated under `not that`, so the records of the steps that failed beneath it are read once the feature passes.
		it.each([
			["the members, where the quantifier's own reads are narrowed", 'reading at "public", every name in names is passes'],
			["the members, where each level is narrowed", 'every name in names is reading at "public", every name in names is passes'],
			["the members a waypoint's wayfare reads", 'reading at "public", if show steps then Names are passed'],
			["the members a waypoint's wayfare reads, under a quantifier", 'every name in names is reading at "public", if show steps then Names are passed'],
			["a waypoint's argument", 'reading at "public", if show steps then It checks one'],
			["the argument a step's reason quotes", 'reading at "public", if show steps then not that parse URL one'],
			["a member a step's reason quotes", 'reading at "public", every name in names is not that parse URL name'],
			["the member that a reason beneath a quantifier quotes", 'reading at "public", not that every name in names is parse URL name'],
			["the argument that the products beneath a waypoint quote", 'reading at "public", if show steps then A line is checked'],
			["the argument that a reason beneath an item quotes", 'reading at "public", not that for each step of limited to 2, show steps: parse URL one'],
			["the end of a period from a time", 'reading at "public", if show steps then unknown whether the period from began has ended'],
			["the end of a period that a step beneath an item compared", 'reading at "public", for each step of limited to 2, show steps: The period is open'],
			["the member sent to another host", `reading at "public", if show steps then every name in names is on host ${ON_HOST}, validate step name`],
			["the argument a step's products quote", 'reading at "public", validate step one'],
			["the argument that the products beneath a step quote", 'reading at "public", if show steps then validate step one'],
		])("states no value read above public to a public reader, in a record, a fact or an event: %s", { timeout: 60_000 }, (_name, line) =>
			afterLines(steppers, `${PRIVATE_VALUES}\n${line}`, async ({ store, steps, events }) => {
				const read = async () => JSON.stringify([await steps(), await readUpTo(store, { accessLevel: AccessQuery.all, label: FACT_LABEL }, MAX_PAGE_ROWS)]);
				const followed = JSON.stringify(events.filter(({ accessLevel }) => accessLevel === Access.public));
				expect(await read(), "a record that a private reader reads states the value").toMatch(PRIVATE_VALUE);
				expect(await runInCall(PUBLIC_READER, read)).not.toMatch(PRIVATE_VALUE);
				expect(events.length).toBeGreaterThan(0);
				expect(followed).not.toMatch(PRIVATE_VALUE);
			}),
		);

		it("doesn't name a premise the reader can't read, and states the outcome as a fact without a rule", { timeout: 60_000 }, () =>
			afterLines(steppers, "passes and not that fails", async ({ store, steps, proof }) => {
				const root = (await steps()).map((record) => ProofRecordSchema.parse(record)).find(({ premises }) => premises.length === 2);
				if (root === undefined) throw new Error("no record states two premises");
				const [call, negation] = root.premises;
				const id = root[SEQ_PATH_FIELD.id];
				for (const opened of [id, call]) await runEngineWrite(() => store.merge({ "@type": SEQ_PATH_LABEL, id: opened, accessLevel: Access.public }));
				const read = await runInCall(PUBLIC_READER, steps);
				expect(read.map((record) => record[SEQ_PATH_FIELD.id]).sort()).toEqual([id, call].sort());
				expect(JSON.stringify(read)).not.toContain(negation);
				expect(read.map((record) => ProofRecordSchema.parse(record)).find((record) => record.id === id)).toMatchObject({ premises: [call], [SEQ_PATH_FIELD.premiseCount]: 2 });
				const n3 = await runInCall(PUBLIC_READER, () => proof(id));
				expect(n3).toContain(call);
				expect(n3).not.toContain(negation);
				const stated = quadsOf(n3).map(({ predicate }) => predicate.value);
				expect([stated.includes(LOG.implies), stated.includes(EARL.outcome)]).toEqual([false, true]);
			}),
		);
	});
}
