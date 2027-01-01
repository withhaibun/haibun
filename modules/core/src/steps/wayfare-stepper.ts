import {
	SAVED_DECLARATION_DOMAIN,
	SAVED_DECLARATION_LABEL,
	SAVED_DECLARATION_LEVEL,
	SavedDeclarationSchema,
	actionsOfSaved,
	linesAllowed,
	originPath,
	sameLines,
	savedDeclarationDomainDefinition,
	type TSavedDeclaration,
} from "../lib/domains/saved-declaration.js";
import { DeclarationOriginSchema, ORIGIN_IN, originSaid, originSource, type TDeclarationOrigin } from "../lib/domains/declared-at.js";
import { refusalError, CausedRefusal, refusedResult } from "../lib/transport/domains/rpc-wire.js";
import { fieldRefusal } from "../lib/domains/refusal-terms.js";
import { unheldRefusal } from "../lib/domains/references.js";
import { TypeDeclarations, UnwrittenDeclarations } from "../lib/actuality/pipelines/declared-types.js";
import { VARIABLES_ACTIONS } from "./domains/variables-actions.js";
import {
	AStepper,
	IHasCycles,
	TFeatureStep,
	IStepperCycles,
	CycleWhen,
	READING,
	ruleStatedAt,
	type TStatedRule,
	type TWaypointRule,
	type TResolvedFeature,
	type TAfterStepResult,
	declareSteps,
	type TStepContext,
} from "../lib/steps/domains/stepper.js";
import { runSteppers, type TWorld } from "../lib/actuality/domains/world.js";
import { recordTime } from "../lib/actuality/domains/record-time.js";
import { OK } from "../lib/domains/protocol.js";
import { actionNotOK, actionOKWithProducts, getActionable, errorDetail, getStepTerm } from "../lib/domains/util.js";
import type { TActionResult } from "../lib/domains/protocol.js";
import { holdParsedRule, parsedRule, unresolvedParsedAgain, type TParseRuleLine } from "../lib/actuality/pipelines/stated-rules.js";
import { parsedStatement } from "../lib/steps/pipelines/populate-action-args.js";
import { DOMAIN_CLAUSE, DOMAIN_STATEMENT, DOMAIN_STATEMENT_LINES, DOMAIN_STEPPER_NAME, DOMAIN_TITLE } from "../lib/domains/domains.js";
import { Resolver, featureStepOfStatement, heldToDomains } from "../lib/actuality/pipelines/resolver.js";
import { proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import { assertedWaypointVerdict, proveWaypoint } from "../lib/actuality/pipelines/prove-waypoint.js";
import { gateOf, gatedRules } from "../lib/actuality/pipelines/waypoint-gate.js";
import type { TFeatureEntry, TLintFinding, TWaypointEntry } from "../lib/domains/goal-resolution.js";
import { phraseParts } from "../lib/steps/domains/phrase.js";
import { WAYPOINT_LABEL_PATTERN, WAYPOINT_PROOF_PART, WAYPOINT_WITH_PROOF_PATTERN, waypointPattern, type TWaypointDeclared } from "../lib/steps/domains/waypoint-pattern.js";
import { statementOf, waypointDeclared } from "../lib/steps/pipelines/statement-asts.js";
import { refDomainKey } from "../lib/domains/domains.js";
import { WAYFARE_ACTIONS } from "./domains/wayfare-actions.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "../lib/steps/domains/waypoint-call.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { latestAssertionOfTests } from "../lib/records/pipelines/corrections.js";
import { waypointTestCase } from "../lib/domains/earl.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { packageOf } from "./root.js";
import { FEATURE_HEADING, FEATURE_HEADING_LINE, WAYFARE_HEADING_LINE } from "../lib/domains/feature-headings.js";
import { itemAt } from "../lib/domains/item-at.js";
import { refuseWaypointCycles } from "../lib/actuality/pipelines/waypoint-cycles.js";
import {
	chainLint,
	featureEntries,
	featuresReach,
	heldFeatureWaypoints,
	type TFeaturesReach,
	waypointRelations,
	writeUnheldFeatureWaypoints,
} from "../lib/actuality/pipelines/feature-chain.js";
import { actionsApart, provedLater, savedLinesContext, STATEMENTS_FIELD } from "../lib/actuality/pipelines/saved-lines.js";
import { featureWaypointsDomainDefinition } from "../lib/actuality/domains/feature-waypoints.js";
import { WaypointQueries } from "../lib/actuality/pipelines/waypoint-queries.js";
import { STANDING_QUERY_LABEL, standingQueryDomainDefinition } from "../lib/records/domains/invalidation.js";
import { runWritingOf } from "../lib/records/domains/engine-writes.js";
import { SAVED_DECLARATION_UPDATES } from "../lib/records/domains/saved-declaration-updates.js";
import { QUEUE_UPDATES } from "../lib/records/domains/queue-updates.js";
import { recordChange } from "../lib/steps/domains/contract.js";
import { WRITE_VERB } from "../lib/records/domains/unit.js";
import { AccessQuery } from "../lib/domains/access-levels.js";
import { capabilityAllows } from "../lib/domains/actions.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";

/** The fields of a saved declaration a refusal of its save names. */
const SAVED_FIELD = { statements: STATEMENTS_FIELD, origin: "origin" } as const;

/** The refusal of a saved declaration's statements, with the remedy that edits them. */
const statementsRefused = (issue: string): CausedRefusal => refusalError(fieldRefusal(SAVED_FIELD.statements, issue));

/** The report of a saved declaration that an instance starts without, since what it states is refused. */
export const savedUnappliedWarning = ({ id, origin }: Pick<TSavedDeclaration, "id" | "origin">, reason: string): string =>
	`the saved declaration "${id}", stated at ${originSaid(origin)}, isn't applied, because this instance refuses it: ${reason}. Its record is kept. Remove the record, or change what it conflicts with and start again`;

/** A saved declaration with the step each of its statements resolves to, in order. */
type TResolvedDeclaration = { declaration: TSavedDeclaration; steps: readonly TFeatureStep[] };
/** The waypoint a saved declaration states: its outcome, the steps of its proof where its waypoint line states one, and its wayfare's steps. */
type TSavedWaypointParts = { outcome: string; proof: readonly TFeatureStep[]; wayfare: readonly TFeatureStep[] };
/** The library of a saved waypoint's rule. */
const SAVED = "saved";
/** The directory of the backgrounds. A waypoint a background states applies in every feature. */
const BACKGROUNDS = "backgrounds/";

/** A wayfare's lines by their index: its `Wayfare:` line, the waypoint lines that state its rules, and its last line. */
type TWayfareBlock = { start: number; waypoints: number[]; end: number };
const blocksOfLines = new WeakMap<readonly string[], TWayfareBlock[]>();

/** Each wayfare that a feature's lines state, read once for each list of lines. A wayfare runs from its `Wayfare:` line to
 *  its last waypoint, or to the line before the next heading where it doesn't state a waypoint. */
function wayfareBlocks(lines: readonly string[]): TWayfareBlock[] {
	const held = blocksOfLines.get(lines);
	if (held !== undefined) return held;
	const blocks: TWayfareBlock[] = [];
	let open: { start: number; waypoints: number[] } | undefined;
	const close = (before: number) => {
		const last = open?.waypoints.at(-1);
		if (open !== undefined) blocks.push({ ...open, end: last === undefined ? before : last });
		open = undefined;
	};
	for (const [at, raw] of lines.entries()) {
		const line = getActionable(raw);
		if (FEATURE_HEADING_LINE.test(line)) {
			close(at - 1);
			if (WAYFARE_HEADING_LINE.test(line)) open = { start: at, waypoints: [] };
		} else if (open !== undefined && waypointDeclared(line) !== undefined) open.waypoints.push(at);
	}
	close(lines.length - 1);
	blocksOfLines.set(lines, blocks);
	return blocks;
}

/** The start of the message for a step whose after-every step of a stepper failed: it names the stepper. */
export const afterEveryFailedStart = (stepperName: string): string => `a step run after every ${stepperName} step failed`;

/** The message for a waypoint that two lines state: it names the outcome and where each line states it. */
/** The word of the step that proves a waypoint's outcome, and its line for `outcome`. */
const ENSURE = "ensure";
export const ensureLine = (outcome: string): string => `${ENSURE} ${outcome}`;

export const waypointStatedTwiceRefusal = (outcome: string, first: string, second: string): string =>
	`the waypoint "${outcome}" is stated at ${first} and at ${second}; state each waypoint once`;

/** The message for a waypoint under a wayfare whose title is empty, which is the wayfare's description: it names the waypoint and where it is. */
export const untitledWayfareRefusal = (written: string, at: string): string =>
	`the waypoint "${written}" at ${at} is under a wayfare without a title, which is its description. Title the wayfare's line, as ${FEATURE_HEADING.wayfare}: {what it does}.`;

/** A waypoint's outcome as written, and its pattern, in which each placeholder that
 *  doesn't name a domain takes a waypoint argument. */
function outcomePattern(outcome: string): Pick<TStatedRule, "outcome" | "pattern"> {
	return { outcome, pattern: waypointPattern(outcome) };
}

/**
 * Holds a waypoint's rule from each `waypoint` line of a wayfare and each saved waypoint, and the rules over step records that
 * `after every` states. A line that unifies with a rule's outcome resolves to the `apply` step, which holds the rule. The logic
 * engine proves `ensure H` as P ∨ (¬P ∧ [A]P): either the proof P holds, or the wayfare A runs and then P holds.
 */
export class WayfareStepper extends AStepper implements IHasCycles {
	description = "Define and reuse wayfares with waypoints and proofs";

	steppers: AStepper[] = [];
	/** Each rule a waypoint states, as it states it. A feature's rule applies in that feature, and a background's or a saved one in every
	 *  feature. Each is read through its parsed lines (`parsedRule`). */
	private rules: TStatedRule[] = [];
	/** How the statement of each `after every` rule is proved after a step, by the rule. */
	private readonly laterProofs = new WeakMap<TStatedRule, TStepContext>();
	/** The feature whose lines resolve or run, whose rules apply. */
	private feature = "";
	/** Whether the saved waypoints' rules are stated. The first feature's start states them from their records, and a waypoint
	 *  saved after that states its rule as it is saved. */
	private savedStated = false;
	// X-DECISION: a feature's store opens without the records an earlier feature wrote where the store is held in memory, so the stepper
	// holds the record of each feature's waypoints from the features' load and writes each one the store doesn't hold as each feature
	// starts; the affordances read them from the store.
	/** The feature that starts, and whether its waypoints' gate has been read: the gate reads after the feature's first line, which is its heading. */
	private gate: { resolved: TResolvedFeature; read: boolean } | undefined;
	/** What the lines of this actuality's features reach, read as the features load. */
	private reached: TFeaturesReach = { records: [], unreached: [], stated: new Set() };

	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [savedDeclarationDomainDefinition, featureWaypointsDomainDefinition, standingQueryDomainDefinition],
			updates: [...QUEUE_UPDATES, ...SAVED_DECLARATION_UPDATES],
			phrases: {
				saveDeclaration: "save declaration",
				runSavedWaypoint: "run the saved waypoint",
				removeSavedDeclaration: "remove the saved declaration",
				wayfare: "Wayfare",
				waypointWithProof: "waypoint with",
				waypointLabel: "waypoint",
				afterEvery: "after every",
				ensure: ENSURE,
			},
		}),
		// Each feature's and each background's rules are stated as the features resolve, so their cycles are refused before actuality
		// starts, and the waypoints each feature reaches are read once there.
		startActuality: (features) => {
			this.refuseCycles();
			const rulesOf = ({ path }: TResolvedFeature) => this.inScopeOf(path, () => this.waypointRules());
			this.reached = featuresReach(this.getWorld(), features, rulesOf, recordTime(this.getWorld()));
		},
		// Writes the record of each feature's waypoints the store doesn't hold, and states each saved declaration again from its record once,
		// as the first feature starts, so a read of every record doesn't grow each later feature's start with the records the store
		// holds. A store opens as its feature starts, so this cycle runs last.
		startFeature: async ({ resolvedFeature }) => {
			this.feature = resolvedFeature.path;
			this.gate = { resolved: resolvedFeature, read: false };
			await writeUnheldFeatureWaypoints(this.getWorld().shared.getStore(), this.reached.records);
			if (this.savedStated) return;
			this.savedStated = true;
			const saved = await readUpTo(this.getWorld().shared.getStore(), { label: SAVED_DECLARATION_LABEL, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS);
			await this.stateSavedDeclarations(saved.map((record) => SavedDeclarationSchema.parse(record)));
		},
		// A rule over step records reads the record of each step a feature's line states, so a substep doesn't apply it. A line that
		// applies a waypoint whose proof reads registers the waypoint as a standing query, and so does a call of `ensure` by name, which
		// runs as a substep of the step that serves it.
		afterStep: async ({ featureStep }) => {
			const { stepperName, actionName } = featureStep.action;
			if (featureStep.isSubStep !== true || (featureStep.programmatic === true && featureStep.action.step.reading === READING.ensure)) await this.registerApplied(featureStep);
			if (featureStep.isSubStep === true) return undefined;
			const world = this.getWorld();
			const gated = await this.gateAfter(featureStep);
			if (gated !== undefined) return gated;
			for (const rule of this.inScope()) {
				const within = this.laterProofs.get(rule);
				if (rule.after !== stepperName || within === undefined) continue;
				const statements = heldToDomains(this.steppers, parsedRule(this.steps.afterEvery, rule).proof).filter((step) => step.action.actionName !== actionName);
				if (statements.length === 0) continue;
				const proved = await within(() => proveStatements(stepperContext(world, this.steppers), featureStep, statements));
				if (!proved.ok) return { failed: `${afterEveryFailedStart(stepperName)}: ${proved.errorMessage}` };
			}
			return undefined;
		},
	};
	cyclesWhen = { startFeature: CycleWhen.LAST };

	// X-DECISION: the gate reads after the feature's first line, its heading, which changes nothing, since a proof read beneath a step needs the step's
	// record, which exists once the step has begun. A feature's lines run after the gate.
	/** Reads the gate of the feature that started, once, after its first line, and returns the instruction that fails the line where a waypoint
	 *  the feature uses isn't proved, or undefined. */
	private gateAfter(featureStep: TFeatureStep): Promise<TAfterStepResult | undefined> {
		const gate = this.gate;
		if (gate === undefined || gate.read || featureStep.programmatic === true) return Promise.resolve(undefined);
		gate.read = true;
		return gateOf(stepperContext(this.getWorld(), this.steppers), featureStep, gatedRules(gate.resolved.featureSteps), gate.resolved.path);
	}

	/** The resolver calls this before each feature resolves, so the feature's lines unify with its own rules and the rules of
	 *  every feature. */
	startFeatureResolution(path: string): void {
		this.feature = path;
	}

	/** Removes the backgrounds' rules, so a background's current text states them again. */
	forgetBackgroundRules(): void {
		this.rules = this.rules.filter(({ scope, savedUnder }) => scope !== undefined || savedUnder !== undefined);
	}

	readonly steps = declareSteps(
		{
			saveDeclaration: {
				descriptionMedia: MEDIA_TYPE.markdown,
				description:
					"Saves a declaration: its lines as a feature states them, the lines of a waypoint's wayfare and then its waypoint line, with its proof where the line states one. Each line is parsed once, as it is saved, and the waypoint's rule is stated at once and applies in every feature. One list of lines holds every part a feature declares, read through the waypoint line's own pattern, so the step doesn't state a placeholder of its own for the outcome or the proof, and the word `declaration` keeps its pattern apart from other steps whose lines start with `save`. It refuses a line that doesn't resolve to one step, a list whose last line isn't its one waypoint line, a line that requires an action its caller doesn't hold or every action, an outcome that is already a rule's and a rule that applies itself again. The record lists the actions that the lines require and the reads of its author, and every run of the lines holds those of them that its caller holds, so an action that only an argument of a line determines, such as a read of a `file:` address, isn't among them. The lines sign as no party but under a delegation of the action to whoever runs them, and such a delegation lets the lines choose what is signed under that action. The lines go on running under that list after the delegation of whoever saved them ends, until `remove the saved declaration` removes the record. Saving the same lines again returns the existing record where it lists those actions, and records them where it doesn't.",
				gwta: `save declaration {statements: ${DOMAIN_STATEMENT_LINES}}`,
				capability: WAYFARE_ACTIONS.saveDeclaration,
				contract: { products: SAVED_DECLARATION_DOMAIN, written: WRITE_VERB.merge, changes: [] },
				onWritten: (products) => this.#unwritten.apply(products),
				action: async ({ statements }, featureStep) => actionOKWithProducts(await this.saveDeclaration(statements, new TypeDeclarations(this.getWorld()).originOf(featureStep))),
			},
			removeSavedDeclaration: {
				description:
					"Removes a saved declaration, whoever saved it. A waypoint's outcome no longer resolves, and its lines no longer run. A type that it declared stays registered until the instance starts again.",
				gwta: `remove the saved declaration {declaration: ${refDomainKey(SAVED_DECLARATION_DOMAIN)}}`,
				capability: WAYFARE_ACTIONS.removeDeclaration,
				contract: { changes: [recordChange(SAVED_DECLARATION_LABEL)] },
				action: async ({ declaration: { id } }) => {
					await runWritingOf(SAVED_DECLARATION_LABEL, () => this.getWorld().shared.getStore().remove({ label: SAVED_DECLARATION_LABEL, id }));
					const removed = this.savedRule(id);
					this.rules = this.rules.filter((rule) => rule !== removed);
					return OK;
				},
			},
			runSavedWaypoint: {
				description:
					"Runs a saved waypoint's wayfare in order under this step, by the waypoint's outcome. A line written before the waypoint was saved, or resolved on a host that doesn't hold the waypoint, uses this step in place of the outcome.",
				gwta: `run the saved waypoint {waypoint: ${refDomainKey(SAVED_DECLARATION_DOMAIN)}}`,
				capability: WAYFARE_ACTIONS.runSavedWaypoint,
				contract: { changes: [] },
				action: async ({ waypoint }, featureStep): Promise<TActionResult> => {
					const rule = this.savedRule(waypoint.id);
					if (rule === undefined) return refusedResult(unheldRefusal({ label: SAVED_DECLARATION_LABEL, id: waypoint.id }));
					const parsed = parsedRule(this.steps.apply, rule);
					const context = await savedLinesContext(this.getWorld(), parsed);
					if ("refused" in context) return refusedResult(context);
					const lines = heldToDomains(this.steppers, parsed.wayfare);
					const ran = await context(() => proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, lines));
					return ran.ok ? OK : ran;
				},
			},
			wayfare: {
				gwta: `${FEATURE_HEADING.wayfare}: {wayfare: ${DOMAIN_TITLE}}`,
				description: "Marks a wayfare heading. Its lines define the steps of each waypoint it states, and don't run where the feature reaches the heading.",
				contract: { changes: [] },
				action: () => OK,
				// A wayfare's lines are the wayfare of each waypoint it states, and don't run where the feature reaches them.
				resolveFeatureLine: (line, path, allLines, lineIndex, actualSourcePath) => {
					const block = wayfareBlocks(allLines).find(({ start, end }) => start <= lineIndex && lineIndex <= end);
					if (block === undefined) return false;
					if (block.waypoints.includes(lineIndex)) this.state(this.ruleOf(this.declaredIn(line), path, allLines, block.start, lineIndex, actualSourcePath));
					return true;
				},
			},
			// C-DECISION: a rule over each value of a domain is a waypoint whose placeholder names the domain, `waypoint {meal: Meals} is edible with …`, so one step states every rule.
			waypointWithProof: {
				gwta: WAYPOINT_WITH_PROOF_PATTERN,
				description: "States a waypoint's rule, whose outcome holds where its proof holds. Where a feature reaches the line, its proof is proved.",
				contract: { changes: [] },
				reading: READING.waypoint,
			},
			waypointLabel: {
				gwta: WAYPOINT_LABEL_PATTERN,
				description: "States a waypoint whose wayfare runs where its line is proved.",
				contract: { changes: [] },
				reading: READING.waypoint,
			},
			afterEvery: {
				gwta: `after every {stepperName: ${DOMAIN_STEPPER_NAME}}, {statement: ${DOMAIN_STATEMENT}}`,
				description:
					"States a rule over step records: after each step of the stepper that a feature's line states, the statement is proved under that step, apart from a step of the statement's own action. It is proved inside each statement around the rule, such as one that states the level its records are stored at, and holds the actions that it requires.",
				contract: { changes: [] },
				action: ({ stepperName }, featureStep) => {
					const statement = getStepTerm(featureStep, "statement");
					if (statement === undefined) return actionNotOK(`${featureStep.in} doesn't state the statement its rule proves`);
					const source = featureStep.source === undefined ? { path: this.feature } : featureStep.source;
					const rule: TStatedRule = {
						outcome: `after every ${stepperName}`,
						description: featureStep.in,
						pattern: "",
						proof: [{ in: statement, source }],
						wayfare: [],
						source,
						library: this.feature,
						scope: this.feature,
						after: stepperName,
					};
					// The rule's proof is the statement the line holds, parsed as its feature loaded.
					const proof = parsedStatement(featureStep, "statement");
					const held = this.state(rule);
					if (held === rule) holdParsedRule(this.steps.afterEvery, rule, proof, []);
					this.laterProofs.set(held, provedLater(rule.outcome, "statement", proof, this.getWorld().runtime.quorum).within);
					return OK;
				},
			},
			ensure: {
				description:
					"Proves a waypoint's outcome: where its proof doesn't hold, its wayfare runs and its proof is proved again, P ∨ (¬P ∧ [A]P). The record of the waypoint states each part of the proof.",
				gwta: `${ENSURE} {${WAYPOINT_OUTCOME_PARAM}: ${DOMAIN_CLAUSE}}`,
				// An ensure of a waypoint whose proof reads registers the proof as the waypoint's standing query within its own call.
				contract: { changes: [recordChange(STANDING_QUERY_LABEL)] },
				reading: READING.ensure,
			},
			apply: {
				description:
					"Applies the rule of a waypoint whose outcome a line unifies with: the outcome's pattern parses the line, and each placeholder takes the line's term. The line alone proves the rule's proof and runs its wayfare where the proof doesn't hold, P ∨ [A]. In a proof, the line is a goal that the rule's proof proves.",
				rules: () => this.inScope().filter(({ after }) => after === undefined),
				// A step's own pattern takes a line that an outcome starting with a placeholder also parses, such as not {outcome}.
				fallback: true,
				capability: WAYFARE_ACTIONS.applyWaypoint,
				reading: READING.apply,
				context: async (_, { action: { step } }) => (step.rule === undefined ? <T>(run: () => Promise<T>) => run() : await savedLinesContext(this.getWorld(), step.rule)),
				// A line that applies a waypoint whose proof reads registers the proof as the waypoint's standing query within its own call.
				contract: { changes: [recordChange(STANDING_QUERY_LABEL)] },
			},
		},
		OUTSIDE_ACTION.control,
	);

	/** Returns the waypoints whose rules apply, for the affordances snapshot (the ProvidesWaypoints capability), each with the
	 *  features of this actuality that use and establish it, the standing query it is registered as, the read rule's cause where its
	 *  proof isn't a read, and its verdict: the outcome of the engine's latest EARL assertion of its test case, or else the verdict its proof
	 *  gives now, which this step proves beneath itself without running a wayfare. */
	async waypointEntries(featureStep: TFeatureStep): Promise<TWaypointEntry[]> {
		const world = this.getWorld();
		const ctx = stepperContext(world, this.steppers);
		const features = await this.featureEntries();
		const rules = this.waypointRules();
		const asserted = await latestAssertionOfTests(
			world.shared.getStore(),
			rules.map(({ outcome }) => waypointTestCase(outcome).id),
		);
		const waypoints: TWaypointEntry[] = [];
		for (const { rule, registered, refused } of await new WaypointQueries(world, this.steppers).standing(rules)) {
			const { outcome, description, source } = rule;
			const entry = {
				outcome,
				description,
				method: WAYPOINT_ENSURE_METHOD,
				args: { [WAYPOINT_OUTCOME_PARAM]: outcome },
				paramSlots: phraseParts(rule.pattern).map(({ name }) => name),
				proofStatements: rule.proof.map((line) => line.in),
				wayfareStatements: rule.wayfare.map((line) => line.in),
				source,
				isBackground: rule.scope === undefined,
				...waypointRelations(features, outcome),
				standingQuery: registered === null ? null : registered.address,
				evaluatedBy: registered === null ? null : registered.evaluatedBy,
				readRefusal: refused,
			};
			// X-DECISION: a waypoint's verdict is the engine's latest EARL assertion of its test case, which a run wrote when it reached the
			// waypoint, so the entry reads the store and changes as the engine asserts the waypoint again; a reader proves the waypoint itself
			// where the store holds no assertion of it yet.
			const latest = asserted.get(waypointTestCase(outcome).id);
			waypoints.push({ ...entry, ...(latest === undefined ? await proveWaypoint(ctx, featureStep, rule) : assertedWaypointVerdict(latest)) });
		}
		return waypoints;
	}

	/** Returns each feature of this actuality with its status, where its status is read, the waypoints it uses and establishes, and the
	 *  source link of its file where a package holds it, from the records of the features' waypoints the store holds. */
	async featureEntries(): Promise<TFeatureEntry[]> {
		const world = this.getWorld();
		return featureEntries(world, await heldFeatureWaypoints(world.shared.getStore()));
	}

	/** Registers the waypoint the line `featureStep` applies, where its proof reads, as a standing query at the caller's read level, within
	 *  the call of the line, whose `apply` contract states the standing query's change, and has the world's staleness engine evaluate it
	 *  there. */
	private async registerApplied(featureStep: TFeatureStep): Promise<void> {
		const queries = new WaypointQueries(this.getWorld(), this.steppers);
		for (const rule of this.appliedRules(featureStep)) {
			const context = await savedLinesContext(this.getWorld(), rule);
			if (!("refused" in context)) await context(() => queries.register(rule));
		}
	}

	/** The rules of the waypoints a line applies: the rule an `apply` line holds, or the rule of each waypoint an `ensure` line states as its outcome. */
	private appliedRules(featureStep: TFeatureStep): TWaypointRule[] {
		const { reading, rule } = featureStep.action.step;
		if (reading === READING.apply) return rule === undefined ? [] : [rule];
		if (reading !== READING.ensure) return [];
		return parsedStatement(featureStep, WAYPOINT_OUTCOME_PARAM).flatMap(({ action }) => (action.step.rule === undefined ? [] : [action.step.rule]));
	}

	/** Returns the chain lint's findings over `features`, the waypoint rules of every scope and the steps this actuality declares. */
	chainFindings(features: readonly TFeatureEntry[]): TLintFinding[] {
		return chainLint(this.getWorld(), features, this.parsedWaypoints(this.rules), this.steppers, this.reached);
	}

	/** The rule of each waypoint of `rules`, its lines parsed. */
	private parsedWaypoints(rules: readonly TStatedRule[]): TWaypointRule[] {
		return rules.flatMap((rule) => (rule.after === undefined ? [parsedRule(this.steps.apply, rule)] : []));
	}

	/** The rule of each waypoint that applies: its outcome, its proof and its wayfare as their lines parsed, and where it is stated. */
	waypointRules(): TWaypointRule[] {
		return this.parsedWaypoints(this.inScope());
	}

	/** The rule of each waypoint of `outcome` that any scope declares, whichever feature is in scope. */
	declaredWaypointRules(outcome: string): TWaypointRule[] {
		return this.rules.flatMap((rule) => (rule.after === undefined && rule.outcome === outcome ? [parsedRule(this.steps.apply, rule)] : []));
	}

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	/** The rules that apply in the feature whose lines resolve or run. */
	private inScope(): TStatedRule[] {
		return this.rules.filter(({ scope }) => scope === undefined || scope === this.feature);
	}

	/** Holds a waypoint's rule, and returns the rule held. A rule stated again from the same line is the same rule, held as it was first
	 *  stated. Throws where a rule of the same outcome applies in its features already. */
	private state(rule: TStatedRule): TStatedRule {
		const held = this.rules.find(({ outcome, scope }) => outcome === rule.outcome && (scope === undefined || rule.scope === undefined || scope === rule.scope));
		if (held === undefined) {
			this.rules.push(rule);
			return rule;
		}
		if (ruleStatedAt(held) !== ruleStatedAt(rule)) throw new Error(waypointStatedTwiceRefusal(rule.outcome, ruleStatedAt(held), ruleStatedAt(rule)));
		return held;
	}

	/** The outcome and the proof a waypoint line states. Throws where the line doesn't state a waypoint. */
	private declaredIn(line: string): TWaypointDeclared {
		const declared = waypointDeclared(line);
		if (declared === undefined) throw new Error(`"${line}" doesn't state a waypoint; state it as ${WAYPOINT_WITH_PROOF_PATTERN}`);
		return declared;
	}

	/** The rule a waypoint states from its outcome and its proof: the wayfare's lines before it that don't state a waypoint, and
	 *  its description, the wayfare's title. A background's rule applies in every feature, and a feature's in that feature. Throws where the
	 *  wayfare's title is empty. */
	private ruleOf(
		{ outcome: written, proof }: TWaypointDeclared,
		path: string,
		lines: readonly string[],
		start: number,
		at: number,
		actualSourcePath: string | undefined,
	): TStatedRule {
		const source = actualSourcePath === undefined ? path : actualSourcePath;
		const titled = WAYFARE_HEADING_LINE.exec(getActionable(itemAt(lines, start)))?.[1]?.trim();
		if (titled === undefined || titled === "") throw new Error(untitledWayfareRefusal(written, `${source}:${at + 1}`));
		const wayfare = lines.slice(start + 1, at).flatMap((raw, offset) => {
			const statement = getActionable(raw);
			return statement === "" || waypointDeclared(statement) !== undefined ? [] : [{ in: statement, source: { lineNumber: start + offset + 2, path: source } }];
		});
		// A background's rule is the library's whose package holds it, or its file's where a package doesn't hold it.
		const where = path.includes(BACKGROUNDS) ? { library: packageOf(source) ?? source } : { library: path, scope: path };
		return {
			...outcomePattern(written),
			description: titled,
			proof: proof === undefined ? [] : [{ in: proof, source: { path: source } }],
			wayfare,
			source: { path: source, lineNumber: at + 1 },
			...where,
		};
	}

	/** The waypoints whose declarations dispatch hasn't written yet. */
	readonly #unwritten = new UnwrittenDeclarations();

	/**
	 * Returns the declaration `lines` states at `origin`, a waypoint's wayfare and then its waypoint line, whose rule applies in every feature
	 * once dispatch has written its record. Each line is parsed once, here, and the record holds each line's statement, from which a later
	 * actuality states it again. Throws the refusal of an origin that doesn't parse, a line that doesn't resolve to one step, a list
	 * whose last line isn't its one waypoint line, a line that requires an action its caller lacks, an outcome that is already a rule's and a
	 * rule that applies itself again.
	 */
	async saveDeclaration(lines: readonly string[], origin: TDeclarationOrigin): Promise<TSavedDeclaration> {
		const located = DeclarationOriginSchema.safeParse(origin);
		if (!located.success) throw refusalError(fieldRefusal(SAVED_FIELD.origin, errorDetail(located.error)));
		const world = this.getWorld();
		const resolver = Resolver.within(runSteppers(world), world);
		const source = { path: originPath(origin) };
		let steps: TFeatureStep[];
		try {
			steps = resolver.parsedBlock(lines, source);
		} catch (err) {
			throw statementsRefused(`each line of a saved declaration resolves to one step: ${errorDetail(err)}`);
		}
		const parts = this.savedWaypointParts(steps);
		const actions = actionsApart("a saved declaration", STATEMENTS_FIELD, [...parts.proof, ...parts.wayfare], world.runtime.quorum);
		const statements = steps.map((step) => ({ statement: statementOf(step, world.domains), line: step.in }));
		// Saving the same lines again returns the existing record, or records the actions it doesn't list; every other outcome that is already a rule's is refused before the record is written.
		const held = await world.shared.getStore().readRecord({ label: SAVED_DECLARATION_LABEL, schema: SavedDeclarationSchema }, parts.outcome, AccessQuery.all);
		const again = held !== undefined && sameLines(held, { statements });
		if (again && actions.every((action) => capabilityAllows([...actionsOfSaved(held)], action))) return held;
		const declaration = {
			id: parts.outcome,
			statements,
			origin: located.data,
			...originSource(located.data),
			generatedAtTime: recordTime(world),
			accessLevel: SAVED_DECLARATION_LEVEL,
			...linesAllowed(statements, actions),
		};
		const state = () =>
			this.stateSavedWaypoints(
				[{ declaration, parts }],
				({ in: line, source: at }, names) => resolver.statementOfLine(line, at, [0], names),
				again ? this.savedRule(parts.outcome) : undefined,
			);
		// A taken outcome and a cycle are refused before the record is written, and the rule applies once it is.
		state()();
		return this.#unwritten.hold(declaration, state);
	}

	/** States each saved declaration again from its statements, each resolved through the steps in scope without a parse of its line: a
	 *  type first, with the origin it was first declared at, and then each waypoint's rule, so a waypoint's line reads the types. The rules
	 *  are stated together, and a line that applies another saved waypoint resolves once that waypoint's rule is held. A declaration that is
	 *  refused is reported and not applied, and its record stays as it was saved. */
	// C-DECISION: a saved declaration can conflict with what a later release declares, such as its outcome or its type. The instance starts without
	// it, since the person who removes or changes the record needs the instance running.
	private async stateSavedDeclarations(saved: readonly TSavedDeclaration[]): Promise<void> {
		const world = this.getWorld();
		const steppers = runSteppers(world);
		const unapplied = (declaration: TSavedDeclaration, reason: string): void => world.eventLogger.warn(savedUnappliedWarning(declaration, reason));
		const stated = <T>(declaration: TSavedDeclaration, state: () => T): T[] => {
			try {
				return [state()];
			} catch (refusal) {
				unapplied(declaration, errorDetail(refusal));
				return [];
			}
		};
		const resolved = saved.flatMap((declaration) =>
			stated(declaration, (): TResolvedDeclaration => {
				const base = declaration.origin.in === ORIGIN_IN.feature ? declaration.origin.path : undefined;
				return { declaration, steps: declaration.statements.map((one, at) => featureStepOfStatement(one, steppers, world.domains, base, [at])) };
			}),
		);
		const [types, waypoints] = [resolved.filter(({ steps }) => this.declaresType(steps)), resolved.filter(({ steps }) => !this.declaresType(steps))];
		for (const { declaration, steps } of types) {
			const values = itemAt(steps, 0).action.stepValuesMap;
			const declared = await new TypeDeclarations(world).declare(String(values?.domain?.term), String(values?.spec?.term), declaration.origin);
			if (!declared.ok) unapplied(declaration, declared.errorMessage);
		}
		const byLine = new Map(saved.flatMap(({ statements, origin }) => statements.map((one) => [one.line, { one, origin }] as const)));
		const again: TParseRuleLine = ({ in: line, source }, names) => {
			const held = byLine.get(line);
			if (held === undefined) return Resolver.within(steppers, world).statementOfLine(line, source, [0], names);
			return featureStepOfStatement(held.one, steppers, world.domains, held.origin.in === ORIGIN_IN.feature ? held.origin.path : undefined, [0]);
		};
		const parted = waypoints.flatMap(({ declaration, steps }) => stated(declaration, () => ({ declaration, parts: this.savedWaypointParts(steps) })));
		try {
			this.stateSavedWaypoints(parted, again);
		} catch {
			// One of them is refused, and stating them together states none, so each is stated by itself and the refused one reported.
			for (const one of parted) stated(one.declaration, () => this.stateSavedWaypoints([one], again));
		}
	}

	/** The rule of the saved waypoint of `outcome`, or undefined where none is saved. */
	private savedRule(outcome: string): TStatedRule | undefined {
		return this.rules.find((rule) => rule.savedUnder !== undefined && rule.outcome === outcome);
	}

	/** Whether a saved declaration's steps declare a persisted type: one step, which `declare type` states. */
	private declaresType(steps: readonly TFeatureStep[]): boolean {
		return steps.length === 1 && itemAt(steps, 0).action.step.capability === VARIABLES_ACTIONS.declareType;
	}

	/** The waypoint a saved declaration's steps state: its last step is its one waypoint line, and the steps before it are its wayfare.
	 *  Throws the refusal of steps whose last isn't their one waypoint line. */
	private savedWaypointParts(steps: readonly TFeatureStep[]): TSavedWaypointParts {
		const statesWaypoint = ({ action }: TFeatureStep) => action.step === this.steps.waypointLabel || action.step === this.steps.waypointWithProof;
		const last = steps.at(-1);
		const wayfare = steps.slice(0, -1);
		const outcome = last?.action.stepValuesMap?.[WAYPOINT_OUTCOME_PARAM]?.term;
		if (last === undefined || !statesWaypoint(last) || wayfare.some(statesWaypoint) || outcome === undefined)
			throw statementsRefused(
				`a saved declaration's last line is its one waypoint line, ${WAYPOINT_LABEL_PATTERN} or ${WAYPOINT_WITH_PROOF_PATTERN}, after the lines of its wayfare`,
			);
		const proof = last.statements.get(WAYPOINT_PROOF_PART);
		return { outcome, proof: proof === undefined ? [] : proof, wayfare };
	}

	/** States the rules of saved waypoints, each from its parsed steps, which apply in every feature. Applying one requires
	 *  WAYFARE_ACTIONS.applyWaypoint, as applying any waypoint does, and running its wayfare WAYFARE_ACTIONS.runSavedWaypoint. `again`
	 *  parses each line of the rules in scope that didn't resolve, for the cycle check. Throws before it states any rule where a rule
	 *  already has an outcome, other than `replaced`, whose place the rule takes, and removes the rules it stated where the cycle check refuses them. Returns the function that removes them, and states `replaced` again. */
	private stateSavedWaypoints(saved: readonly { declaration: TSavedDeclaration; parts: TSavedWaypointParts }[], again: TParseRuleLine, replaced?: TStatedRule): () => void {
		const others = this.rules.filter((rule) => rule !== replaced);
		const stating = saved.map(({ declaration, parts }) => {
			if (others.some(({ outcome }) => outcome === parts.outcome)) throw statementsRefused(`the outcome "${parts.outcome}" is already registered`);
			const source = { path: originPath(declaration.origin) };
			const lineOf = ({ in: line }: TFeatureStep) => ({ in: line, source });
			const rule: TStatedRule = {
				...outcomePattern(parts.outcome),
				description: parts.outcome,
				proof: parts.proof.map(lineOf),
				wayfare: parts.wayfare.map(lineOf),
				source,
				library: SAVED,
				savedUnder: actionsOfSaved(declaration),
			};
			return { rule, parts };
		});
		const withdraw = () => {
			this.rules = [...this.rules.filter((rule) => !stating.some((one) => one.rule === rule)), ...(replaced === undefined ? [] : [replaced])];
		};
		this.rules = others;
		for (const { rule, parts } of stating) holdParsedRule(this.steps.apply, this.state(rule), parts.proof, parts.wayfare);
		try {
			this.refuseCycles(again);
		} catch (refusal) {
			withdraw();
			throw refusal;
		}
		return withdraw;
	}

	// U-DECISION: each feature's rules are read with that feature in scope, since the apply step resolves an outcome through the rules
	// in scope, and the feature in scope returns to the one that resolves once the check ends.
	/** Refuses the rules where a waypoint's proof or wayfare applies itself again, directly or through other waypoints, in the rules
	 *  of a feature with the backgrounds' and the saved ones. A line resolves to the rules of the feature whose lines resolve, so each
	 *  feature's rules are read with that feature's. Where a waypoint is saved, `again` parses each line of those rules that didn't
	 *  resolve, and the rules hold those lines once no cycle is refused. */
	private refuseCycles(again?: TParseRuleLine): void {
		const world = this.getWorld();
		const scoped = [...new Set(this.rules.flatMap(({ scope }) => (scope === undefined ? [] : [scope])))];
		const holds = (scoped.length === 0 ? [this.feature] : scoped).map((feature) =>
			this.inScopeOf(feature, () => {
				const { rules, hold } = again === undefined ? { rules: this.waypointRules(), hold: () => undefined } : unresolvedParsedAgain(this.waypointRules(), again);
				refuseWaypointCycles(rules, world);
				return hold;
			}),
		);
		for (const hold of holds) hold();
	}

	/** Returns what `read` returns with the rules of the feature at `path` in scope. The feature that resolves is in scope again after. */
	private inScopeOf<T>(path: string, read: () => T): T {
		const resolving = this.feature;
		this.feature = path;
		try {
			return read();
		} finally {
			this.feature = resolving;
		}
	}
}

export default WayfareStepper;
