/**
 * The claims about the records an assumed step wrote: a record consistent with the ontology holds, a record whose type is a
 * subclass of two classes a standard states disjoint is refuted with the axioms, and a record that shares a mailbox with another
 * is that record, with the mailbox in the proof. Dispatch records each claim as an EARL assertion the step made.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { Access, GeneratedAtTimeSchema, GeneratedAtTimeTextSchema, UNSERVED_RECORDS, LinkRelations, openWorld, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { actionNotOK, actionOK } from "@haibun/core/lib/domains/util.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { readAction, writeAction } from "@haibun/core/lib/domains/actions.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { referencedIds } from "@haibun/core/lib/records/domains/unit.js";
import { nextSeqPath, proveStep } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { validatedFeatureStep } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { field } from "@haibun/core/lib/steps/domains/contract.js";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/steps/domains/stepper.js";
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readUpTo, recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import LogicStepper from "../logic-stepper.js";
import { storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { logicEngine, reasoner } from "../root.js";
import { STEP, NOTE, PERSON, SHARED_MAILBOX, claimTypes, scopeWith } from "../test/claim-scope.js";
import { assumedClaims, claimProofs, type TAnchorCheck } from "./assumed-claims.js";
import { translatedChecks } from "./translated.js";
import { queryBasis } from "./members.js";
import { RULE_SET } from "../domains/reasoning.js";
import type { TLogicEngine, TReasoner } from "../ports.js";
import { checkFrames } from "./contract-checks.js";
import { HAIBUN_URN, FOAF_MBOX, PROV_ACTIVITY, PROV_ENTITY } from "@haibun/core/lib/domains/vocabularies.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";

/** A type a declaration makes both a PROV activity and a PROV entity, which PROV-O states disjoint. */
const HYBRID = "Hybrid";
const hybridType = declareDomain({
	selectors: ["hybrid"],
	schema: z.object({ id: z.string(), generatedAtTime: GeneratedAtTimeSchema }),
	description: HYBRID,
	topology: {
		persistedAs: HYBRID,
		identity: MADE_HERE,
		subClassOf: [PROV_ACTIVITY, PROV_ENTITY],
		id: "id",
		accessLevel: Access.confidential,
		properties: { id: LinkRelations.IDENTIFIER.rel },
	},
});

/** A type with a mailbox: a Member is a feature's data, and an Observation records what actuality did. */
const mailboxType = (persistedAs: string, observesActuality?: true) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: z.object({ id: z.string(), email: z.string(), generatedAtTime: GeneratedAtTimeSchema }),
		description: persistedAs,
		topology: {
			persistedAs,
			identity: MADE_HERE,
			id: "id",
			accessLevel: Access.confidential,
			// The mailbox is a column the store compares, so the records that share one are read by its value.
			sortColumns: { email: "TEXT" },
			...(observesActuality === undefined ? {} : { observesActuality }),
			properties: { id: LinkRelations.IDENTIFIER.rel, email: { rel: LinkRelations.IDENTIFIER.rel, iri: FOAF_MBOX } },
		},
	});
const [MEMBER, OBSERVATION] = [mailboxType("Member"), mailboxType("Observation", true)];

/** A store that lists each read of records a claim makes: the type it names with the value it filters by, or that it read the type's records. */
const watchedStore = (store: IQuadStore): { store: IQuadStore; reads: string[] } => {
	const reads: string[] = [];
	const watched = Object.create(store) as IQuadStore;
	watched.readRecords = (query) => {
		const { label, filters } = query;
		reads.push(
			`records ${label ?? "each type"} ${(filters ?? []).length === 0 ? "every record" : (filters ?? []).map(({ predicate, value }) => `${predicate}=${String(value)}`).join(",")}`,
		);
		return store.readRecords(query);
	};
	return { store: watched, reads };
};

/** The check of a record's passages, which these records don't cite, so a claim doesn't call it. */
const UNCALLED_CHECK: TAnchorCheck = () => Promise.reject(new Error("the record doesn't cite a passage, and its passages were checked"));

/** The claim checks a call reads: the clauses translated from the rules of OWL 2 RL and each claim query, loaded into the engine. */
const claimChecks = async () => translatedChecks(reasoner(), await logicEngine());

describe("the claims about the records an assumed step wrote", () => {
	it("holds that a record is consistent with the ontology where its facts don't make it a member of two disjoint classes", { timeout: 60_000 }, async () => {
		const { claims } = await assumedClaims(await scopeWith(reasoner()), [{ label: NOTE, id: "n1" }], UNCALLED_CHECK, await claimChecks());
		expect(claims.map(({ test, verdict }) => [test, verdict])).toEqual([[`the ${NOTE} is consistent with the ontology`, VERDICT.proved]]);
	});

	it("refutes a record whose type is a member of two classes a standard states disjoint, with the axioms of the contradiction", { timeout: 60_000 }, async () => {
		const store = storeOfDomains([hybridType]);
		await store.merge({ "@type": HYBRID, id: "h1", generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
		const scope = { reasoner: reasoner(), store, domains: mapDefinitionsToDomains([hybridType], resolveOrigin), records: UNSERVED_RECORDS };
		const {
			claims: [claim],
		} = await assumedClaims(scope, [{ label: HYBRID, id: "h1" }], UNCALLED_CHECK, await claimChecks());
		expect(claim?.verdict).toBe(VERDICT.refuted);
		expect(claim?.proof).toContain("DisjointClasses(prov:Activity prov:Entity)");
	});

	it("proves a record the same individual as a record that shares its mailbox, and names the mailbox", { timeout: 60_000 }, async () => {
		const { claims } = await assumedClaims(await scopeWith(reasoner()), [{ label: PERSON, id: "p1" }], UNCALLED_CHECK, await claimChecks());
		const identity = claims.find(({ test }) => test === `the ${PERSON} is the ${PERSON} p2`);
		expect(identity?.verdict).toBe(VERDICT.proved);
		expect(identity?.proof).toContain(`DataPropertyAssertion(foaf:mbox Person:p2 "${SHARED_MAILBOX}")`);
	});

	it("reads an identity from only the records that share a written record's mailbox, not from a scan of each type that states one", { timeout: 60_000 }, async () => {
		const typed = [...claimTypes, MEMBER];
		const generatedAtTime = "2026-07-01T00:00:00.000Z";
		/** A store of Persons and Members that state each mailbox. */
		const storeOf = async (people: readonly (readonly [string, string])[], members: readonly (readonly [string, string])[]) => {
			const store = storeOfDomains(typed);
			for (const [label, records] of [
				[PERSON, people],
				[MEMBER.topology.persistedAs, members],
			] as const)
				for (const [id, email] of records) await store.merge({ "@type": label, id, email, generatedAtTime, accessLevel: Access.confidential });
			return store;
		};
		/** The identity claims of the Person p1 over such a store, the reads of records it made, and the facts its checks hold. */
		const identitiesOf = async (people: readonly (readonly [string, string])[], members: readonly (readonly [string, string])[]) => {
			const { store, reads } = watchedStore(await storeOf(people, members));
			const scope = { reasoner: reasoner(), store, domains: mapDefinitionsToDomains(typed, resolveOrigin), records: UNSERVED_RECORDS };
			const { claims, checks } = await assumedClaims(scope, [{ label: PERSON, id: "p1" }], UNCALLED_CHECK, await claimChecks());
			return {
				identities: claims.filter(({ test }) => test.startsWith(`the ${PERSON} is the`)).map(({ test, verdict }) => [test.slice(`the ${PERSON} is the `.length), verdict]),
				reads,
				premises: checks.join("\n"),
			};
		};
		const noisy = await identitiesOf(
			[
				["p1", SHARED_MAILBOX],
				["p2", SHARED_MAILBOX],
				["p3", "carol@example.org"],
				["p4", "dave@example.org"],
			],
			[
				["m1", SHARED_MAILBOX],
				["m2", "erin@example.org"],
			],
		);
		// Each written record's identities come in the order of the individuals it is the same as, not the order the clauses derived them.
		expect(noisy.identities, "the Persons and Members that share no value with p1 change nothing").toEqual([
			[`${MEMBER.topology.persistedAs} m1`, VERDICT.proved],
			[`${PERSON} p2`, VERDICT.proved],
		]);
		expect(noisy.premises, "the unrelated records' values are nowhere in the facts the claim holds").not.toMatch(/carol|dave|erin/);
		// A Member whose mailbox nobody else states still leaves the claim's read of the property a read by value: the type isn't read whole.
		const unshared = await identitiesOf(
			[
				["p1", SHARED_MAILBOX],
				["p2", SHARED_MAILBOX],
			],
			[["m2", "erin@example.org"]],
		);
		expect(unshared.identities, "a Member that shares no value isn't an identity").toEqual([[`${PERSON} p2`, VERDICT.proved]]);
		expect(
			unshared.reads.filter((read) => read.includes(SHARED_MAILBOX)),
			"the value is read from every type that states the property",
		).toEqual(expect.arrayContaining([STEP, NOTE, PERSON, MEMBER.topology.persistedAs].map((label) => `records ${label} email=${SHARED_MAILBOX}`)));
		expect([...new Set(unshared.reads.filter((read) => read.endsWith("every record")))], "no type that only states the property is read whole").toEqual([
			`records ${PERSON} every record`,
		]);
		const alone = await identitiesOf(
			[
				["p1", SHARED_MAILBOX],
				["p2", SHARED_MAILBOX],
			],
			[["m1", SHARED_MAILBOX]],
		);
		expect(alone.identities, "the same identities as a read of each type").toEqual(noisy.identities);
	});

	it("doesn't read a record of what actuality did as an individual a written record is the same as", { timeout: 60_000 }, async () => {
		const store = storeOfDomains([MEMBER, OBSERVATION]);
		for (const type of [MEMBER, OBSERVATION])
			await runEngineWrite(() =>
				store.merge({ "@type": type.topology.persistedAs, id: "x1", email: SHARED_MAILBOX, generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential }),
			);
		const scope = { reasoner: reasoner(), store, domains: mapDefinitionsToDomains([MEMBER, OBSERVATION], resolveOrigin), records: UNSERVED_RECORDS };
		const { claims } = await assumedClaims(scope, [{ label: MEMBER.topology.persistedAs, id: "x1" }], UNCALLED_CHECK, await claimChecks());
		expect(claims.map(({ test }) => test)).toEqual([`the ${MEMBER.topology.persistedAs} is consistent with the ontology`]);
	});

	it("holds the premises of an identity's proof as its check, which a why view proves again and frames with the mailbox as a fact of each Person", {
		timeout: 60_000,
	}, async () => {
		const scope = await scopeWith(reasoner());
		const { checks } = await assumedClaims(scope, [{ label: PERSON, id: "p1" }], UNCALLED_CHECK, await claimChecks());
		expect(checks.join("\n"), "the check holds the mailbox its proof read").toContain(SHARED_MAILBOX);
		const proofs = await claimProofs(scope, checks.join("\n"));
		const frames = await checkFrames(scope.domains, proofs, { persistedAs: "SeqPath", id: "the-step" });
		expect(
			frames.assumptions.map(({ fact }) => fact),
			"each Person's mailbox is an assumption a passage can quote",
		).toEqual(
			expect.arrayContaining([
				{ of: { persistedAs: PERSON, id: "p1" }, value: SHARED_MAILBOX },
				{ of: { persistedAs: PERSON, id: "p2" }, value: SHARED_MAILBOX },
			]),
		);
	});

	it("translates each check's clauses and makes the ontology's facts once, so the second assumed call of a process rebuilds neither and no call feeds them to the reasoner", {
		timeout: 60_000,
	}, async () => {
		// The rules carry a comment no other test's do, so this case reads the translation its own clauses were made from.
		const base = reasoner();
		const translated: string[] = [];
		let sessions = 0;
		const counted: TReasoner = {
			...base,
			rules: (set) => (set === RULE_SET.owlRl ? `${base.rules(set)}\n# the clauses of the claims' checks in this test .\n` : base.rules(set)),
			translate: (sources, query, module) => {
				translated.push(module);
				return base.translate(sources, query, module);
			},
			session: (run) => {
				sessions += 1;
				return base.session(run);
			},
		};
		const held = await logicEngine();
		const holding: (readonly string[])[] = [];
		const watched: TLogicEngine = {
			...held,
			select: (module, facts, keeps) => {
				holding.push(keeps);
				return held.select(module, facts, keeps);
			},
		};
		const scope = await scopeWith(counted);
		const checks = translatedChecks(counted, watched);
		await assumedClaims(scope, [{ label: NOTE, id: "n1" }], UNCALLED_CHECK, checks);
		expect(translated.length, "the first call translates the rules of OWL 2 RL with each claim's query").toBeGreaterThan(0);
		const [built, checksRun] = [translated.length, holding.length];
		await assumedClaims(scope, [{ label: STEP, id: "s1" }], UNCALLED_CHECK, checks);
		expect(translated.length, "the second call translates no rule set again").toBe(built);
		expect(holding.length, "the second call runs as many checks on the engine as the first").toBe(checksRun * 2);
		expect(sessions, "an assumed step reads nothing of the ontology through the reasoner, whose sessions take about 4 s each").toBe(0);
		const ontology = queryBasis(scope.domains).ontologyFacts;
		expect(ontology.length, "the basis holds the ontology's facts").toBeGreaterThan(0);
		expect(
			holding.every((facts) => facts === ontology),
			"every check passes the one array of the ontology's facts the basis holds, which the engine keeps between checks",
		).toBe(true);
	});
});

/** A widget whose every record has a name, which the store doesn't require. */
const WIDGET = {
	...openWorld(z.object({ id: z.string(), generatedAtTime: GeneratedAtTimeTextSchema, name: z.string(), colour: z.string().optional() }), ["name"]),
	topology: {
		persistedAs: "Widget",
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, name: LinkRelations.NAME.rel, colour: LinkRelations.TAG.rel },
	},
};

/** Reads a widget from outside input, so its products are assumed, and writes it without the name every widget has. Its second step calls the first as an agent whose delegation confines
 *  it to the records of one note. */
class ReadsWidgets extends AStepper implements IHasCycles {
	description = "Reads a widget from outside input into a Widget record.";
	private steppers: AStepper[] = [];
	private read = 0;
	override async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [declareDomain({ selectors: ["assumed-widget"], ...WIDGET, topology: { ...WIDGET.topology, required: WIDGET.required }, description: "A widget" })],
		}),
	};
	steps = declareSteps({
		read: {
			description: TEST_STEP,
			gwta: "read a widget",
			contract: { assumed: true, changes: [field(WIDGET, "colour")] },
			action: async () => {
				const world = this.getWorld();
				await world.shared.getStore().merge({ accessLevel: Access.confidential, "@type": "Widget", id: `w-${++this.read}`, colour: "red", generatedAtTime: recordTime(world) });
				return actionOK();
			},
		},
		readConfined: {
			description: TEST_STEP,
			gwta: "read a widget as an agent confined to a note",
			action: async (_args, featureStep) => {
				const world = this.getWorld();
				const registry = new StepRegistry(this.steppers, world);
				const tool = registry.get(stepMethodName(ReadsWidgets, "read"));
				if (tool === undefined) throw new Error("the step that reads a widget isn't registered");
				const held = [writeAction(Access.confidential), readAction(Access.unrestricted), tool.descriptor.capability];
				const agent = callerAt({ held, principal: "did:key:zAgent", records: [{ label: NOTE_LABEL, id: "a-note" }] });
				const line = validatedFeatureStep(tool, {}, nextSeqPath(world, featureStep.seqPath), world, this.steppers);
				const result = await runInCall(agent, () => proveStep({ registry, world, steppers: this.steppers }, line));
				return result.ok ? actionOK() : actionNotOK(result.errorMessage);
			},
		},
	});
}

describe("the EARL assertions of an assumed step's claims", () => {
	it("records each claim about a record the step wrote as an assertion the step made, by the record's typed CURIE", { timeout: 60_000 }, async () => {
		const result = await passWithDefaults("read a widget\n", [ReadsWidgets, LogicStepper]);
		const claims = result.featureResults[0]?.stepResults.at(-1)?.contract?.assumed;
		expect(claims?.map(({ test, verdict }) => [test, verdict])).toEqual([
			["the Widget has its name", VERDICT.unknown],
			["the Widget is consistent with the ontology", VERDICT.proved],
		]);
		const store = result.world.shared.getStore();
		const results = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS);
		expect(results.map(({ outcome }) => outcome).sort(), "each claim's verdict is its EARL outcome").toEqual([EARL_OUTCOME.cantTell, EARL_OUTCOME.passed]);
		expect(await recordOf(store, EARL_LABEL.testSubject, "Widget:w-1", AccessQuery.all), "the subject is the record by its typed CURIE").toBeDefined();
	});

	it("are the instance's own, so an agent that writes into the records its delegation names alone makes them beside those of the calls before it", {
		timeout: 60_000,
	}, async () => {
		const result = await passWithDefaults("read a widget\nread a widget as an agent confined to a note\n", [ReadsWidgets, LogicStepper]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		const assertions = await readUpTo(result.world.shared.getStore(), { accessLevel: AccessQuery.all, label: EARL_LABEL.assertion }, MAX_PAGE_ROWS);
		expect(
			assertions.map((assertion) => referencedIds(assertion[EARL_ASSERTION_EDGE.assertedBy])),
			"the reasoner asserts each, whoever called the step",
		).toEqual(Array.from({ length: 4 }, () => [HAIBUN_URN.reasoner]));
	});
});
