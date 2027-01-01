/**
 * The specification of who reads what the records of a proof state beside their lines: the values a statement binds and the parts its verdict is judged by. It holds of each store that
 * keeps the records, as JSON and as the proof's N3.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import * as z from "zod";
import { describe, expect, it } from "vitest";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { DOMAIN_NUMBER, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { endOf, stateEnd, unelapsedRefusal } from "@haibun/core/lib/actuality/domains/verification-time.js";
import { refusedResult } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { Access, AccessQuery, FACT_LABEL, GeneratedAtTimeTextSchema, LinkRelations, openWorld, PersistedVertexSchema, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_LABEL, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { recordChange } from "@haibun/core/lib/steps/domains/contract.js";
import type { IHasCycles, IStepperCycles } from "@haibun/core/lib/steps/domains/stepper.js";
import { EARL, LOG, PROOF_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { AStepper, declareSteps, type CStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import { SHARED_GRAPH } from "@haibun/core/lib/steps/domains/quad-types.js";
import { hostScopedMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { EVENT_KIND, type THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { getDefaultWorld, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { quadsOf } from "../derivations/n3.js";
import { ProofRecordSchema } from "../derivations/proof-n3.js";
import LogicStepper from "../logic-stepper.js";
import { derivationOfRecord } from "../pipelines/registry-reads.js";
import { reasoner } from "../root.js";

const PUBLIC_READER = callerAt({ held: [readAction(Access.unrestricted)], principal: undefined });

type TReads = (world: TWorld, events: readonly THaibunEvent[]) => Promise<void>;
const PROBE = "read the records of the lines before this one";
const CHECKS_LINE = "Haibun-validateStep";
const ON_HOST = 51;
/** What the test in progress reads once its feature's lines ended, while the feature's store is open. */
let reads: TReads | undefined;
/** A record that every member states a name of, which the store doesn't require, so a card filed without one leaves a claim about it unknown. */
const CARD_LABEL = "Card";
const CARD_FIELDS = openWorld(PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: GeneratedAtTimeTextSchema, name: z.string() }), ["name"]);
const CARD = {
	...CARD_FIELDS,
	topology: {
		persistedAs: CARD_LABEL,
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, name: LinkRelations.NAME.rel },
		required: CARD_FIELDS.required,
	},
};

class RecordsReader extends AStepper implements IHasCycles {
	description = "Reads the records and the events of the lines before its own, as a test states.";
	private readonly events: THaibunEvent[] = [];
	/** What a line does after it ends. */
	private later: Promise<void> | undefined;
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
	cycles: IStepperCycles = { getConcerns: () => ({ domains: [declareDomain({ selectors: ["filed-card"], ...CARD, description: "A card filed under a name" })] }) };
	steps = declareSteps({
		periodEnded: {
			readsAt: Access.unrestricted,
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
		periodLasts: {
			readsAt: Access.unrestricted,
			description: TEST_STEP,
			gwta: `the period lasts {days: ${DOMAIN_NUMBER}} days`,
			contract: {},
			action: () => Promise.resolve(actionOK()),
		},
		file: {
			description: TEST_STEP,
			gwta: `file a card under {who: ${DOMAIN_TEXT}}`,
			contract: { assumed: true, changes: [recordChange(CARD_LABEL)] },
			action: async ({ who }) => {
				const world = this.getWorld();
				await world.shared.getStore().merge({ "@type": CARD_LABEL, id: String(who), accessLevel: Access.confidential, generatedAtTime: recordTime(world) });
				return actionOK();
			},
		},
		note: {
			description: TEST_STEP,
			gwta: `log that {who: ${DOMAIN_TEXT}} came`,
			action: ({ who }) => {
				this.getWorld().eventLogger.info(`${who} came`);
				return actionOK();
			},
		},
		noteLater: {
			description: TEST_STEP,
			gwta: `log after the line that {who: ${DOMAIN_TEXT}} came`,
			action: ({ who }) => {
				this.later = new Promise((resolve) => setImmediate(resolve)).then(() => this.getWorld().eventLogger.info(`${who} came`));
				return actionOK();
			},
		},
		readRecords: {
			description: TEST_STEP,
			gwta: PROBE,
			action: async () => {
				await this.later;
				await reads?.(this.getWorld(), this.events);
				reads = undefined;
				return actionOK();
			},
		},
	});
}

/** The steppers of the features the specification runs, beside those that hold a store's records. */
export const PROOF_READERS_STEPPERS: CStepper[] = [Haibun, TestSteps, VariablesStepper, AuthorityStepper, LogicStepper, WayfareStepper, RecordsReader];

/** What a test reads after its feature's lines, each as the call in progress reads it: the step records, a step's proof as N3, and `surfaces`, every surface that states what a proof read, as one text: the
 *  step records that state a verdict with each one's derivation and N3, the facts, the variables, the standing queries, and the EARL assertions with what they link. `store` is the feature's store, and `events` the feature's events. */
type TReadAfter = {
	store: IQuadStore;
	steps: () => Promise<Record<string, unknown>[]>;
	proof: (id: string) => Promise<string>;
	surfaces: () => Promise<string>;
	events: readonly THaibunEvent[];
};

/** Runs `lines`, then `within` with what it reads. */
async function afterLines(steppers: CStepper[], lines: string, within: (held: TReadAfter) => Promise<void>): Promise<void> {
	reads = async (world, events) => {
		const store = world.shared.getStore();
		const readable = (label: string) => readUpTo(store, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS);
		const steps = () => readable(SEQ_PATH_LABEL);
		const proof = async (id: string) => (await world.runtime.representations?.of(SEQ_PATH_LABEL)?.text(id)) ?? "";
		const derivation = (id: string) => derivationOfRecord(world, world.runtime.steppers ?? [], reasoner(), { persistedAs: SEQ_PATH_LABEL, id });
		const surfaces = async () => {
			const explained = [];
			for (const step of (await steps()).filter(({ verdict }) => verdict !== undefined)) explained.push([step, await derivation(String(step.id)), await proof(String(step.id))]);
			return JSON.stringify([explained, await Promise.all([FACT_LABEL, SHARED_GRAPH, STANDING_QUERY_LABEL, ...Object.values(EARL_LABEL)].map(readable))]);
		};
		await within({ store, steps, proof, surfaces, events });
	};
	const { ok, failure } = await passWithDefaults(`${lines}\n${PROBE}`, steppers);
	expect(ok, JSON.stringify(failure)).toBe(true);
	expect(reads, "the feature reached the reads").toBeUndefined();
}

/** The waypoints the lines below apply, and the confidential values they read. */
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
${FEATURE_HEADING.wayfare}: Copied
given two as one
waypoint One is copied
Scenario: Reads
given one as "Ada"
given began as "2099-01-01T00:00:00.000Z"
given names as "Ada" and "Grace"`;

/** A confidential value the lines read, or the end of a period from one. */
const PRIVATE_VALUE = /Ada|Grace|2099-01/;

/** Runs the specification with `steppers`, those that hold the store's records among them. */
export function describeProofReaders(name: string, steppers: CStepper[]): void {
	describe(`what a proof's records state to an unrestricted reader (${name})`, () => {
		it.each([
			["a quantifier's member", 'given names as "Ada" and "Grace"\nevery name in names is reading at "unrestricted", passes'],
			["an item of a list", 'for each step of limited to 2, show steps: reading at "unrestricted", passes'],
		])("leaves out %s that was read above unrestricted, and states it to a reader who reads that level", { timeout: 60_000 }, (_name, lines) =>
			afterLines(steppers, lines, async ({ steps, proof }) => {
				const read = await runInCall(PUBLIC_READER, steps);
				const stated = read.filter((record) => record[SEQ_PATH_FIELD.stepText] === "passes");
				expect(stated).toHaveLength(2);
				expect(read.filter((record) => record[SEQ_PATH_FIELD.bindings] !== undefined)).toEqual([]);
				expect(JSON.stringify(read)).not.toMatch(PRIVATE_VALUE);
				for (const { id } of stated) {
					expect(await runInCall(PUBLIC_READER, () => proof(String(id)))).not.toContain(PROOF_TERMS.binding);
					expect(await proof(String(id)), "the records above the step state it").toContain(PROOF_TERMS.binding);
				}
			}),
		);

		// C-DECISION: a line that would fail is stated under `not that`, so the records of the steps that failed beneath it are read once the feature passes.
		it.each([
			["the members, where the quantifier's own reads are narrowed", 'reading at "unrestricted", every name in names is passes'],
			["the members, where each level is narrowed", 'every name in names is reading at "unrestricted", every name in names is passes'],
			["the members a waypoint's wayfare reads", 'reading at "unrestricted", if show steps then Names are passed'],
			["the members a waypoint's wayfare reads, under a quantifier", 'every name in names is reading at "unrestricted", if show steps then Names are passed'],
			["a waypoint's argument", 'reading at "unrestricted", if show steps then It checks one'],
			["the argument a step's reason quotes", 'reading at "unrestricted", if show steps then unknown whether parse URL one'],
			["a member a step's reason quotes", 'reading at "unrestricted", every name in names is unknown whether parse URL name'],
			["the member that a reason beneath a quantifier quotes", 'reading at "unrestricted", unknown whether every name in names is parse URL name'],
			["the argument that the products beneath a waypoint quote", 'reading at "unrestricted", if show steps then A line is checked'],
			["the argument that a reason beneath an item quotes", 'reading at "unrestricted", unknown whether for each step of limited to 2, show steps: parse URL one'],
			["the end of a period from a time", 'reading at "unrestricted", if show steps then unknown whether the period from began has ended'],
			["the end of a period that a step beneath an item compared", 'reading at "unrestricted", for each step of limited to 2, show steps: The period is open'],
			["the member sent to another host", `reading at "unrestricted", if show steps then every name in names is on host ${ON_HOST}, validate step name`],
			["the argument a step's domain refuses, whose negation isn't judged", 'reading at "unrestricted", if show steps then unknown whether not that the period lasts one days'],
			[
				"the variable whose value a comparison's domain refuses, whose negation isn't judged",
				'reading at "unrestricted", if show steps then unknown whether not that variable one is less than 3',
			],
			["the argument that a claim about an assumed record names", 'reading at "unrestricted", if show steps then file a card under one'],
			["the argument a step's products quote", 'reading at "unrestricted", validate step one'],
			["the argument that the products beneath a step quote", 'reading at "unrestricted", if show steps then validate step one'],
			["the argument that a record without a stated level holds", 'reading at "unrestricted", given two as one'],
			["the argument in braces that a record without a stated level holds", 'reading at "unrestricted", given two as {one}'],
			["a member that a record without a stated level holds", 'every name in names is reading at "unrestricted", given two as name'],
			["the argument a step logs without a level", 'reading at "unrestricted", log that one came'],
			["the argument a step logs after its line ends", 'reading at "unrestricted", log after the line that one came'],
			["the argument that a record beneath a waypoint holds", 'reading at "unrestricted", if show steps then One is copied'],
		])(
			"states no value read above public to an unrestricted reader, in a record, its derivation, its N3, a fact, a variable, an EARL assertion or an event: %s",
			{ timeout: 60_000 },
			(_name, line) =>
				afterLines(steppers, `${PRIVATE_VALUES}\n${line}`, async ({ surfaces, events }) => {
					const followed = JSON.stringify(events.filter(({ accessLevel }) => accessLevel === Access.unrestricted));
					expect(await surfaces(), "a confidential reader reads the value").toMatch(PRIVATE_VALUE);
					expect(await runInCall(PUBLIC_READER, surfaces)).not.toMatch(PRIVATE_VALUE);
					expect(events.length).toBeGreaterThan(0);
					expect(followed).not.toMatch(PRIVATE_VALUE);
				}),
		);

		it.each([
			["a level the line states", 'at access "unrestricted", reading at "unrestricted", given two as one', "Ada"],
			["the level of its call, where its arguments are stated in the line", 'reading at "unrestricted", given two as "stated"', "stated"],
		])("writes a record at %s", { timeout: 60_000 }, (_name, line, value) =>
			afterLines(steppers, `${PRIVATE_VALUES}\n${line}`, async ({ surfaces }) => expect(await runInCall(PUBLIC_READER, surfaces)).toContain(`"value":"${value}"`)),
		);

		it("logs the reason of a line that fails to a reader who reads the value it quotes, and states it in no unrestricted event", { timeout: 60_000 }, async () => {
			const world = getDefaultWorld();
			const events: THaibunEvent[] = [];
			world.eventLogger.subscribe((event) => void events.push(event));
			const { ok } = await testWithWorld(world, `${PRIVATE_VALUES}\nreading at "unrestricted", if show steps then parse URL one`, steppers);
			expect(ok).toBe(false);
			const quoting = events.filter((event) => /Ada/.test(JSON.stringify(event)));
			expect(quoting.filter(({ kind }) => kind === EVENT_KIND.log).length, "the failed line's error is logged").toBeGreaterThan(0);
			expect(quoting.filter(({ accessLevel }) => accessLevel !== Access.confidential)).toEqual([]);
		});

		it("doesn't name a premise the reader can't read, and states the outcome as a fact without a rule", { timeout: 60_000 }, () =>
			afterLines(steppers, "passes and not that fails", async ({ store, steps, proof }) => {
				const root = (await steps()).map((record) => ProofRecordSchema.parse(record)).find(({ premises }) => premises.length === 2);
				if (root === undefined) throw new Error("no record states two premises");
				const [call, negation] = root.premises;
				const id = root[SEQ_PATH_FIELD.id];
				for (const opened of [id, call]) await runEngineWrite(() => store.merge({ "@type": SEQ_PATH_LABEL, id: opened, accessLevel: Access.unrestricted }));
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

/** Runs the specification of what a standing query's evaluation states with `steppers`, those that hold the store's records and the staleness engine among them. */
export function describeEvaluationReaders(name: string, steppers: CStepper[]): void {
	const results = (store: IQuadStore) => async () => JSON.stringify(await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS));
	describe(`what the evaluation of a standing query states to an unrestricted reader (${name})`, () => {
		it("quotes a member in the result of a watch at confidential, and states no member in the result of the same watch at unrestricted", { timeout: 60_000 }, () => {
			const statement = 'every name in names is matches name with "z*"';
			const lines = `given names as "Ada" and "Grace"\nwatch "confidential" for ${statement}\nreading at "unrestricted", watch "unrestricted" for ${statement}`;
			return afterLines(steppers, lines, async ({ store, surfaces }) => {
				expect(await results(store)()).toMatch(PRIVATE_VALUE);
				expect(await runInCall(PUBLIC_READER, results(store)), "the unrestricted evaluation wrote its result").toContain(EARL_OUTCOME.cantTell);
				expect(await runInCall(PUBLIC_READER, surfaces)).not.toMatch(PRIVATE_VALUE);
			});
		});

		// C-DECISION: a statement a watch keeps states each term by its name, a quantifier's variable among them, and reads none, so it doesn't narrow the query's level.
		it.each([
			["a watch's name read above unrestricted, and evaluates that watch at the name's level", 'reading at "unrestricted", watch one for show steps'],
			["a member that names a watch, and evaluates that watch at the member's level", 'every name in names is reading at "unrestricted", watch name for show steps'],
		])("doesn't state %s", { timeout: 60_000 }, (_name, line) =>
			afterLines(steppers, `${PRIVATE_VALUES}\n${line}`, async ({ surfaces }) => {
				expect(await surfaces()).toMatch(/"name":"Ada"/);
				expect(await runInCall(PUBLIC_READER, surfaces)).not.toMatch(PRIVATE_VALUE);
			}),
		);

		it("states a query that names a confidential variable in its statement alone to an unrestricted reader, by the variable's name", { timeout: 60_000 }, () =>
			afterLines(steppers, `${PRIVATE_VALUES}\nevery name in names is reading at "unrestricted", watch "unrestricted" for matches name with "{one}"`, async ({ surfaces }) => {
				const read = await runInCall(PUBLIC_READER, surfaces);
				expect(read).toContain("matches name with");
				expect(read).not.toMatch(PRIVATE_VALUE);
			}),
		);

		// C-DECISION: only a line that applies a waypoint itself registers its standing query, at the level the line reads at, so no waypoint under `reading at` has one.
		it("states the proof of an applied waypoint to a reader who reads the level it was applied at alone", { timeout: 60_000 }, () =>
			afterLines(
				steppers,
				`${FEATURE_HEADING.wayfare}: Named\nwaypoint One is named with matches one with "Ada*"\nScenario: Applies\ngiven one as "Ada"\nOne is named`,
				async ({ store, surfaces }) => {
					expect(await results(store)()).toMatch(/Ada/);
					expect(await runInCall(PUBLIC_READER, surfaces)).not.toMatch(/Ada/);
				},
			),
		);
	});
}
