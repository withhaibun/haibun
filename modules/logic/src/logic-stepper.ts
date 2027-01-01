import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import { ANCHOR_RELATIONS } from "./domains/anchor-relations.js";
import { AStepper, PROCESS_GRANT, READING, type IHasCycles, type IHasOptions, type IStepperCycles, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import {
	DOMAIN_CLAUSE,
	DOMAIN_STATEMENT,
	DOMAIN_STEP_ACTION,
	DOMAIN_REFUSAL_CAUSE,
	DOMAIN_TEXT,
	DOMAIN_MEMBER_NAME,
	DOMAIN_DOMAIN_NAME,
	DOMAIN_STEP_METHOD,
	DOMAIN_DOMAIN_KEY,
	DOMAIN_JSON_OBJECT,
	namesMember,
} from "@haibun/core/lib/domains/domains.js";
import { actionNotOK, actionOK, actionOKWithProducts, errorDetail, getStepperOption, actionRefuted } from "@haibun/core/lib/domains/util.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHOW_UNIFICATION_LINE } from "@haibun/core/lib/step-discovery.js";
import { VOCABULARY_ENTRIES, vocabularyEntry } from "@haibun/core/lib/domains/vocabulary-registry.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import * as z from "zod";
import { Access, SEQ_PATH_LABEL, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { inCall } from "@haibun/core/lib/domains/capability-context.js";
import {
	DOMAIN_UNIFICATION,
	DOMAIN_GOAL_RESOLUTION,
	DOMAIN_PLAN_ID,
	DOMAIN_PLAN_PROGRESS,
	goalDomainDefinitions,
	providesWaypoints,
} from "@haibun/core/lib/domains/goal-resolution.js";
import { impureProofLines, impureProofsRefusal } from "./pipelines/proof-reads.js";
import { stepAsOf } from "@haibun/core/lib/actuality/domains/verification-time.js";
import { declaredLineLink } from "@haibun/core/lib/actuality/pipelines/waypoint-cycles.js";
import { refusedResult, RefusedCall } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { stepMembers } from "./pipelines/reads.js";
import { accessVerdict } from "@haibun/core/lib/steps/pipelines/gate.js";
import type { TVerdictOf } from "./derivations/goals.js";
import { unificationAt, ensured, planAdvanced, planBegun, resolved, type TGoalScope } from "./pipelines/goals.js";
import { TestRequirements } from "./pipelines/requirements.js";
import { heldDerivations } from "./pipelines/held-derivations.js";
import { stepperContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { proverOf } from "./pipelines/prove.js";
import { derivationOfRecord, derivationUnder, proofOfRecord, refuseDeclarations } from "./pipelines/registry-reads.js";
import { StatementLines } from "@haibun/core/lib/steps/pipelines/statement-asts.js";
import { declareVocabularies, logicEngine, reasoner, taskStatesPorts } from "./root.js";
import { checkedExpression, ClassExpressionClaims, countedMembers, expressionCompletions, expressionReading, queryBasis } from "./pipelines/members.js";
import type { TClaimScope } from "./pipelines/reason.js";
import { claimEntailment, instanceChecked, retrievalChecked, subsumptionChecked } from "./pipelines/claims.js";
import { featureClaim } from "./pipelines/feature-claims.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { DOMAIN_HOLDINGS, holdingsDomainDefinition } from "@haibun/core/lib/domains/holdings.js";
import { holdingsOf } from "./pipelines/holdings.js";
import { DOMAIN_RECORD_SELECTION } from "@haibun/core/lib/steps/domains/quad-types.js";
import { DOMAIN_TIME_WINDOW } from "@haibun/core/lib/records/domains/time-window.js";
import {
	DOMAIN_CLAIM,
	DOMAIN_CLAIMED_FEATURE,
	DOMAIN_CLASS_EXPRESSION,
	DOMAIN_CONTRACT_CLAIM,
	DOMAIN_ENTAILED_MEMBERS,
	classExpressionDomainDefinition,
	reasoningDomainDefinitions,
} from "./domains/reasoning.js";
import { DOMAIN_DERIVATION, DOMAIN_DOMAIN_GOAL, DOMAIN_LINE_STATEMENT, RESOLVE_STATEMENT, logicDomainDefinitions } from "./domains/logic.js";
import { readingDomainDefinitions } from "./domains/readings.js";
import { DOMAIN_REFUSAL } from "@haibun/core/lib/domains/refusal.js";
import { NOT_THAT_GWTA } from "@haibun/core/lib/steps/domains/contract.js";
import { CONJUNCTION_PATTERN, DISJUNCTION_PATTERN, IMPLICATION_PATTERN } from "@haibun/core/lib/steps/domains/connectives.js";
import { PLAN_CHANGES } from "./domains/plan.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { DL_SYMBOL } from "@haibun/core/lib/records/domains/axioms.js";

/** The feature's step records, as the members of the steps domain. */
const steps: TDomainDefinition = declareDomain({
	selectors: ["steps"],
	schema: z.string().min(1),
	description: "The step records of this feature, each with the stepper of the step it called and its duration in milliseconds",
	members: stepMembers,
});

/** What a claim's terms are named in a fault where its line lacks one its pattern names. */
const CLAIM_TERMS = "the terms of a claim's line";

// C-DECISION: a quantifier's check is one clause, so a condition on its members is a filter before it, `whose "relay" is "a", every exchange in …`, or the proof of
// a waypoint its check names.
/** The statements of a quantifier, as `some x in D is S` states them. */
const QUANTIFIED = `{what: ${DOMAIN_MEMBER_NAME}} in {domain: ${DOMAIN_DOMAIN_NAME}} is {statement: ${DOMAIN_CLAUSE}}`;

export default class LogicStepper extends AStepper implements IHasCycles, IHasOptions {
	/** It starts worker threads: the reasoner's sessions, which prove a waypoint's goal and a permission's containment as any step runs. */
	processGrants = [PROCESS_GRANT.worker];
	description = "The logic engine that proves every step, and the readings it evaluates: negation, the unknown, the connectives and the quantifiers";
	steppers: AStepper[] = [];

	options = {
		VOCABULARIES: {
			base: OPTION_CATEGORY.run,
			desc: `The standard vocabularies whose axioms the reasoner uses in addition to the ontology, separated by commas. The vocabulary registry has these: ${VOCABULARY_ENTRIES.map((entry) => entry.prefix).join(", ")}. When unset, the reasoner uses the ontology alone`,
			parse: (input: string) => {
				const named = input.split(",").map((prefix) => prefix.trim());
				const unheld = named.filter((prefix) => !VOCABULARY_ENTRIES.some((entry) => entry.prefix === prefix));
				return unheld.length === 0
					? { result: named }
					: {
							parseError: `VOCABULARIES: the vocabulary registry has no entry for ${unheld.join(", ")}. Use one or more of ${VOCABULARY_ENTRIES.map((entry) => entry.prefix).join(", ")}`,
						};
			},
		},
	};

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		refuseDeclarations(steppers);
		world.runtime.prover = proverOf(await logicEngine(), reasoner(), steppers);
	}

	cycles: IStepperCycles = {
		// The vocabularies a deployment declares are read as actuality starts, where its options are held.
		// A waypoint's proof is read to find whether the waypoint holds, before and apart from its wayfare, so a run whose waypoints
		// state a proof line that changes what it reads doesn't start.
		startActuality: () => {
			const declared = getStepperOption(this, "VOCABULARIES", this.getWorld());
			if (declared !== undefined) declareVocabularies(declared.split(",").map((prefix) => vocabularyEntry(prefix.trim()).prefix));
			const world = this.getWorld();
			const impure = impureProofLines(this.steppers.filter(providesWaypoints));
			if (impure.length > 0) throw new RefusedCall(impureProofsRefusal(impure, declaredLineLink(world)));
		},
		getConcerns: () => ({
			phrases: {
				ifThen: "if … then",
				anyOf: "or",
				allOf: "and",
				notThat: "not that",
				unknownWhether: "unknown whether",
				refused: "is refused",
				some: "prove of some member",
				every: "prove of every member",
				resolve: "resolve",
				ensure: "ensure",
				plan: "plan",
				advancePlan: "advance plan",
				showUnification: SHOW_UNIFICATION_LINE,
				showHoldings: "show holdings",
				showDerivation: "show derivation of",
				recordedDerivation: "derivation of step",
				requirementDerivation: "derivation of requirement",
				individualsOf: "individuals of",
				individualIsA: "state an individual's class",
				everyIsA: "state every subclass",
				someOf: "hold some member",
				featureEntails: "feature entails",
				lineRendersAsWritten: "line renders from its term as written",
				callIsLine: "call is the line",
			},
			domains: [
				steps,
				...logicDomainDefinitions,
				...readingDomainDefinitions,
				...goalDomainDefinitions,
				holdingsDomainDefinition,
				...reasoningDomainDefinitions,
				// The EARL assertions of the claims about the records an assumed step wrote, which dispatch writes.
				...earlDomainDefinitions,
				this.classExpressionDomain,
				this.domainGoalDomain,
			],
			// Whether an anchor, or a record that quotes through anchors, quotes its Body as the Body reads: a contract states it over a
			// grant, and a claim over an extracted record.
			relations: [...ANCHOR_RELATIONS],
			// A step's record holds its proof, so the proof as N3 is the record in another format.
			representations: [{ persistedAs: SEQ_PATH_LABEL, mediaType: MEDIA_TYPE.n3, text: (id) => proofOfRecord(this.getWorld(), this.steppers, id) }],
		}),
	};

	/** The class expression domain, whose refusal holds an expression to the fragment a query evaluates and to the ontology's names, and
	 *  whose preview is the members `individuals of` returns for an expression. */
	private readonly classExpressionDomain: TDomainDefinition = declareDomain({
		...classExpressionDomainDefinition,
		holdsConnectives: () => true,
		ui: { preview: { method: stepMethodName(constructorName(this), "individualsOf"), param: "expression" } },
		reading: (text) => expressionReading(text, this.getWorld().domains),
		completions: (text) => expressionCompletions(text, this.getWorld().domains),
		refuses: (text) => {
			try {
				checkedExpression(text, queryBasis(this.getWorld().domains));
				return undefined;
			} catch (caught) {
				return errorDetail(caught);
			}
		},
	});

	/** The domain goal ensure takes, whose refusal of a term that doesn't name a registered domain leaves a line that states a
	 *  waypoint's outcome to the wayfares' ensure. */
	private readonly domainGoalDomain: TDomainDefinition = declareDomain({
		selectors: [DOMAIN_DOMAIN_GOAL],
		schema: z.string().min(1),
		descriptionMedia: MEDIA_TYPE.markdown,
		description: "A domain goal: the key of a registered domain. `ensure` runs the goal's plan so that a fact of that domain exists",
		refuses: (term) => (this.domainKeys().includes(term) ? undefined : `"${term}" isn't the key of a registered domain. The Domain records list the registered domains`),
		completions: (term) => this.domainKeys().filter((key) => key.startsWith(term)),
	});

	/** The keys of the registered domains, as the domain key's domain names them. */
	private domainKeys(): string[] {
		const { domains } = this.getWorld();
		return Object.keys(domains).filter((key) => namesMember(domains[DOMAIN_DOMAIN_KEY], key));
	}

	/** What a claim reads over the world's store, under the caller's authority. */
	private claimScope(): TClaimScope {
		const world = this.getWorld();
		return { reasoner: reasoner(), store: world.shared.getStore(), domains: world.domains, records: world.runtime.records };
	}

	/** The members a class expression entails over the world's store, under the caller's authority. */
	private members(expression: string) {
		return new ClassExpressionClaims(this.claimScope()).entailedMembers(expression);
	}

	/** What a goal's proof reads, under the caller's authority. */
	private goalScope(): TGoalScope {
		const [world, call] = [this.getWorld(), inCall()];
		const verdictOf: TVerdictOf = (step) => accessVerdict(step, call, world.runtime.quorum);
		return { ctx: stepperContext(world, this.steppers), reasoner: reasoner(), held: call?.held, verdictOf, stepper: constructorName(this) };
	}

	steps = declareSteps({
		// C-DECISION: an implication proves its action once. A line that repeats an action states what ends it and for how long, as `until <action> and <condition> within
		// <duration>`, so no line repeats without a limit of time.
		ifThen: {
			capability: READS_NOTHING_ITSELF,
			contract: { changes: [] },
			gwta: IMPLICATION_PATTERN,
			description:
				"Proves the action where the condition is proved, and holds where the condition is refuted: C → A. Where the condition is unknown or a contradiction, the line is too, and the action isn't proved.",
			reading: READING.ifThen,
		},
		anyOf: {
			capability: READS_NOTHING_ITSELF,
			gwta: DISJUNCTION_PATTERN,
			descriptionMedia: MEDIA_TYPE.markdown,
			description: "Holds where one of the statements `or` joins holds: A ∨ B ∨ C. Each is proved in order, up to the first that holds.",
			contract: { changes: [] },
			reading: READING.anyOf,
		},
		allOf: {
			capability: READS_NOTHING_ITSELF,
			gwta: CONJUNCTION_PATTERN,
			descriptionMedia: MEDIA_TYPE.markdown,
			description:
				"Holds where each statement `and` joins holds, proved in order, so a later statement reads what an earlier one gave a name to: A ∧ B ∧ C. A waypoint's proof that counts a list and then compares the count joins the two.",
			contract: { changes: [] },
			reading: READING.allOf,
		},
		notThat: {
			capability: READS_NOTHING_ITSELF,
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: NOT_THAT_GWTA,
			description:
				"Holds where its statement is refuted, is refuted where its statement is proved, and is unknown or a contradiction where its statement is: ¬P. It negates a step's line and a statement of facts, such as `not that {capability} is revoked`. A missing fact makes a statement refuted only where its relation is declared complete. A call that is refused before it runs, since an argument doesn't read, its context doesn't open or its caller may not make it, isn't judged, so its negation is unknown: state such a refusal with unknown whether or is refused as. Its products hold why its statement was refuted: the refusal's cause with its fields and its remedy, or the cause failed, and the failing step's seqPath, so a feature confirms the cause with given … as not that … and then variable ….cause and its fields.",
			contract: { products: DOMAIN_REFUSAL, changes: [] },
			reading: READING.notThat,
		},
		unknownWhether: {
			capability: READS_NOTHING_ITSELF,
			gwta: `unknown whether {statements: ${DOMAIN_CLAUSE}}`,
			description:
				"Holds where its statement is unknown, such as a call the gate refused, a goal without a fact or a claim the records don't entail, and is refuted where its statement has any other verdict. Its products hold why its statement is unknown: the refusal's cause with its fields, such as the action a refused call lacked or a claim's witness, and its remedy, or the cause failed, and the failing step's seqPath.",
			contract: { products: DOMAIN_REFUSAL, changes: [] },
			reading: READING.unknownWhether,
		},
		refused: {
			capability: READS_NOTHING_ITSELF,
			gwta: `{statements: ${DOMAIN_CLAUSE}} is refused( lacking {action: ${DOMAIN_STEP_ACTION}})?( as {cause: ${DOMAIN_REFUSAL_CAUSE}})?`,
			description: `Holds where its statement is unknown because a call was refused, and the refusal lacks the named action and has the named cause where the line names them, such as \`holding only "Read:${Access.unrestricted}", given x as "2" is refused lacking "VariablesStepper:given"\`. It is refuted where its statement is proved, is refuted, is unknown without a refusal, or is refused otherwise, and a contradiction stays one. Its products hold the refusal\'s cause, its typed fields and its remedy.`,
			descriptionMedia: MEDIA_TYPE.markdown,
			contract: { products: DOMAIN_REFUSAL, changes: [] },
			reading: READING.refused,
		},
		some: {
			capability: READS_NOTHING_ITSELF,
			contract: { changes: [] },
			gwta: `some ${QUANTIFIED}`,
			description: `Holds where the statement holds for a member of the domain: ${DL_SYMBOL.some}x ${DL_SYMBOL.member} D. P(x). An empty domain doesn't have one. A member's fields are read as x.field, and a list combinator stated before it, such as whose, selects the members.`,
			reading: READING.some,
		},
		every: {
			capability: READS_NOTHING_ITSELF,
			contract: { changes: [] },
			gwta: `every ${QUANTIFIED}`,
			description: `Holds where the statement holds for every member of the domain: ${DL_SYMBOL.all}x ${DL_SYMBOL.member} D. P(x). It holds over an empty domain. A member's fields are read as x.field, and a list combinator stated before it, such as whose, selects the members.`,
			reading: READING.every,
		},
		resolve: {
			capability: READS_NOTHING_ITSELF,
			gwta: RESOLVE_STATEMENT,
			description:
				"Proves a goal over the producer rules that the steps' signatures state, without calling a step. Returns its verdict, the facts that prove it, the plans that would prove it, and a proved goal's proof as statements. A goal that lacks both a fact and a plan is unknown, and the first sub-goal it couldn't prove is proved under it.",
			contract: { products: DOMAIN_GOAL_RESOLUTION, changes: [] },
			action: ({ goal }, featureStep) => resolved(this.goalScope(), featureStep, goal, RESOLVE_STATEMENT),
		},
		ensure: {
			capability: READS_NOTHING_ITSELF,
			gwta: `ensure {goal: ${DOMAIN_DOMAIN_GOAL}}`,
			unique: true,
			description:
				"Proves a domain goal, and where only its plan would prove it, calls each step of its first plan under this step and proves the goal again. A plan whose steps take a value from the caller is advanced one step at a time with plan. A line that states a waypoint's outcome ensures the waypoint.",
			contract: { products: DOMAIN_GOAL_RESOLUTION, changes: [] },
			action: ({ goal }, featureStep) => ensured(this.goalScope(), featureStep, goal),
		},
		plan: {
			gwta: `plan {goal: ${DOMAIN_DOMAIN_KEY}}`,
			descriptionMedia: MEDIA_TYPE.markdown,
			description:
				"Writes a plan toward a goal that isn't proved: the steps that would prove it, stored as facts of the plan's graph and owned by the principal that begins it. Returns the step that the next `advance plan` calls and the parameters that step takes.",
			contract: { products: DOMAIN_PLAN_PROGRESS, changes: PLAN_CHANGES },
			action: ({ goal }, featureStep) => planBegun(this.goalScope(), featureStep, goal),
		},
		advancePlan: {
			gwta: `advance plan {plan: ${DOMAIN_PLAN_ID}} with {args: ${DOMAIN_JSON_OBJECT}}`,
			description:
				"Calls the next step of a plan, as the plan is now, under this step with the values given, and records the fact that step asserted. Only the principal that began the plan may advance it, since the values are that principal's.",
			contract: { products: DOMAIN_PLAN_PROGRESS, changes: PLAN_CHANGES },
			action: ({ plan, args }, featureStep) => planAdvanced(this.goalScope(), featureStep, plan, args),
		},
		showUnification: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `${SHOW_UNIFICATION_LINE}( in window {window: ${DOMAIN_TIME_WINDOW}})?`,
			readsRecordsAt: Access.unrestricted,
			readsQualifiers: ["asOf"],
			description:
				"Returns the steps the caller may call next and the resolution of each goal a step returns, over the facts that hold now, or, under `as of`, at a step, or in a window of time. Actuality records a call of it, and its products open the Unification view. The view reads it again after a step to follow actuality, and a call that requests a read isn't recorded.",
			contract: { actionType: OUTSIDE_ACTION.view, products: DOMAIN_UNIFICATION },
			action: ({ window }, featureStep) => unificationAt(this.goalScope(), featureStep, { asOf: stepAsOf(), window }, taskStatesPorts(this.getWorld())),
		},
		showHoldings: {
			gwta: `show holdings( of {selection: ${DOMAIN_RECORD_SELECTION}})?`,
			readsRecordsAt: Access.unrestricted,
			description:
				"Returns what the caller holds, by category. Who it is, its capabilities and its credentials are the records that name the caller as their holder, with the actions it holds. Facts are those the caller reads, whoever stated them. Open work is what it reads that names no other holder. The last category is what the caller reads that isn't settled. From the domains held it returns each domain that steps lead to, labelled reachable and not proved, since no step is called, and each step that leads on but for one action the caller lacks. Each record and count is one the caller reads, stored at the level and written in the window of time the line selects. The actions it holds are listed whatever the line selects.",
			contract: { products: DOMAIN_HOLDINGS },
			action: async ({ selection }) => actionOKWithProducts(await holdingsOf(this.goalScope(), selection, taskStatesPorts(this.getWorld()))),
		},
		showDerivation: {
			capability: READS_NOTHING_ITSELF,
			gwta: `show derivation of {statement: ${DOMAIN_STATEMENT}}`,
			description:
				"Proves a statement of one step under this step, and returns its verdict, the records its proof wrote, the calls among them with the actions that allowed each, and the line of the first goal it couldn't prove.",
			contract: { actionType: OUTSIDE_ACTION.view, products: DOMAIN_DERIVATION },
			action: async ({ statement }, featureStep) => {
				if (statement.length !== 1) return actionNotOK(`\`${featureStep.in}\` contains ${statement.length} steps. Give exactly one step to show its derivation.`);
				return actionOKWithProducts(await derivationUnder(stepperContext(this.getWorld(), this.steppers), reasoner(), featureStep, itemAt(statement, 0)));
			},
		},
		recordedDerivation: {
			readsRecordsAt: Access.confidential,
			gwta: `derivation of step {step: ${DOMAIN_INDIVIDUAL_ADDRESS}}`,
			description:
				"Reads the derivation of a step actuality recorded, from the records its proof wrote, without proving it again: its verdict, the frames of its records, the calls among them with the actions that allowed each, and the line of the first goal it couldn't prove.",
			contract: { products: DOMAIN_DERIVATION },
			action: async ({ step }) => actionOKWithProducts(await derivationOfRecord(this.getWorld(), this.steppers, reasoner(), step)),
		},
		requirementDerivation: {
			readsRecordsAt: Access.confidential,
			gwta: `derivation of requirement {requirement: ${DOMAIN_INDIVIDUAL_ADDRESS}}`,
			description:
				"Derives the verdict of a test requirement through the reasoner, from the tests it conforms to and the requirements that are part of it, and returns its proof: the verdict, the frames of the facts the proof read and of the statements it derived, and the parts beneath it that aren't told true.",
			contract: { products: DOMAIN_DERIVATION },
			action: async ({ requirement }) => {
				const { ctx } = this.goalScope();
				const derivation = await new TestRequirements(reasoner(), heldDerivations(ctx.registry)).requirementDerivation(
					taskStatesPorts(ctx.world),
					ctx.world.runtime.records,
					requirement,
				);
				return "refused" in derivation ? refusedResult(derivation) : actionOKWithProducts(derivation);
			},
		},
		individualsOf: {
			readsRecordsAt: Access.unrestricted,
			gwta: `individuals of {expression: ${DOMAIN_CLASS_EXPRESSION}}`,
			description:
				"Returns the records a class expression entails as its members, through the reasoner over the ontology and the records an expression's names reach, under the caller's authority. A member the records don't entail may exist.",
			contract: { products: DOMAIN_ENTAILED_MEMBERS },
			action: async ({ expression }) => {
				return actionOKWithProducts(countedMembers(await this.members(expression)));
			},
		},
		individualIsA: {
			readsRecordsAt: Access.unrestricted,
			gwta: `individual {address: ${DOMAIN_INDIVIDUAL_ADDRESS}} is a {expression: ${DOMAIN_CLASS_EXPRESSION}}`,
			description:
				"An instance check: holds where the reasoner entails ClassAssertion(E X), the record at an address as a member of a class expression, and is refuted where the membership implies two classes an axiom states disjoint, naming the axioms. A membership the records don't entail and don't contradict is unknown, which isn't false in the open world, so the claim fails closed.",
			contract: { products: DOMAIN_CLAIM },
			entails: (terms) => claimEntailment({ individual: valueAt(terms, "address", CLAIM_TERMS), expression: valueAt(terms, "expression", CLAIM_TERMS) }, this.getWorld().domains),
			action: ({ address, expression }) => instanceChecked(this.claimScope(), address, expression),
		},
		everyIsA: {
			readsRecordsAt: Access.unrestricted,
			gwta: `every {sub: ${DOMAIN_CLASS_EXPRESSION}} is a {sup: ${DOMAIN_CLASS_EXPRESSION}}`,
			description:
				"A subsumption check: holds where the ontology entails SubClassOf(E1 E2), that every member of the first class expression is a member of the second, and is refuted where the records entail a member of the first and the two expressions are entailed disjoint. Fails closed otherwise, and its products hold the witness as data: the subsumption that isn't entailed and the entailed members of the first that the second doesn't hold.",
			contract: { products: DOMAIN_CLAIM },
			entails: (terms) => claimEntailment({ sub: valueAt(terms, "sub", CLAIM_TERMS), sup: valueAt(terms, "sup", CLAIM_TERMS) }, this.getWorld().domains),
			action: ({ sub, sup }) => subsumptionChecked(this.claimScope(), sub, sup),
		},
		someOf: {
			readsRecordsAt: Access.unrestricted,
			gwta: `some {expression: ${DOMAIN_CLASS_EXPRESSION}}`,
			description:
				"An instance retrieval: holds where the reasoner entails a named individual as a member of a class expression, which its products name as the witness. Without one the claim is unknown, which isn't false in the open world, so it fails closed.",
			contract: { products: DOMAIN_ENTAILED_MEMBERS },
			entails: (terms) => claimEntailment({ some: valueAt(terms, "expression", CLAIM_TERMS) }, this.getWorld().domains),
			action: ({ expression }) => retrievalChecked(this.claimScope(), expression),
		},
		featureEntails: {
			descriptionMedia: MEDIA_TYPE.markdown,
			readsRecordsAt: Access.unrestricted,
			gwta: `feature {feature: ${DOMAIN_CLAIMED_FEATURE}} entails {claim: ${DOMAIN_CONTRACT_CLAIM}}`,
			description:
				"A claim over a background's contracts: binds each parameter of its steps that an earlier step's products don't supply to a fresh individual of its declared domain, chains the steps' `requires` and `states` in order, and holds where the relations' rules derive the claim, a statement as `relation(variable, …)`, for every value of those domains. It is refuted where a contract states the claim's negation, and unknown otherwise, naming the first fact between the claim's individuals that the chain doesn't derive.",
			contract: { products: DOMAIN_CLAIM },
			action: ({ feature, claim }) => featureClaim(this.getWorld(), this.steppers, reasoner(), feature, claim),
		},
		lineRendersAsWritten: {
			refutedByRead: true,
			readsAt: Access.unrestricted,
			gwta: `line {line: ${DOMAIN_TEXT}} renders from its term as written`,
			description:
				"Parses a line to its statement through the step it resolves to, renders the statement as its canonical line through the same step's pattern, and holds where the line is its canonical line.",
			contract: { products: DOMAIN_LINE_STATEMENT },
			action: ({ line }) => {
				const lines = new StatementLines(this.getWorld(), this.steppers);
				const statement = lines.astOf(line);
				const rendered = lines.lineOf(statement);
				if (rendered === line) return actionOKWithProducts({ line, statement, rendered });
				return actionRefuted(
					`\`${line}\` renders from its statement as \`${rendered}\`. Write the line as its canonical line, or give its step a pattern that renders it as written.`,
				);
			},
		},
		callIsLine: {
			refutedByRead: true,
			contract: {},
			readsAt: Access.unrestricted,
			gwta: `call {method: ${DOMAIN_STEP_METHOD}} with {input: ${DOMAIN_JSON_OBJECT}} is the line {line: ${DOMAIN_TEXT}}`,
			description:
				"Holds where a call made over a transport (a method with its named parameters) and a line parse to the same statement, as a model's tool call and the equivalent line do.",
			action: ({ method, input, line }) => {
				const lines = new StatementLines(this.getWorld(), this.steppers);
				const { call, written, same } = lines.callAndLine(method, input, line);
				if (same) return actionOK();
				return actionRefuted(
					`The call ${method} parses to \`${lines.lineOf(call)}\`, and the line \`${line}\` parses to \`${lines.lineOf(written)}\`, which differ. Give the call the same values as the line.`,
				);
			},
		},
	});
}
