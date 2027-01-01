/**
 * A stepper as haibun declares it: its steps, its options and its cycles, a step's shape and the feature step a line
 * resolves to, and the cycle methods a stepper may implement.
 */
import type { TAction } from "../../domains/actions.js";
import type { TComponentDelegation, TOwnRoot } from "../../domains/authority-types.js";
import type { FeatureVariables } from "../../actuality/pipelines/feature-variables.js";
import type { TWorld, TEnvVariables, TBaseOptions } from "../../actuality/domains/world.js";
import type { TBaseOptionName, TOptionCategory } from "../../domains/base-options.js";
import type { TOptionValue, TSourceLocation, TStepInput } from "../../actuality/domains/actuality.js";
import {
	SCENARIO_START,
	type TSeqPath,
	type TActionResult,
	type TStepArgs,
	type TStepValue,
	type TStepValueValue,
	type TStepResult,
	type TFeatureResult,
	type TExecutorResult,
	type THaibunEvent,
	type TProvenanceIdentifier,
	type TVerdict,
} from "../../domains/protocol.js";
import { itemAt } from "../../domains/item-at.js";
import type { AccessLevel, TDomainAugmentation, TDomainDefinition, TRegisteredDomain } from "../../domains/resources.js";
import type { TConcernTargetDeclaration } from "../../domains/domain-definition.js";
import type { TQualifierName, TRequirableQualifier } from "../../domains/qualifiers.js";
import type { TCallContext } from "../../domains/capability-context.js";
import type { TReadAction, TReadsNothing, TStepReads } from "../../domains/actions.js";
import type { TListing, TListItem, TListQuery, TListStage } from "../../domains/lists.js";
import type { TRepresentation } from "../../records/domains/representations.js";
import type { TEntailment } from "../../records/domains/claim.js";
import type { TRelation, TStepContract } from "./contract.js";
import type { TComparisonOperator } from "./statement-ast.js";
import type { TCausedRefusal } from "../../domains/refusal-terms.js";
import { constructorName } from "../../domains/constructor-name.js";
import { declaringCaller, type TCallSite } from "../../domains/declared-at.js";
import { DOMAIN_TITLE, type DOMAIN_STRING, type DOMAIN_UNION, type DomainTypes } from "../../domains/domains.js";
import type { TTickerDeclaration } from "../../domains/urakata.js";
import type { OUTSIDE_ACTION, TOutsideAction } from "../../domains/vocabularies.js";

export const StepperKinds = {
	MONITOR: "MONITOR",
	STORAGE: "STORAGE",
	BROWSER: "BROWSER",
	SERVER: "SERVER",
	TEST: "TEST",
	/** Taiwa-bridge: exposes `ask(prompt, opts?): Promise<string>`. */
	TAIWA: "TAIWA",
} as const;

type TStepperKind = keyof typeof StepperKinds;

/** The grants of Node's permission model a step or a stepper declares it needs beyond files, named as Node's flags name them
 *  (`--allow-child-process`, `--allow-addons`, `--allow-worker`): starting a child process, as a browser's or an instance's launch does,
 *  loading a native addon, and starting a worker thread. A run holds each only where a step its features state, or a stepper its config
 *  loads, declares it (review C1). */
export const PROCESS_GRANT = { childProcess: "child-process", addons: "addons", worker: "worker" } as const;
export type TProcessGrant = (typeof PROCESS_GRANT)[keyof typeof PROCESS_GRANT];

export abstract class AStepper {
	/** What the stepper's steps do. A caller that discovers actuality's steppers reads it beside the stepper's name. */
	abstract description: string;
	world?: TWorld;
	kind?: TStepperKind;
	/** The options the stepper declares, each with the base it reads where it isn't set. */
	options?: TStepperOptions;
	/** The process grants every run that loads this stepper needs, whatever steps its features state: a grant its cycles, its tickers or
	 *  its handlers need, or one each of its steps needs. A grant only some of its steps need is declared on those steps. */
	processGrants: readonly TProcessGrant[] = [];
	/** Whether this stepper runs steps a caller names while actuality runs, which no feature line states, such as an RPC or MCP request or a
	 *  model's tool call. A run that loads such a stepper holds the process grants of every step its steppers declare. */
	servesStepCalls = false;

	setWorld(world: TWorld, _steppers: AStepper[]): Promise<void> {
		this.world = world;
		return Promise.resolve();
	}
	abstract steps: TStepperSteps & TStepsSource;
	getWorld() {
		if (!this.world) {
			throw Error(`${constructorName(this)} doesn't have a world. Call setWorld before getWorld.`);
		}

		return this.world;
	}

	/** Returns `value`, or throws where it is undefined. This stepper creates the value when setWorld runs. A flow runner
	 *  and the storage an option names are such values. */
	madeWithWorld<T>(value: T | undefined, what: string): T {
		if (value === undefined) throw new Error(`${constructorName(this)} creates its ${what} when setWorld runs, and setWorld hasn't run. Read the value after setWorld.`);
		return value;
	}

	/**
	 * The Resolver calls this before it resolves each feature. A stepper implements it to select what applies in that feature,
	 * so a waypoint that one feature states doesn't apply in the next feature.
	 */
	startFeatureResolution?(_path: string): void;
}

export type TStepperSteps = { [key: string]: TStepperStep };

/** What the declaration of an option states, a base option's and a stepper's. */
export type TOptionDeclaration = {
	required?: boolean;
	default?: string;
	/**
	 * Set where a process that starts another passes the option to the child, as a browser's headless mode or a log level a run
	 * applies to each process. A child takes every other option from its own configuration, so a listening port, an identity, an
	 * origin, a store or a secret stays with the process that states it. The option declares this, so other code reads it without
	 * naming the option.
	 */
	inherited?: boolean;
	/** Set where the command line or a supervisor sets the option and an operator doesn't, as the options a supervisor passed to a process. The env file a deployment
	 *  copies leaves it out, and the count of options an operator sets doesn't hold it. */
	internal?: boolean;
	/** Set where the option states a port the stepper listens on: `unset` is the port it listens on where the option is unset, and is
	 *  absent where it doesn't listen on a port of its own then. A suite reads it, so its configs that listen on one port run one after
	 *  another. */
	port?: { unset?: number };
	/** Set where the option names a path, or can name one: returns each path of `value` that the instance keeps for itself, as its keys, its store or a browser's profile, which no
	 *  step opens by a path its caller states. An option whose path a person supplies for the instance to read returns none (`keepsNothing`). */
	keeps?: (value: string) => readonly string[];
	/** Set where the option's value is the address of a service the deployment calls, as a model's or a speech endpoint: returns each host of `value`, with its port, as a
	 *  hosts option states one (`endpointHost`). The operator who sets the option states that they run that host, so no option of hosts repeats it (`operatorHosts`). */
	runs?: (value: string) => readonly string[];
	/** Set where the option's value is a credential or can hold one, as an API key or the address of a database does: returns each text of `value` that is
	 *  secret. Events, records and the digests a run states of its options state the value with each obscured. */
	secrets?: (value: string) => readonly string[];
	desc: string;
	/** Reads the option's value from its text. `existing` is what a base option that gathers values holds so far, as the variables a run passes. */
	parse(input: string, existing?: TOptionValue): { parseError?: string; env?: TEnvVariables; result?: TOptionValue };
} & TLeavesKept;
/** A read of a base option for an option that isn't set: the base option, and the value the option takes from the base options, or undefined where they state none for it. `baseRead` builds one. */
export type TBaseRead = { option: TBaseOptionName; read: (options: TBaseOptions) => string | undefined };
/** What an option reads where it isn't set: a base option, or its category alone where no base option states a value for it. */
export type TOptionBase = TOptionCategory | TBaseRead;
/** One stepper option declaration. Every stepper declares its options in this shape: each states its `base`, so `getStepperOption` returns the set value, else its base's, else its `default`,
 *  and an instance starts with the base options alone. */
export type TStepperOption = TOptionDeclaration & { base: TOptionBase };
/** Whether a later config reads what the stepper keeps (`keeps`), as a browser's profile that one config signs in and another opens. A run's record then holds the digest of each
 *  such path, so the later config reads it as a source. */
type TLeavesKept = { leavesKept?: undefined } | { leavesKept: boolean; keeps: (value: string) => readonly string[] };

/** The path an option names, which the instance keeps for itself. */
export const keepsPath = (value: string): readonly string[] => [value];
/** What the instance keeps at the path of an option that a person supplies: nothing. */
export const keepsNothing = (): readonly string[] => [];

/** A stepper's option declarations, by each option's name. */
export type TStepperOptions = { [name: string]: TStepperOption };
/** Option declarations by name, a stepper's and the base options together, of what both state. */
export type TDeclaredOptions = { [name: string]: TOptionDeclaration };

export interface IHasOptions {
	options?: TStepperOptions;
}
/** The base option an option reads where it states one, and undefined where it states its category alone. */
export const baseReadOf = ({ base }: Pick<TStepperOption, "base">): TBaseRead | undefined => (typeof base === "string" ? undefined : base);

export interface IHasCycles {
	cycles: IStepperCycles;
	cyclesWhen?: IStepperWhen;
}

/** A stepper declares cycles when it has a `cycles` object. */
export function hasCycles(stepper: AStepper): stepper is AStepper & IHasCycles {
	return "cycles" in stepper && typeof stepper.cycles === "object" && stepper.cycles !== null;
}

/** What a stepper declares in its concerns, or an empty record where it declares none. Each reader of a stepper's concerns reads them here. */
export const concernsOf = (stepper: AStepper): IStepperConcerns => (hasCycles(stepper) ? stepper.cycles.getConcerns?.() : undefined) ?? {};

/** The tickers a stepper declares in its concerns. */
export const declaredTickers = (stepper: AStepper): readonly TTickerDeclaration[] => concernsOf(stepper).tickers ?? [];
/** The files that state the updates of records a stepper declares in its concerns. */
export const declaredUpdates = (stepper: AStepper): readonly string[] => concernsOf(stepper).updates ?? [];
/** The components a stepper declares in its concerns. */
export const declaredComponents = (stepper: AStepper): readonly TComponentDelegation[] => concernsOf(stepper).components ?? [];
/** The page targets a stepper declares in its concerns. */
export const declaredTargets = (stepper: AStepper): readonly TConcernTargetDeclaration[] => concernsOf(stepper).targets ?? [];
/** The domains a stepper declares in its concerns. */
export const declaredDomains = (stepper: AStepper): readonly TDomainDefinition[] => concernsOf(stepper).domains ?? [];
/** The action phrase each step states in the stepper's concerns, by the step's key. */
export const declaredPhrases = (stepper: AStepper): Readonly<Record<string, string>> => concernsOf(stepper).phrases ?? {};

// ============================================================================
// Resolved feature & step (stepper-protocol shapes)
// ============================================================================

export type TResolvedFeature = { path: string; base: string; name: string; featureSteps: TFeatureStep[] };

export type TFeatureStep = {
	in: string;
	seqPath: TSeqPath;
	action: TStepAction;
	/** Each statement a value of the step's line holds, by its placeholder, as the steps that statement parsed to where it arrived:
	 *  as its feature loaded, or as a call, a record or a typed command gave it while actuality runs. Each is parsed the same way, so a
	 *  reader of a step's statements reads them here and doesn't parse its line again. */
	statements: ReadonlyMap<string, readonly TFeatureStep[]>;
	source?: TSourceLocation["source"];
	isSubStep?: boolean;
	/** The bindings of the statement a step is in: a quantifier's member, an item of `for each` and a waypoint's arguments, each a
	 *  variable within the statement. */
	runtimeArgs?: Record<string, string | number>;
	/** The domain of each variable of `runtimeArgs` whose statement declares one, by which the step's record states its value. */
	argDomains?: Readonly<Record<string, string>>;
	/** The names of `runtimeArgs` that the statement above the step binds for it, the level that statement read their values at, and the level of those that a result may quote. The step's record states these values alone, at no wider a level, and
	 *  a record above it states each other one. */
	bound?: { names: readonly string[]; readAt: AccessLevel; quotedAt: AccessLevel };
	/** The names of `runtimeArgs` that a step binds for the statements it proves alone, as `for each` binds its item, so its own record doesn't state them. */
	bindsWithin?: readonly string[];
	/** The item each member or item variable of `runtimeArgs` binds, whose fields the statement reads as `variable.field`. */
	boundItems?: Readonly<Record<string, TListItem>>;
	/**
	 * A routing hint. Dispatch resolves the tool of a step that sets it by the hostId-prefixed registry key
	 * `${targetHostId}:${method}`, and the step runs against that remote host. The composition step
	 * `on host {hostId}, {statement}` in haibun.ts sets it.
	 */
	targetHostId?: number;
	/** The list combinators whose statement this step ends, innermost first. The step returns its list as their listings make
	 *  it. A list combinator sets them on the last step of its statement, after its own. */
	listings?: readonly TListStage[];
	/** True for a dispatch that doesn't run a feature for a person. `buildFeatureStepForTransport` sets it for an RPC or MCP call. A lifecycle hook that would call `world.prompter.prompt()` skips the prompt where this is set. */
	programmatic?: boolean;
};

/** The step a line that doesn't resolve becomes, whose action returns the resolution's error. */
export const UNRESOLVED_STEP = { stepperName: "Resolver", actionName: "error" } as const;

/** Whether a step is the Resolver error step of a line that doesn't resolve. */
export const isUnresolved = ({ action }: Pick<TFeatureStep, "action">): boolean => action.stepperName === UNRESOLVED_STEP.stepperName;

// U-DECISION: an action that a transport's call builds omits its options field, and statedOptions reads that absence as an empty list.
/** A step a line resolves to: its step, the value of each placeholder, and the name of each option the line states, such as
 *  `ordered` in `declare ordered set sizes as "S" and "M"`. */
export type TStepAction = { actionName: string; stepperName: string; step: TStepperStep; stepValuesMap?: TStepValuesMap; options?: string[] };

/** The name of each option a resolved step's line states. */
export const statedOptions = ({ options }: Pick<TStepAction, "options">): string[] => (options === undefined ? [] : options);

/** The provenance of a value a feature step sets: the step's line, its seqPath, and the step it called. */
export function provenanceFromFeatureStep(featureStep: TFeatureStep): TProvenanceIdentifier {
	return { in: featureStep.in, seq: featureStep.seqPath, when: `${featureStep.action.stepperName}.steps.${featureStep.action.actionName}` };
}

type TStepValuesMap = Record<string, TStepValue>;

/** A comparison a step's pattern states: the placeholder it compares and the operator its words state. */
export type TStepComparison = { part: string; operator: TComparisonOperator };

// ============================================================================
// Stepper step shape
// ============================================================================

/** A format a step states its result as text in: its media type, and, where the format is one type's alone, as a calendar's is an event's, the
 *  type whose records it states. */
export type TStepFormat = { mediaType: string; of?: string };

type TStepperStepBase = TStepReads & {
	description: string;
	/** The media type of the step's description, where the step declares one. A surface that shows the description renders it in
	 *  that media, as a markdown description renders through `<shu-markdown>`. */
	descriptionMedia?: string;
	/** The process grants a run of this step needs, such as the child process a browser's launch starts. A run holds them where its
	 *  features state the step, or a statement, a waypoint or a stepper that serves step calls reaches it (`processGrantsOf`). */
	processGrants?: readonly TProcessGrant[];
	/** A kaname step of the types it takes (Japanese: the rivet at the pivot of a fan, the vital point): a record's column shows
	 *  its type's kaname steps first, then its other steps that take the type, and the actions bar and MCP list them first. A type has a
	 *  few. */
	kaname?: boolean;
	/** The comparison the step's pattern states of one of its placeholders, such as `is less than` of `{value}`. The statement of
	 *  a line of the step holds that placeholder's value as a comparison by the operator. */
	compares?: TStepComparison;
	/** The step waits for an event, within the limit the `until` around it states: `until` calls it once, and it returns when its event arrives or the
	 *  limit passes (`remainingWait`). A line that states it outside `until` is refused as it loads, so no call waits without a limit. */
	waitsForEvent?: true;
	/** The step lists from a source that holds more than one read returns, so it reads under the limit a list states: a line that states it
	 *  outside `limited to` is refused as it loads, and a call whose limit doesn't reach its read is refused without calling it. */
	requiresListLimit?: true;
	/** The qualifiers a call of this step is stated within: a line that states it outside a step of each is refused as it loads, and any other call
	 *  that doesn't hold the value of each, such as one whose envelope states no level, is refused as it is dispatched. */
	requiresQualifiers?: readonly TRequirableQualifier[];
	/** The qualifiers whose call context this step reads, beyond `requiresQualifiers` and qualifiers implied by its contract.
	 *  A qualifier around a statement in which no step reads it is refused as the line loads. */
	readsQualifiers?: readonly TQualifierName[];
	/** A waypoint's proof judges this step by the statements it holds alone: it is a read where each of them is one. The step's own contract,
	 *  action and dispatch are unchanged. */
	purityOfStatement?: boolean;
	/** The step takes each line its pattern matches from every other step, where no other of them states so too, as the narrator takes a heading that core gives as well. */
	unique?: boolean;
	/** The step leaves a line to another step whose pattern opens with the same words, where that one isn't a fallback. It states so where another step's line matches its pattern too:
	 *  its own value is wider, or it gives a line that a deployment's stepper may give itself. */
	fallback?: boolean;
	/** The formats the step states its result as text in, beside its products, each of which a call names by its media type under `as`. */
	formats?: readonly TStepFormat[];
	/** A step a key calls proving only that it holds itself: an invocation of the key's own root, without a delegation from the
	 *  instance, as a key reads what was delegated to it. The verifier admits such a proof for the action of each step that states
	 *  this, with its reason. The step's descriptor serves the reason, and a repository's grants.json records it. */
	admitsOwnRoot?: TOwnRoot;
	/** A step whose result is the response of the turn that called it. That turn ends with the result and doesn't send its
	 *  model another request. A caller reads this flag from the step's definition, so it determines which steps end a turn
	 *  without running one. */
	answersTheTurn?: boolean;
	/** The read step that returns what this step changed. It is a step of the same stepper. A model's tool call returns that
	 *  read's result after this step runs, so the model doesn't request the read next. `StepCalls.answered` in call-step.ts states
	 *  how a failed step combines with the read. */
	answeredBy?: string;
	/** For a claim, what it checks, from its parameters' terms as its line states them: its reasoning task, its axiom and the
	 *  entailment, which a line's validation returns and the claim's result states. */
	entails?: (terms: ReadonlyMap<string, string>) => TEntailment;
	/** The predicate of the registry the step proves where its method doesn't name it: member_of, which a domain's membership proves. */
	predicate?: typeof PREDICATE.memberOf;
	/** Offers this step to a model before the model requests discovery. A request to a model lists a small set of steps
	 *  first, so it doesn't carry the whole manifest. A step marked here is in that set, because it serves a request that can
	 *  open a conversation. Mark only a step that is the only way to perform its operation. A predicate returns whether
	 *  the step has work to do at that moment. A step offered where it can only refuse is one of the few
	 *  steps a model reads, so the model calls it and the turn keeps receiving refusals. */
	offeredBeforeDiscovery?: boolean | (() => boolean);
	// X-DECISION: a step flag marks the combinator that opens a hypothesis, so the read-statement derivation refuses it by declaration.
	/** A step that proves its statements under a hypothesis, as `assuming {set}, {statements}` does. A read statement doesn't hold it, so
	 *  no standing query evaluates under a hypothesis. */
	assumes?: true;
	/** A step that states the verdict of the waypoint it names, whatever it is, as `deployment requires {outcome}` does. A feature that states one doesn't rely on the waypoint, so its gate
	 *  doesn't read it. */
	judges?: true;
	gwta?: string;
	exact?: string;
	/** Each rule whose outcome a line unifies with resolves the line to this step. The pattern of the rule's outcome parses the line,
	 *  and the step the line resolves to holds that rule as its lines parsed (`TWaypointRule`). A step that states rules doesn't
	 *  declare a pattern. */
	rules?: () => readonly TStatedRule[];
	/** A prose line resolves to this step. The step doesn't declare a pattern. A line is prose where a step's pattern
	 *  doesn't match it and the line is a sentence or starts with a character other than a letter
	 *  (Resolver.findSingleStepAction). */
	prose?: boolean;
	/** Returns whether the step consumes the line at `lineIndex` of `allLines`, the lines of the feature at `path`, so the line doesn't run where the feature
	 *  reaches it. `actualSourcePath` is the file that states the line, a background's where the feature includes one, where its base is stated. */
	resolveFeatureLine?: (line: string, path: string, allLines: readonly string[], lineIndex: number, actualSourcePath: string | undefined) => boolean;
	/**
	 * What a call of the step produces (`contract.ts`). A step that returns products declares their domain, the domain of each
	 * product field, or the statement parameter whose products it returns. Dispatch asserts each product as a typed fact and
	 * refuses products whose domain the step doesn't name; the producer rules, discovery and the JSON Schema a step exposes read it.
	 */
	contract?: TStepContract;
	/** For a step whose contract declares `written`, applies what its products declare, such as a rule or a type. Dispatch calls it once it has
	 *  written the products, so products the store refuses don't apply. */
	onWritten?(products: Readonly<Record<string, unknown>>): void;
	/**
	 * For a step that returns the products of its statement (`contract.products.of`), the listing its line's values state, which makes
	 * something of the list the domain of the statement's last step declares. Dispatch refuses a statement whose last step
	 * doesn't return a declared list, and the listing's refusal.
	 */
	transformsList?(values: TStepArgs): TListing;
	/** For a list combinator, its line's values as its listing reads them, which it reads from what the world holds as the step runs,
	 *  such as the principal a caller comparison names or the concepts that fall under a concept comparison's concept. Dispatch calls it before
	 *  `transformsList` and `listQuery`, and passes them the values it returns. */
	resolvesValues?(values: TStepArgs): Promise<TStepArgs>;
	/** For a list combinator, the order, offset or limit its listing states, which a read that takes a list query applies at
	 *  its source in its place. */
	listQuery?(values: TStepArgs): TListQuery;
	/**
	 * For a step whose products domain declares a list, the arguments that read its list in the order, from the offset and to
	 * the limit a query states, so its source counts the whole list. Returns undefined where the step's arguments state a part
	 * of the query, since the query would replace it, and the listings then apply to the list the step reads.
	 */
	takesListQuery?(args: TStepArgs, query: TListQuery): TStepArgs | undefined;
	/**
	 * Maps each parameter that names a record by its id (`record-id`) to the parameter that names the record's type
	 * (`persisted-type` or `domain-key`). `get {label} {id}` declares `{ id: "label" }`. A step that takes two records
	 * names both.
	 */
	recordIds?: Record<string, string>;
	/** Set where what the step reads makes its statement false, or where its statement isn't about records. Without it the step finds its statement false because it reads no record that
	 *  makes it true. A caller that doesn't read every record can't be told that there is none, so for it such a statement is unknown (`judgedByRead`). */
	refutedByRead?: true;
	/**
	 * Maps each parameter that takes a record's fields to the parameter that names the record's type.
	 * `create {label} {data}` declares `{ data: "label" }`. The fields are those the named type's schema states, so a
	 * form renders an input for each field.
	 */
	recordData?: Record<string, string>;
	/**
	 * Maps each parameter that takes the arguments of another step to the parameter that names the step (`step-method`). `propose {proposedStep} with {proposedArgs}` declares
	 * `{ proposedArgs: "proposedStep" }`, so a form renders the inputs of the named step.
	 */
	stepArgs?: Record<string, string>;
	/**
	 * Which of the step's products its lifecycle event keeps. Absent or true keeps all of them. With `false` the event
	 * doesn't keep them. Set `false` for a step whose products are bulk payload that a caller reads from the action result
	 * or a separate fetch. A query's rows and a captured page's HTML are bulk payload. Keeping that payload would enlarge
	 * the in-memory event stream. A function keeps the subset it returns, for a product that mixes a small render
	 * descriptor with bulk payload. The event keeps the descriptor, so a view mounts again on replay, and a view reads the payload live
	 * through the reference. A function that returns undefined doesn't keep a product.
	 */
	retainProducts?: boolean | ((products: Record<string, unknown>) => Record<string, unknown> | undefined);
};

/** The products of a combinator, which are the products of the statement it proves. */
export const STATEMENT_PRODUCTS = { of: "statement" } as const;

/**
 * The formal readings the logic engine holds, by the step that declares each, with the engine's functor for it. A step
 * that declares a reading doesn't hold an action: the engine proves it from its statements.
 */
export const READING = {
	notThat: "not",
	ifThen: "if_then",
	anyOf: "any_of",
	allOf: "all_of",
	unknownWhether: "unknown_whether",
	refused: "refused",
	some: "some",
	every: "every",
	until: "until",
	ensure: "ensure",
	waypoint: "waypoint",
	apply: "apply",
	within: "within",
} as const;
export type TReading = (typeof READING)[keyof typeof READING];

/** The parameter in which a step that reads as until states how long it proves its statements again. */
export const UNTIL_DURATION = "duration";
/** The refusal of a line that reads as until without stating how long it proves its statements again. */
export const untilWithoutDuration = (line: string): string =>
	`\`${line}\` doesn't state how long to keep trying. Add a duration, such as \`within "5s"\`, to the line, and {${UNTIL_DURATION}} to its step's pattern where the pattern doesn't take one.`;

/** The option of a scenario's heading that states a requirement the steppers don't provide yet. */
const PENDING = "Pending";
/** A scenario's heading. */
export const SCENARIO_HEADING = `(${PENDING} )?Scenario: {scenario: ${DOMAIN_TITLE}}`;
/** Whether a line's step is the heading of a pending scenario, whose lines don't resolve or run. */
export const isPendingScenario = (action: TStepAction): boolean => action.actionName === SCENARIO_START && statedOptions(action).includes(PENDING);
/** The title a feature's or a scenario's heading states: the value of its pattern's one placeholder. */
export const titleOf = ({ stepValuesMap }: TStepAction): string => itemAt(Object.values({ ...stepValuesMap }), 0).term;

/** The predicates of the registry that a step's method doesn't name: member_of(V, D), which a domain's membership step proves
 *  and a formula's guard states, and precedes(D, A, B), which holds where the order of an ordered domain D puts A before B. */
export const PREDICATE = { memberOf: "member_of", precedes: "precedes" } as const;

/** A waypoint's rule as a step states it: its outcome as written and as the pattern that parses a goal, the lines of its proof as
 *  written, the lines of its wayfare, the plan that makes the proof hold, and the line that states it. A feature's rule applies in that feature alone,
 *  its `scope`, and a background's or a saved rule applies in every feature. Its `library` names where it is stated: the
 *  package whose background states it, the feature that states it, or `saved`. A rule over step records names the stepper
 *  whose steps it reads `after`: its proof is proved after each step of that stepper that a feature's line states. Its
 *  `description` states what it establishes: the title of the wayfare that states it, a saved waypoint's title, or the line
 *  of a rule over step records, which states the rule itself. */
export type TStatedRule = {
	outcome: string;
	description: string;
	pattern: string;
	proof: TStepInput[];
	wayfare: TStepInput[];
	source: { path: string; lineNumber?: number };
	library: string;
	scope?: string;
	/** The actions that a saved rule's lines run under (`savedLinesContext`), and undefined for a rule that a feature or a background states. */
	savedUnder?: readonly TAction[];
	after?: string;
};

/** A waypoint's rule with each line of its proof and of its wayfare parsed once to the step it resolves to, in the scope that states
 *  the rule. A line that doesn't resolve to one step is a Resolver error step, whose action returns why. */
export type TWaypointRule = Omit<TStatedRule, "proof" | "wayfare"> & { proof: readonly TFeatureStep[]; wayfare: readonly TFeatureStep[] };

/** Where a rule is stated: its source path, and its line where the source states one. */
export const ruleStatedAt = ({ source }: Pick<TStatedRule, "source">): string => (source.lineNumber === undefined ? source.path : `${source.path}:${source.lineNumber}`);

/** A step that a stepper's action performs. Dispatch passes the action its arguments and the feature step being run. */
type TActionStep = { action(args: TStepArgs, featureStep: TFeatureStep): Promise<TActionResult> | TActionResult; reading?: undefined; rule?: undefined; context?: undefined };
/** The context a step opens around each call of the statements it states, such as a narrowed authority or an element of a
 *  page: it runs a call inside the context and returns the call's result. A proof applies the context around each call
 *  apart, from the chain of the proof's own engine, so a context scopes the call it wraps and doesn't hold a resource the calls
 *  need for as long as its step stays open. */
export type TStepContext = <T>(run: () => Promise<T>) => Promise<T>;
/** Why a step that reads as within doesn't open its context: a refusal's cause and remedy, or a failure's message. */
export type TContextRefusal = TCausedRefusal | { refused: string };

/** A step that the logic engine proves by its reading. A waypoint's step holds its rule, and a step that reads as `within`
 *  opens its context from its arguments, or refuses with the reason it can't open it, as its result or as the refusal it throws. */
type TReadingStep = { reading: TReading; rule?: TWaypointRule; context?(args: TStepArgs, featureStep: TFeatureStep): Promise<TStepContext | TContextRefusal>; action?: undefined };

export type TStepperStep = TStepperStepBase & (TActionStep | TReadingStep);

// ============================================================================
// Typed step declaration
// ============================================================================

/** The text inside each pair of braces of a pattern, such as `what: variable-name`. */
type TPlaceholderTexts<P extends string> = P extends `${string}{${infer Inner}}${infer Rest}` ? Inner | TPlaceholderTexts<Rest> : never;
/** The text of the group that ends at a `)?`: the text after the last `(` before it. */
type TLastGroup<G extends string> = G extends `${string}(${infer Inner}` ? TLastGroup<Inner> : G;
/** The text of each optional group `(...)?` of a pattern. */
type TOptionalGroups<P extends string> = P extends `${string}(${infer Group})?${infer Rest}` ? TLastGroup<Group> | TOptionalGroups<Rest> : never;
/** A text with the spaces at its start and its end removed. */
type TTrimmed<S extends string> = S extends ` ${infer T}` ? TTrimmed<T> : S extends `${infer T} ` ? TTrimmed<T> : S;
/** A placeholder's name: its text before the colon, as `placeholderOf` in phrase.ts reads it. */
export type TPlaceholderName<I extends string> = TTrimmed<I extends `${infer N}:${string}` ? N : I>;
/** A placeholder's domain: its text after the colon, or `string` where the placeholder doesn't name one. */
export type TPlaceholderDomain<I extends string> = I extends `${string}:${infer D}` ? (TTrimmed<D> extends "" ? typeof DOMAIN_STRING : TTrimmed<D>) : typeof DOMAIN_STRING;
/**
 * The value an action receives for a parameter of a domain. A union domain's parameter receives the resolved TStepValue, since
 * the step selects its behaviour by the value's domain (`StepArguments` in populate-action-args.ts). Every other parameter
 * receives the value its domain coerces, of the type the domain's DomainTypes entry states. A domain without an entry, or a
 * domain key that isn't a literal type, gives TStepValueValue.
 */
type TDomainValue<D extends string> = string extends D
	? TStepValueValue
	: D extends `${string}${typeof DOMAIN_UNION}${string}`
		? TStepValue
		: D extends keyof DomainTypes
			? DomainTypes[D]
			: TStepValueValue;
/** The placeholder texts of a pattern's optional groups. A line that leaves a group out doesn't state the group's parameters. */
export type TOptionalTexts<P extends string> = TPlaceholderTexts<TOptionalGroups<P>>;
/** The placeholder texts every line of a pattern states: those outside its optional groups. */
export type TRequiredTexts<P extends string> = Exclude<TPlaceholderTexts<P>, TOptionalTexts<P>>;
/**
 * The arguments an action receives from its step's pattern: a property for each placeholder, by its name, of its domain's
 * value type. A placeholder inside an optional group is an optional property. A pattern without a literal type, such as one
 * a function builds as a plain string, gives `never`, as does a step without a pattern, so its action can't read an argument; a
 * function states its pattern as a template literal type to type its arguments.
 */
// U-DECISION: declareSteps infers each pattern as `unknown` where a step doesn't state one, since a constraint of string fails the
// whole inference there, so a pattern that isn't a literal string, absent or widened, gives `never`.
export type TArgsOf<P> = P extends string ? TArgsOfPattern<P> : never;
type TArgsOfPattern<P extends string> = string extends P
	? never
	: P extends `${string})?${string}`
		? TArgsOfTexts<TRequiredTexts<P>> & Partial<TArgsOfTexts<TOptionalTexts<P>>>
		: TArgsOfTexts<TPlaceholderTexts<P>>;
/** A property for each placeholder text, by its name, of its domain's value type. */
type TArgsOfTexts<I extends string> = { [Text in I as TPlaceholderName<Text>]: TDomainValue<TPlaceholderDomain<Text>> };
/** The arguments a step's `takesListQuery` returns `Q`, which dispatch passes to the action in place of the line's. A step
 *  that doesn't state one, whose `Q` is unknown, doesn't add any. */
type TListArgs<Q> = unknown extends Q ? never : Exclude<Q, undefined>;
/** The arguments an action receives: its pattern's, and those its `takesListQuery` adds, which are absent where a list
 *  combinator doesn't state a query. */
type TActionArgs<P, Q> = unknown extends Q ? TArgsOf<P> : TArgsOf<P> & Partial<TListArgs<Q>>;
/** A step whose action receives the arguments its pattern `P` types, with those its `takesListQuery` adds. */
type TDeclaredAction<P, Q> = {
	takesListQuery?: (args: TArgsOf<P>, query: TListQuery) => (TListArgs<Q> & TStepArgs) | undefined;
	action: (args: TActionArgs<P, Q>, featureStep: TFeatureStep) => Promise<TActionResult> | TActionResult;
	reading?: undefined;
	rule?: undefined;
	context?: undefined;
};
/** A reading as `declareSteps` takes it: the context it opens takes the arguments its pattern `P` states, as an action does. */
type TDeclaredReading<P> = Omit<TReadingStep, "context"> & { context?(args: TArgsOf<P>, featureStep: TFeatureStep): Promise<TStepContext | TContextRefusal> };
/** A step as `declareSteps` takes it: its pattern `P`, as a gwta or an exact line, and an action typed by that pattern, or a reading. */
export type TDeclaredStep<P, Q = unknown> = Omit<TStepperStepBase, "takesListQuery"> & { gwta?: P; exact?: P } & (TDeclaredAction<P, Q> | TDeclaredReading<P>);
/** Whether a contract, as its step writes it, is one that writes nothing and does nothing outside the store, where `A` is the Action type its stepper
 *  states for every step. A contract typed as `TStepContract` states each field as optional, so it isn't judged here. */
type TReadsOnly<C, A> = "written" extends keyof C ? false : C extends { changes: infer G } ? (G extends readonly never[] ? TActsAsRead<C, A> : false) : TActsAsRead<C, A>;
type TActsAsRead<C, A> = (C extends { actionType: infer Own } ? Own : A) extends (typeof OUTSIDE_ACTION)["read" | "view"] | undefined ? true : false;
/** What a read lacks that states neither a level of what it reads nor an action of its own: a read action alone says who may call it, and not what it reads. A step this type doesn't judge is judged as it registers (`requiredAction`). */
type TLacksOfRead<S, A> = S extends { readsAt: AccessLevel } | { readsRecordsAt: AccessLevel } | { processGrants: unknown }
	? unknown
	: S extends { capability: infer Action }
		? Action extends TReadsNothing
			? unknown
			: Action extends TReadAction
				? TStatesLevel
				: unknown
		: S extends { contract: infer C }
			? TReadsOnly<C, A> extends true
				? TStatesLevel
				: unknown
			: unknown;
type TStatesLevel = { readsAt: AccessLevel } | { readsRecordsAt: AccessLevel };
/** The key under which a stepper's steps hold where `declareSteps` was called, which a step's definition links as its source. */
export const STEPS_SOURCE: unique symbol = Symbol("stepsSource");
/** A stepper's steps as `declareSteps` takes them, each by its name with its pattern `T[K]` and its list arguments `Q[K]`. */
type TDeclaredSteps<T extends Record<string, unknown>, Q = Record<never, never>> = { [K in keyof T]: TDeclaredStep<T[K], K extends keyof Q ? Q[K] : unknown> };
/** A stepper's steps as `declareSteps` returns them: each typed by its literal pattern, and the call site that declared them. */
export type TDeclaredStepsOf<T extends Record<string, unknown>, Q = Record<never, never>> = TDeclaredSteps<T, Q> & TStepsSource;
/** Where a stepper's steps were declared, under a key that a listing of its steps by name doesn't read. */
export type TStepsSource = { readonly [STEPS_SOURCE]: TCallSite };
/** The list arguments each step's `takesListQuery` returns, by the step's name. */
type TListArgsOf<Q> = { [K in keyof Q]: { takesListQuery?: (args: never, query: TListQuery) => Q[K] } };

/**
 * Declares a stepper's steps, recording the call site that declares them, which a step's definition links as its source. Each step's pattern is read as its literal type `T[K]`, and its action's arguments are typed from
 * the pattern's placeholders, so an action that reads a parameter its pattern doesn't state, or reads it as another type,
 * doesn't compile. TypeScript infers `T` from the patterns alone, since a pattern inferred with the rest of its step widens to
 * string. A step without a pattern, such as a prose step or a rule's, takes `unknown`, whose action doesn't receive arguments. `Q`
 * is what each `takesListQuery` returns, which its action also receives. TypeScript infers it where `takesListQuery` states
 * its parameters' types, and checks those types against the pattern. `S` is each step as written, so a caller reads a step's
 * action, or its reading, by the step's name. An exact line doesn't state placeholders, so its action receives `{}`.
 * `actionType` is the schema.org Action type of what every step does outside the store, which a step's contract states instead
 * where it differs, so a stepper states its effect once.
 */
export const declareSteps = <const T extends Record<string, unknown>, Q, S extends Record<keyof T, object>, A extends TOutsideAction | undefined = undefined>(
	steps: TDeclaredSteps<T, Q> & TListArgsOf<Q> & S & { [K in keyof S]: TLacksOfRead<S[K], A> },
	actionType?: A,
): TDeclaredStepsOf<T, Q> & S => ({
	...(actionType === undefined ? steps : (Object.fromEntries(Object.entries(steps).map(([key, step]) => [key, typedStep(step, actionType)])) as typeof steps)),
	[STEPS_SOURCE]: declaringCaller("declareSteps", new Error().stack),
});

/** Returns a step whose contract states `actionType` where it doesn't state an Action type of its own. */
const typedStep = (step: { contract?: TStepContract }, actionType: TOutsideAction) =>
	step.contract === undefined || step.contract.actionType !== undefined ? step : { ...step, contract: { ...step.contract, actionType } };

/** Returns where a stepper's steps were declared: the call site of its declareSteps. */
export const stepsSource = (steps: AStepper["steps"]): TCallSite => steps[STEPS_SOURCE];

export interface CStepper {
	new (): AStepper;
}

// ============================================================================
// Cycle ordering
// ============================================================================

/** The position at which a stepper's cycle method runs among the steppers that implement it. A lower position runs first. */
export type IStepperWhen = { [K in keyof IStepperCycles]?: number };

/** The positions a stepper states in `cyclesWhen`. A stepper that doesn't state a position for a method runs at `UNSTATED`,
 *  between the first and the last. */
export const CycleWhen = { FIRST: -999, UNSTATED: 0, LAST: 999 } as const;

// ============================================================================
// Observation, concerns, cycles
// ============================================================================

export interface IStepperConcerns {
	domains?: TDomainDefinition[];
	/** The relations the stepper's contract statements share, each declared once. */
	relations?: TRelation[];
	/** The tickers the stepper runs. The stepper that owns the urakata registry registers each one its options start in the featureStarted cycle, once each stepper's startFeature has returned. */
	tickers?: readonly TTickerDeclaration[];
	/** The URLs of the files in the module's `updates` folder, in the order of their versions. Each exports `updates`, the updates that bring stored records to the shapes the
	 *  stepper's domains declare (`TRecordUpdate`). A store loads them where its records need one. */
	updates?: readonly string[];
	/** The components of the stepper that run calls a protocol of their own proves, each under the delegation the instance records to
	 *  it. The stepper that registers the authority's verifier records each one as actuality starts. */
	components?: readonly TComponentDelegation[];
	/** The page elements the stepper's views state, each by its concern, which `declareTargets` declares. */
	targets?: readonly TConcernTargetDeclaration[];
	/** What the stepper adds to types other packages declare, by the label of each type. */
	augment?: Readonly<Record<string, TDomainAugmentation>>;
	/** The actor of the caller by each resolver's name, which a tally's `actorBy` names to state the caller's own record. */
	actorResolvers?: Readonly<Record<string, TActorResolver>>;
	/** The representation of each type whose records the stepper states as text in a format of the type's own, which the step that reads a record returns. */
	representations?: readonly TRepresentation[];
	/** The action phrase of each step the stepper declares, by its key: the words a surface shows for the step apart from the
	 *  arguments its pattern takes. Every step states one, which the step rules refuse a step without, so a label comes from the
	 *  declaration and not from the step's pattern read by a rule of thumb. */
	phrases?: Readonly<Record<string, string>>;
}

/** Returns the actor that a verified caller acts as, such as the instance's actor for a key that the instance delegated to, or
 *  undefined where the caller doesn't act as one. */
export type TActorResolver = (caller: TCallContext | undefined) => string | undefined;

export interface IStepperCycles {
	getConcerns?(): IStepperConcerns;
	startActuality?(features: TStartActuality): Promise<void> | void;
	startFeature?(startFeature: TStartFeature): Promise<void> | void;
	/** Runs once each stepper's startFeature has returned, before the feature's first step. */
	featureStarted?(startFeature: TStartFeature): Promise<void> | void;
	/** Runs before a type that is declared as actuality runs registers, so a store holds the type before a record of it can be written. A stepper that can't hold the type throws, and
	 *  the type isn't declared. */
	declaringType?(declaring: TDeclaringType): Promise<void>;
	startScenario?(startScenario: TStartScenario): Promise<void>;
	beforeStep?(beforeStep: TBeforeStep): Promise<void>;
	/** A stepper that doesn't change how the step ends returns undefined. */
	afterStep?(afterStep: TAfterStep): Promise<TAfterStepResult | undefined>;
	endScenario?(): Promise<void>;
	/** Finishes and records the feature's work. What another stepper holds for the feature stands until each stepper's endFeature has returned, so a report written here reads all of it. */
	endFeature?(endedWith: TEndFeature): Promise<void>;
	/** Runs once each stepper's endFeature has returned, and releases what the stepper held for the feature: its authority, its pages, its server or its store. */
	featureEnded?(endedWith: TEndFeature): Promise<void> | void;
	onFailure?(result: TFailureArgs): Promise<void>;
	endActuality?(results: TEndActuality): Promise<void>;
	onEvent?(event: THaibunEvent): Promise<void> | void;
}

type TStartActuality = TResolvedFeature[];
export type TEndFeature = { featurePath: string; shouldClose: boolean; isLast: boolean; okSoFar: boolean; continueAfterError: boolean; thisFeatureOK: boolean };
/** Actuality's result when its features end. `stays` is true where actuality keeps serving after them.
 *  `staysAfterActuality` computes it from `HAIBUN_STAY`. */
export type TEndActuality = TExecutorResult & { stays: boolean };
export type TStartFeature = { resolvedFeature: TResolvedFeature; index: number };
/** The name of a type about to register, and the registered domains with the type's own among them. */
export type TDeclaringType = { label: string; domains: Readonly<Record<string, TRegisteredDomain>> };
export type TStartScenario = { scopedVars: FeatureVariables };
export type TBeforeStep = { featureStep: TFeatureStep };
export type TAfterStep = { featureStep: TFeatureStep; actionResult: TActionResult };
/** A failed feature, and the step that failed where one did: a feature also fails on an error outside its steps. */
export type TFailureArgs = { featureResult: TFeatureResult; failedStep?: TStepResult };
/** The outcome an afterStep cycle returns for a step. `rerunStep` runs the step again, `nextStep` continues past its failure,
 *  and `failed` fails the step with the reason it holds and the verdict `verdict` states, or unknown, and untested where `untested`
 *  states its cause is outside the actuality. */
export type TAfterStepResult = { rerunStep?: boolean; nextStep?: boolean; failed?: string; verdict?: TVerdict; untested?: true };

export type StepperMethodArgs = {
	[K in keyof IStepperCycles]: Parameters<NonNullable<IStepperCycles[K]>>[0];
};
