import { OPTION_CATEGORY } from "../lib/domains/base-options.js";
import * as z from "zod";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { QUALIFIER, qualifierPattern } from "../lib/domains/qualifiers.js";
import { OK, VERDICT, type TActionResult } from "../lib/domains/protocol.js";
import { BACKGROUNDS_HEADING, FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import {
	AStepper,
	IHasCycles,
	TStepperStep,
	TFeatureStep,
	IStepperCycles,
	TEndFeature,
	READING,
	STATEMENT_PRODUCTS,
	SCENARIO_HEADING,
	UNTIL_DURATION,
	declareSteps,
	type TArgsOf,
} from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOK, actionOKWithProducts, getStepperOption, actionJudged } from "../lib/domains/util.js";
import { DOMAIN_EARL_OUTCOME, EARL_OUTCOME, EarlOutcomeSchema, type TEarlOutcome } from "../lib/domains/earl.js";
import { outcomeStated } from "../lib/records/pipelines/corrections.js";
import { SourceBasesTextSchema, SourceFileSchema } from "../lib/domains/source-link.js";
import { heldToDomains, refuseUnread } from "../lib/actuality/pipelines/resolver.js";
import { parsedStatement } from "../lib/steps/pipelines/populate-action-args.js";
import {
	DOMAIN_BACKGROUND_NAMES,
	DOMAIN_CLAUSE,
	DOMAIN_DATE,
	DOMAIN_DURATION,
	DOMAIN_LINE_COMMENT,
	LINE_COMMENT_MARK,
	DOMAIN_LINK,
	DOMAIN_NUMBER,
	DOMAIN_PERSISTED_TYPES,
	DOMAIN_STATEMENT,
	DOMAIN_TEXT,
	DOMAIN_FIELD_COMPARISON,
	DOMAIN_TITLE,
	DOMAIN_MEMBER_NAME,
	createEnumDomainDefinition,
} from "../lib/domains/domains.js";
import { provedList, proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import { QuadStore } from "../lib/steps/pipelines/quad-store.js";
import { declaredSources, remoteQuadStore } from "./root.js";
import { requestSigner } from "../lib/domains/session-authority.js";
import { STEP_DEFINITIONS_LIST, STEP_SUMMARIES_LIST, stepDefinitions, stepSummaries } from "../lib/steps/pipelines/discover-steps.js";
import { runRegistry } from "../lib/steps/pipelines/step-registry.js";
import { stepMethodName } from "../lib/steps/domains/step-method.js";
import { SHOW_STEPS_METHOD, WAYPOINTS_AMONG_STEPS } from "../lib/steps/domains/step-discovery.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "../lib/steps/domains/waypoint-call.js";
import { UNITS_GIVEN } from "../lib/steps/domains/contract.js";
import {
	DOMAIN_SOURCE_FILE,
	DOMAIN_STEP_DEFINITIONS,
	DOMAIN_STEP_SUMMARIES,
	SHOW_STEP_DEFINITIONS_LINE,
	SHOW_STEP_DEFINITIONS_METHOD,
	SHOW_STEPS_LINE,
	StepDefinitionsSchema,
	StepSummariesSchema,
	StepValidationSchema,
} from "../lib/steps/domains/step-discovery.js";
import {
	atLeastItems,
	beforeItems,
	countingItems,
	exactlyItems,
	boundTo,
	limitedItems,
	matchingItems,
	orderedItems,
	perFieldItems,
	sinceItems,
	skippedItems,
	whoseItems,
	callerComparison,
	whoseQuery,
	type TListing,
	type TListQuery,
} from "../lib/domains/lists.js";
import {
	actingFor,
	ASSUMING_PLACEHOLDER,
	callAssuming,
	mountedStore,
	nestedAssumingRefusal,
	readCeiling,
	runAsOf,
	runAsOfTime,
	runAssuming,
	runAtStore,
	runBearing,
	runWritingAt,
	shownTo,
	accessBound,
} from "../lib/domains/capability-context.js";
import { readAction, READS_NOTHING_ITSELF, requiredAction } from "../lib/domains/actions.js";
import type { TAsOf } from "../lib/domains/value-schemas.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, type TIndividualAddress, typeCollectionRemedy } from "../lib/domains/references.js";
import { actionRefused, lacksActionRefused, requestRemedy } from "../lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, REMEDY } from "../lib/domains/refusal.js";
import { assumedSetOf } from "../lib/records/pipelines/assertion-sets.js";
import type { TStepContext } from "../lib/steps/domains/stepper.js";
import { validateStep } from "../lib/pipelines/step-validation.js";
import { heldOfCall, writingPrincipal } from "../lib/pipelines/principal.js";
import { conceptComparison } from "../lib/pipelines/concepts.js";
import { AccessQuery, visibilityOrError, VisibilitySchema } from "../lib/domains/access-levels.js";
import { isReadable, readableBy } from "../lib/domains/readable.js";
import { Access, AccessLevelSchema } from "../lib/domains/resources.js";
import { declareDomain } from "../lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";

/** The store `use the store of` mounts: the site that serves it, and the types routed to it. */
const StoreInUseSchema = z.object({ site: z.string(), types: z.array(z.string()) });
/** Product domains of Haibun's own steps. */
const DOMAIN_STEP_VALIDATION = "step-validation";
const DOMAIN_STORE_IN_USE = "store-in-use";
/** What the reads of actuality's declarations do, which their definitions state. */
const SHOW_STEPS_DESCRIPTION = `Lists every step and every waypoint actuality declares: each one's kind, method, pattern and description, the capability it requires, whether its caller may call it and the link to its definition, with every domain and the steppers of the steps. A method names its stepper and a hyphen first. Narrow the list with the matching combinator, as in \`matching "GraphStepper-", ${SHOW_STEPS_LINE}\`, and read the definition of a step you call with ${SHOW_STEP_DEFINITIONS_LINE}. ${WAYPOINTS_AMONG_STEPS}`;
const SHOW_STEP_DEFINITIONS_DESCRIPTION = `Lists the definition of every step and every waypoint actuality declares: each one's kind, its argument and product schemas, whether its caller may call it and the link to its call, with every domain, the concern catalog and the registry's predicates, which a formula names. Read one step's definition with the matching combinator, as in \`matching "Haibun-showSteps", ${SHOW_STEP_DEFINITIONS_LINE}\`; a narrowed read returns only the domains, concerns and predicates its steps name. ${WAYPOINTS_AMONG_STEPS}`;

/** How `ends with` ends a feature. */
/** The refusal of a read of a file the instance doesn't link, whether or not its host holds the file. */
export const sourceNotLinkedRefusal = (path: string, pkg: string): string =>
	`this instance doesn't link a source file ${path} of the package ${pkg}. A step's definition links the source that declares it`;
const DOMAIN_ENDING = "ending";
const ENDING = { ok: "OK", notOk: "not OK" } as const;
declare module "../lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_ENDING]: (typeof ENDING)[keyof typeof ENDING];
	}
}

/** The option that states the access level of the source files an instance serves. */
export const SOURCES_LEVEL = "SOURCES_LEVEL";

class Haibun extends AStepper implements IHasCycles {
	description = "Core steps for features, scenarios, backgrounds, and prose";

	steppers: AStepper[] = [];
	options = {
		SOURCE_BASES: {
			base: OPTION_CATEGORY.hosts,
			desc: 'The base IRI of the repository of each package whose steps a step definition links, by a prefix of the package\'s name, as JSON, such as {"@haibun/": "https://github.com/withhaibun/haibun/blob/main/"}. Unset, a step\'s source link is the address where this instance serves the file',
			parse: (input: string) => {
				const parsed = SourceBasesTextSchema.safeParse(input);
				return parsed.success ? { result: input } : { parseError: `SOURCE_BASES isn't a JSON object of package prefixes and IRIs: ${z.prettifyError(parsed.error)}` };
			},
		},
		[SOURCES_LEVEL]: {
			base: OPTION_CATEGORY.run,
			desc: `The access level of the source files the instance serves, those its declarations name and the features, modules, documents and rule sets git lists: ${Access.unrestricted} where its checkouts are public, so a page without a key opens them`,
			default: Access.confidential,
			parse: visibilityOrError,
		},
	};

	/** The verdict of the statement that the assertions of `subject` against `test` the caller reads state `outcome` (`outcomeVerdict`). */
	private async statesOutcome(subject: string, outcome: TEarlOutcome, test: string): Promise<TActionResult> {
		const { verdict, stated } = await outcomeStated(this.getWorld().shared.getStore(), subject, test, outcome);
		const said =
			verdict === VERDICT.unknown ? `no assertion of ${subject} the caller reads states ${test}` : `the assertions of ${subject} against ${test} state ${stated.join(" and ")}`;
		return actionJudged(verdict, said);
	}

	/** Opens the context of `assuming {set}, {statements}` at `featureStep`: reads the set at the caller's level, checks that each
	 *  statement is a read, and runs each call of the statements under the set as a caller that holds the read at the caller's level and
	 *  the actions of the combinators and the waypoints the statements read through. Returns the refusal of a set the caller doesn't read,
	 *  of a statement that isn't a read, and of an assuming inside another. */
	private async assumingContext(address: TIndividualAddress, featureStep: TFeatureStep): Promise<TStepContext> {
		const outer = callAssuming();
		if (outer !== undefined) throw nestedAssumingRefusal(outer);
		const readsThrough = this.readsThrough(featureStep, ASSUMING_PLACEHOLDER.statements);
		const assumed = await assumedSetOf(this.getWorld().shared.getStore(), address);
		const held = await readsThrough();
		return <T>(run: () => Promise<T>) => runAssuming(assumed, held, run);
	}

	/** Checks that each statement the placeholder `name` of `featureStep` holds is a read, and returns the read of the actions a call of them holds. Throws the refusal of a
	 *  statement that isn't a read. */
	// X-DECISION: the call holds the read of the caller's ceiling (`readCeiling`) and the actions its statements read through, of those its caller holds, so a hypothesis or a
	// stated time doesn't widen what a caller, such as another host's, may do.
	private readsThrough(featureStep: TFeatureStep, name: string): () => Promise<string[]> {
		const through = refuseUnread(featureStep.in, name, parsedStatement(featureStep, name), this.steppers);
		const listed = [readAction(readCeiling()), ...through.map(({ action }) => requiredAction(action.stepperName, action.actionName, action.step))];
		return () => heldOfCall(this.getWorld(), listed);
	}

	/** Opens the context of `as of {asOf}, {statement}`. A stated time is one the caller chooses, so its statements are reads: no caller writes what a rule allows
	 *  at a later time by stating that time. */
	private async asOfContext(asOf: TAsOf, featureStep: TFeatureStep): Promise<TStepContext> {
		if (typeof asOf !== "string") return <T>(run: () => Promise<T>) => runAsOf(asOf, run);
		const held = await this.readsThrough(featureStep, QUALIFIER.asOf.statement)();
		return <T>(run: () => Promise<T>) => runAsOfTime(asOf, held, run);
	}

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		const bases = getStepperOption(this, "SOURCE_BASES", world);
		world.runtime.declaredSources = declaredSources(steppers, bases === undefined ? {} : SourceBasesTextSchema.parse(String(bases)), world);
	}
	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: {
				useStoreAt: "use the store of",
				onHost: "on host",
				showSteps: "show steps",
				showStepDefinitions: "show step definitions",
				showSource: "show the source",
				matching: "matching",
				counting: "counting",
				limitedTo: "limited to",
				orderedBy: "ordered by",
				orderedByDescending: "ordered by descending",
				skipping: "skipping",
				limitedPer: "limited to per",
				whose: "whose",
				exactly: "exactly",
				atLeast: "at least",
				since: "since",
				before: "before",
				asOf: "as of",
				atAccess: "at access",
				assuming: "assuming",
				statesOutcome: "states against",
				atStore: "at store",
				bearing: QUALIFIER.bearing.phrase,
				forEach: "for each of",
				validateStep: "validate step",
				until: "until within",
				backgrounds: BACKGROUNDS_HEADING,
				nothing: "pass",
				feature: FEATURE_HEADING.feature,
				scenario: FEATURE_HEADING.scenario,
				endsWith: "ends with",
				pause: "pause for",
				comment: "comment",
			},
			domains: [
				declareDomain({
					selectors: [DOMAIN_STEP_SUMMARIES],
					schema: StepSummariesSchema,
					list: STEP_SUMMARIES_LIST,
					description: "Every step, with whether a caller may call it, every domain and the steppers of the steps",
				}),
				declareDomain({
					selectors: [DOMAIN_STEP_DEFINITIONS],
					schema: StepDefinitionsSchema,
					list: STEP_DEFINITIONS_LIST,
					description: "The definition of every step, with whether a caller may call it, every domain, the concern catalog and the registry's predicates",
				}),
				declareDomain({ selectors: [DOMAIN_SOURCE_FILE], schema: SourceFileSchema, description: "A source file this instance links, with its text" }),
				declareDomain({ selectors: [DOMAIN_STEP_VALIDATION], schema: StepValidationSchema, description: "Whether a line resolves to exactly one step, and which" }),
				declareDomain({
					selectors: [DOMAIN_STORE_IN_USE],
					schema: StoreInUseSchema,
					description: "The store `use the store of` mounts, and the types routed to it",
					descriptionMedia: MEDIA_TYPE.markdown,
				}),
				{
					...createEnumDomainDefinition({ name: DOMAIN_ENDING, values: Object.values(ENDING), description: "How `ends with` ends a feature: OK or not OK" }),
					descriptionMedia: MEDIA_TYPE.markdown,
				},
				createEnumDomainDefinition({ name: DOMAIN_EARL_OUTCOME, values: Object.values(EARL_OUTCOME), description: "An EARL outcome (earl:OutcomeValue)" }),
			],
		}),
		featureEnded: ({ shouldClose }: TEndFeature) => {
			// A federated source or a mounted remote store (`use the store of`, `federate graph reads`) holds a connection scoped
			// to the feature. The world store drops each one when the feature closes, so the next feature's reads don't call a closed peer.
			if (!shouldClose) return;
			const store = this.getWorld().shared.getStore();
			if (store instanceof QuadStore) store.dropRemoteConnections();
		},
	};

	/** A read of actuality's declarations, which every caller may make before it reads any step's declaration. */
	private declarationRead(gwta: string, description: string, domain: string, read: () => Record<string, unknown>) {
		return {
			readsAt: Access.unrestricted,
			gwta,
			description,
			descriptionMedia: MEDIA_TYPE.markdown,
			contract: { products: domain },
			action: () => actionOKWithProducts(read()),
		} as const satisfies TStepperStep;
	}

	/** A list combinator: a read that proves its statement and returns the statement's products with the list its listing makes
	 *  of the list they hold. Each step the statement holds is gated as it runs. */
	private listCombinator<const P extends string>(
		gwta: P,
		description: string,
		stage: { transformsList(values: TArgsOf<P>): TListing; listQuery?(values: TArgsOf<P>): TListQuery; resolvesValues?(values: TArgsOf<P>): Promise<TArgsOf<P>> },
	) {
		return {
			readsRecordsAt: Access.unrestricted,
			gwta,
			description,
			contract: { products: STATEMENT_PRODUCTS },
			...stage,
			action: ({ statement }: { statement: TFeatureStep[] }, featureStep: TFeatureStep) => proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, statement),
		} as const satisfies TStepperStep;
	}

	steps = declareSteps({
		useStoreAt: {
			gwta: `use the store of {where: ${DOMAIN_LINK}} for {types: ${DOMAIN_PERSISTED_TYPES}}`,
			readsQualifiers: ["signingAs"],
			description:
				"Mounts another instance's store at the link, routing the stated persisted types to it so their records are held there. It returns the store's site and the routed types, and refuses where the world store can't register a backing store, and for types without each type that owns them or that they own.",
			// Mounting moves every record of the routed types into the new store, so the step writes the types it gives it whole.
			contract: { products: DOMAIN_STORE_IN_USE, changes: [UNITS_GIVEN] },
			// Mounts another instance's store for the given types. RemoteQuadStore sends writes and reads of those types over
			// the capability-gated store surface, so the serving site's store holds those records instead of this instance's
			// store. Each record has one store. requestSigner signs each call with actuality's invoker, under a delegation
			// the serving site issued to this process.
			action: async ({ where, types: graphs }) => {
				const store = this.getWorld().shared.getStore();
				if (!(store instanceof QuadStore)) return actionNotOK("use the store of: the world store does not support backing registration");
				const remote = remoteQuadStore({ url: where, sign: requestSigner(this.getWorld().runtime, mountedStore), graphs, requiredReferences: store.requiredReferences });
				const site = await remote.connect();
				await store.registerStore(remote, graphs);
				return actionOKWithProducts({ site, types: graphs });
			},
		},

		onHost: {
			gwta: qualifierPattern(QUALIFIER.onHost),
			readsQualifiers: ["signingAs"],
			description:
				"Proves the statement at the host by the host's id: each step of the statement, with the contexts and combinators it states, is sent to that host, which opens each context against its own store under the caller's verified call. A waypoint's outcome is applied here, with the lines of its proof sent to the host. It returns the statement's products.",
			// A proof judges the step by its statement, but the step itself is a write: it requires its own action, and it is dispatched and recorded as one.
			purityOfStatement: true,
			contract: { actionType: OUTSIDE_ACTION.send, products: STATEMENT_PRODUCTS, changes: [] },
			action: ({ hostId, statement }, featureStep) => {
				return proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, statement, hostId);
			},
		},

		showSteps: this.declarationRead(SHOW_STEPS_LINE, SHOW_STEPS_DESCRIPTION, DOMAIN_STEP_SUMMARIES, () => stepSummaries(this.getWorld(), runRegistry(this.getWorld()), shownTo())),
		showStepDefinitions: this.declarationRead(SHOW_STEP_DEFINITIONS_LINE, SHOW_STEP_DEFINITIONS_DESCRIPTION, DOMAIN_STEP_DEFINITIONS, () =>
			stepDefinitions(this.getWorld(), runRegistry(this.getWorld()), shownTo()),
		),
		showSource: {
			readsAt: Access.unrestricted,
			gwta: `show the source {path: ${DOMAIN_TEXT}} of {package: ${DOMAIN_TEXT}}`,
			description:
				"Returns the text of a source file this instance links: a feature, module, document or rule set that git lists in a checkout the instance was loaded from. The path is from the top of its repository, and the package is the one that holds the file, as a source link states them. The step refuses any other file, and a caller that doesn't read the level the option SOURCES_LEVEL states of the sources.",
			contract: { products: DOMAIN_SOURCE_FILE },
			action: ({ path, package: pkg }) => {
				const level = VisibilitySchema.parse(getStepperOption(this, SOURCES_LEVEL, this.getWorld()));
				if (!isReadable(readableBy(accessBound(), AccessQuery.all), { level }, () => false)) return lacksActionRefused(readAction(level));
				const source = this.getWorld().runtime.declaredSources?.read({ package: pkg, path });
				if (source === undefined)
					return actionRefused({ cause: REFUSAL_CAUSE.invalid, field: "path", issue: sourceNotLinkedRefusal(path, pkg) }, { do: REMEDY.call, step: SHOW_STEP_DEFINITIONS_METHOD });
				return actionOKWithProducts(source);
			},
		},
		matching: this.listCombinator(
			`matching {text: ${DOMAIN_TEXT}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the items of the statement's list that hold every word of the text, each in one of their values, compared without regard to case, and counts them. A word added to the text narrows the items.",
			{ transformsList: ({ text }) => matchingItems(text) },
		),
		counting: this.listCombinator(
			`counting {statement: ${DOMAIN_CLAUSE}}`,
			"Returns how many items the statement's list holds, and whether that count is a floor, without the items.",
			{ transformsList: () => countingItems },
		),
		limitedTo: this.listCombinator(
			`limited to {count: ${DOMAIN_NUMBER}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the first items of the statement's list, up to the count. The count of the whole list stays.",
			{ transformsList: ({ count }) => limitedItems(count), listQuery: ({ count }) => ({ limit: count }) },
		),
		orderedBy: this.listCombinator(
			`ordered by {field: ${DOMAIN_TEXT}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Orders the items of the statement's list by the values of a field they hold, as a graph read orders them: numbers by size and any other value by its text, with an item that doesn't hold the field first.",
			{ transformsList: ({ field }) => orderedItems(field, false), listQuery: ({ field }) => ({ order: { field, descending: false } }) },
		),
		orderedByDescending: this.listCombinator(
			`ordered by {field: ${DOMAIN_TEXT}} descending, {statement: ${DOMAIN_CLAUSE}}`,
			"Orders the items of the statement's list by the values of a field they hold, the greatest first, with an item that doesn't hold the field last.",
			{ transformsList: ({ field }) => orderedItems(field, true), listQuery: ({ field }) => ({ order: { field, descending: true } }) },
		),
		skipping: this.listCombinator(
			`skipping {count: ${DOMAIN_NUMBER}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the items of the statement's list after the first, up to the count. The count of the whole list stays.",
			{ transformsList: ({ count }) => skippedItems(count), listQuery: ({ count }) => ({ skip: count }) },
		),
		limitedPer: this.listCombinator(
			`limited to {count: ${DOMAIN_NUMBER}} per {field: ${DOMAIN_TEXT}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the first items of the statement's list for each value of a field they hold, up to the count, and counts what it keeps, so a count of 1 for each value counts the values.",
			{ transformsList: ({ count, field }) => perFieldItems(count, field) },
		),
		whose: this.listCombinator(
			`whose {field: ${DOMAIN_TEXT}} {comparison: ${DOMAIN_FIELD_COMPARISON}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the items of the statement's list whose value of a field, or of a field path such as record.hasBody, compares with a value, and counts them: matches holds the text without regard to case, is equals it, falls under equals a concept, a narrower concept or an exact match of either, and is more than and is less than order by it, numbers by size and any other value by its text.",
			{
				// U-DECISION (reactions-and-tags step 6): the step resolves the caller and expands a concept as it runs, so a store's read compares the field with their ids.
				resolvesValues: async (values) => ({
					...values,
					comparison: await conceptComparison(this.getWorld().shared.getStore(), callerComparison(values.comparison, writingPrincipal(this.getWorld()))),
				}),
				transformsList: ({ field, comparison }) => whoseItems(field, comparison),
				listQuery: ({ field, comparison }) => whoseQuery(field, comparison),
			},
		),
		exactly: this.listCombinator(
			`exactly {count: ${DOMAIN_NUMBER}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Returns the statement's list where it holds exactly the count of items, and is refused with the count it holds otherwise. Under until, it waits for the count.",
			{ transformsList: ({ count }) => exactlyItems(count) },
		),
		atLeast: this.listCombinator(
			`at least {count: ${DOMAIN_NUMBER}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Returns the statement's list where it holds at least the count of items, and is refused with the count it holds otherwise. Whether a list that was read in part holds that many is unknown. Under until, it waits for the count.",
			{ transformsList: ({ count }) => atLeastItems(count) },
		),
		since: this.listCombinator(
			`since {time: ${DOMAIN_DATE}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the records of the statement's list whose time is at or after the time, and counts them. A list that doesn't state its items' time is refused.",
			{ transformsList: ({ time }) => sinceItems(time) },
		),
		before: this.listCombinator(
			`before {time: ${DOMAIN_DATE}}, {statement: ${DOMAIN_CLAUSE}}`,
			"Keeps the records of the statement's list whose time is before the time, and counts them. A list that doesn't state its items' time is refused.",
			{ transformsList: ({ time }) => beforeItems(time) },
		),

		asOf: {
			readsRecordsAt: Access.unrestricted,
			gwta: qualifierPattern(QUALIFIER.asOf),
			description:
				"Proves the statement as of a step of actuality, so a read the statement makes that reads actuality at a step, such as the affordances, reads it at that step; or as of a time, so a comparison with the time of verification compares with that time. A statement proved as of a time is a read.",
			contract: { products: STATEMENT_PRODUCTS },
			reading: READING.within,
			context: ({ asOf }, featureStep) => this.asOfContext(asOf, featureStep),
		},
		atAccess: {
			capability: READS_NOTHING_ITSELF,
			gwta: qualifierPattern(QUALIFIER.atAccess),
			description:
				"Proves the statement with each new record a step derives stored at the access level stated, where the step's input doesn't state the record's level. The level is as stated even where the step reads an argument at a more confidential one. A record a caller states writes the level it states, and a held record writes the level it is held at. The record's type and the caller's capability still bound the level, so a statement isn't written wider than its caller may write.",
			contract: { products: STATEMENT_PRODUCTS, changes: [] },
			reading: READING.within,
			context: ({ accessLevel }) => Promise.resolve(<T>(run: () => Promise<T>) => runWritingAt(AccessLevelSchema.parse(accessLevel), run)),
		},
		assuming: {
			gwta: `assuming {${ASSUMING_PLACEHOLDER.set}: ${DOMAIN_INDIVIDUAL_ADDRESS}}, {${ASSUMING_PLACEHOLDER.statements}: ${DOMAIN_STATEMENT}}`,
			description:
				"Proves the statements under the hypothesis an AssertionSet states: each read of EARL assertions returns the set's members as assertions, in addition to the stored ones or in place of those of the same subject and test case, as the set's mode states. The statements are reads, run as a caller that holds read actions alone, write no record and aren't recorded. Refuses a set the caller doesn't read, and an assuming inside another.",
			readsRecordsAt: Access.unrestricted,
			contract: { products: { of: ASSUMING_PLACEHOLDER.statements } },
			reading: READING.within,
			assumes: true,
			context: ({ set }, featureStep) => this.assumingContext(set, featureStep),
		},
		statesOutcome: {
			gwta: `{subject: ${DOMAIN_TEXT}} states {outcome: ${DOMAIN_EARL_OUTCOME}} against {test: ${DOMAIN_TEXT}}`,
			// X-DECISION: the approved pattern starts with its placeholder, so it is a fallback, as `{record} is stale` is, and a line such
			// as `not that {subject} states {outcome} against {test}` is the negation's.
			fallback: true,
			description:
				"Holds where the EARL assertions of the subject and the test case the caller reads state the outcome, of the assertions that prevail: a manual one over an automatic one. Is refuted where they state another outcome, unknown where none states the test, and a contradiction where the prevailing assertions state different outcomes. Under assuming, it reads the set's members with the stored assertions.",
			readsRecordsAt: Access.unrestricted,
			contract: {},
			action: async ({ subject, outcome, test }) => this.statesOutcome(String(subject), EarlOutcomeSchema.parse(outcome), String(test)),
		},
		atStore: {
			gwta: qualifierPattern(QUALIFIER.atStore),
			description: "Proves the statement against the named store instead of the default store, keeping the caller's capabilities and access bounds.",
			contract: { actionType: OUTSIDE_ACTION.send, products: STATEMENT_PRODUCTS, changes: [] },
			reading: READING.within,
			context: ({ store }) => Promise.resolve(<T>(run: () => Promise<T>) => runAtStore(String(store), run)),
		},
		bearing: {
			capability: READS_NOTHING_ITSELF,
			gwta: qualifierPattern(QUALIFIER.bearing),
			description:
				"Proves the statement with each HTTP request its steps make sending the token as a bearer token (RFC 6750), in place of an Authorization header an earlier step set. A request after the statement doesn't send it, so one service's key doesn't reach another service. Events and records state the token obscured.",
			contract: { products: STATEMENT_PRODUCTS, changes: [] },
			reading: READING.within,
			context: ({ token }) => Promise.resolve(<T>(run: () => Promise<T>) => runBearing(String(token), run)),
		},
		forEach: {
			capability: READS_NOTHING_ITSELF,
			gwta: `for each {what: ${DOMAIN_MEMBER_NAME}} of {list: ${DOMAIN_STATEMENT}}: {statement: ${DOMAIN_STATEMENT}}`,
			description:
				"Proves the statement after the colon for each item of the list's statement, as its combinators make the list, with the item bound to the variable: its id, and each of its fields as variable.field. Holds where the statement holds for every item, and is refused with the first item's refusal otherwise.",
			contract: { changes: [] },
			action: async ({ what, list, statement }, featureStep) => {
				const ctx = stepperContext(this.getWorld(), this.steppers);
				const read = await provedList(ctx, featureStep, list);
				if ("failure" in read) return read.failure;
				for (const item of read.list.items) {
					const proved = await proveStatements(ctx, boundTo(featureStep, what, item), statement);
					if (!proved.ok) return proved;
				}
				return OK;
			},
		},

		validateStep: {
			readsAt: Access.unrestricted,
			gwta: `validate step {text: ${DOMAIN_TEXT}}`,
			description:
				"Whether a line resolves to exactly one of the steps the caller may call, and which method that step is, with the reading of each value whose domain states one and, for a claim, the reasoning task, the axiom in OWL 2 functional and Manchester syntax and the entailment in DL notation; otherwise why the line doesn't resolve to one of them or resolves to more than one.",
			contract: { products: DOMAIN_STEP_VALIDATION },
			action: ({ text }) => {
				const validation = validateStep(text, this.steppers, shownTo(), actingFor() !== undefined);
				const domains = this.getWorld().domains;
				if ("error" in validation) {
					const complete = validation.refused === undefined ? undefined : domains[validation.refused.domain]?.completions;
					const completions = complete === undefined || validation.refused === undefined ? [] : complete(validation.refused.term);
					// A term that a domain refuses opens the domain, which states the values it takes, and a line that no step matches leads to the list of steps.
					const unresolved = validation.refused === undefined ? { do: REMEDY.call, step: SHOW_STEPS_METHOD } : typeCollectionRemedy(validation.refused.domain);
					const remedy = validation.lacks === undefined ? unresolved : requestRemedy(validation.lacks);
					return actionOKWithProducts({ valid: false, error: validation.error, completions, remedy });
				}
				const { stepperName, actionName, stepValuesMap, step } = validation.action;
				// A line that states a waypoint's outcome is ensured by that outcome, since a call of `apply` by name doesn't hold the line that picks its rule.
				if (step.rule !== undefined) return actionOKWithProducts({ valid: true, method: WAYPOINT_ENSURE_METHOD, values: { [WAYPOINT_OUTCOME_PARAM]: text }, readings: {} });
				const stated = stepValuesMap === undefined ? [] : Object.entries(stepValuesMap);
				const values = Object.fromEntries(stated.map(([name, value]) => [name, value.term]));
				const readings = Object.fromEntries(
					stated.flatMap(([name, { domain, term }]) => {
						const read = domains[domain]?.reading;
						return read === undefined ? [] : [[name, read(term)]];
					}),
				);
				const entailment = step.entails?.(new Map(Object.entries(values)));
				return actionOKWithProducts({ valid: true, method: stepMethodName(stepperName, actionName), values, readings, ...(entailment === undefined ? {} : { entailment }) });
			},
		},

		until: {
			capability: READS_NOTHING_ITSELF,
			descriptionMedia: MEDIA_TYPE.markdown,
			description: 'Proves the statements again until they hold, and is refuted where they haven\'t held within the duration, e.g. `until passes within "2s"`: ◇≤d P.',
			gwta: `until {statements:${DOMAIN_STATEMENT}} within {${UNTIL_DURATION}: ${DOMAIN_DURATION}}`,
			contract: { changes: [] },
			reading: READING.until,
		},

		backgrounds: {
			gwta: `${BACKGROUNDS_HEADING}: {names: ${DOMAIN_BACKGROUND_NAMES}}`,
			description:
				"Proves the lines of the named backgrounds, which the line holds parsed one level below it, so the backgrounds' steps and waypoints apply in the feature. It refuses where a background name doesn't resolve to a single feature or the lines fail.",
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: async (_names, featureStep) => {
				const world = this.getWorld();
				const lines = heldToDomains(this.steppers, parsedStatement(featureStep, "names"));
				const result = await proveStatements(stepperContext(world, this.steppers), featureStep, lines);
				return result.ok ? OK : { ...result, errorMessage: `backgrounds failed: ${result.errorMessage}` };
			},
		},
		nothing: {
			exact: "",
			capability: READS_NOTHING_ITSELF,
			description: "Matches a blank line or one that holds only a comment, and passes.",
			contract: { changes: [] },
			action: () => OK,
		},
		prose: { prose: true, description: "Matches a prose line, a sentence that a step's pattern doesn't match, and passes.", action: () => OK },

		feature: {
			gwta: `${FEATURE_HEADING.feature}: {feature: ${DOMAIN_TITLE}}`,
			description: "Heads a feature, setting its title in actuality so the lines that follow are part of it.",
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: ({ feature }) => {
				this.getWorld().runtime.feature = feature;
				return OK;
			},
		},
		scenario: {
			gwta: SCENARIO_HEADING,
			description:
				"Heads a scenario. A heading that starts with Pending states a requirement the steppers don't provide yet: its lines don't resolve or run, and actuality's summary counts the scenario as pending until its heading is Scenario:.",
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: ({ scenario }) => {
				this.getWorld().runtime.scenario = scenario;
				return OK;
			},
		},
		endsWith: {
			gwta: `ends with {result: ${DOMAIN_ENDING}}`,
			description: "Ends the feature with the stated result: it passes where the result is OK and fails where the result is not OK.",
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: ({ result }) => (result === ENDING.ok ? actionOK() : actionNotOK(`the feature states that it ends with ${result}, so this step fails`)),
		},
		pause: {
			descriptionMedia: MEDIA_TYPE.markdown,
			description: 'Pause for a duration. Accepts seconds or milliseconds with an optional space, e.g. `pause for "2s"` or `pause for "30 ms"`.',
			gwta: `pause for {duration: ${DOMAIN_DURATION}}`,
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			action: async ({ duration }) => {
				await this.getWorld().clock.wait(duration);
				return OK;
			},
		},
		comment: {
			capability: READS_NOTHING_ITSELF,
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `${LINE_COMMENT_MARK}{comment: ${DOMAIN_LINE_COMMENT}}`,
			description: "Matches a line's `;;` comment and passes.",
			contract: { changes: [] },
			action: () => OK,
		},
	});
}
export default Haibun;
