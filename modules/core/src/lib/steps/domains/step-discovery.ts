/**
 * The shape of actuality's declarations. A page, a remote host, an MCP host, a model and a feature line read the
 * declarations in this one shape.
 *
 * This module declares the step descriptor once. The registry holds one descriptor per step. The show steps step returns
 * the descriptors. An MCP host and a model receive tool definitions built from them. A remote host's proxy registers the
 * descriptors it reads. The browser imports this module, so it doesn't import the code that builds schemas.
 */
import * as z from "zod";
import { OwnRootSchema } from "../../domains/authority-types.js";
import { CountedFields, TypeCatalogSchema } from "../../domains/hypermedia.js";
import { HYPERMEDIA, shownIn } from "../../domains/protocol.js";
import { actionsRequired, isRead, readAction, RequirementFields, requirementsOf } from "../../domains/actions.js";
import { StepMethodSchema, type TStepMethod } from "./step-method.js";
import { DomainKeySchema } from "../../domains/domains.js";
import { Access } from "../../domains/resources.js";
import { EntailmentSchema } from "../../records/domains/claim.js";
import { RemedySchema } from "../../transport/domains/rpc-wire.js";
import { contractLines, StepContractSchema } from "./contract.js";
import type { TStepFormat } from "./stepper.js";
import { SourceLinkSchema, type TDeclaredLine, type TSourceFile, type TSourceLink, type TSourceName } from "../../domains/source-link.js";
import { ENTRY_KIND, WAYPOINTS_LISTED_AS } from "./waypoint-call.js";
import { DomainUiSchema } from "../../domains/domain-preview.js";
import type { TRegisteredDomain } from "../../domains/resources.js";

/** The lines and the methods of the steps that show actuality's declarations: the steps a caller may call, their
 *  definitions, and the steppers. The `Haibun` stepper declares them, so the configuration of an instance that serves
 *  callers lists `haibun`. */
export const SHOW_STEPS_LINE = "show steps";
export const SHOW_STEPS_METHOD = "Haibun-showSteps" as TStepMethod;
export const SHOW_STEP_DEFINITIONS_LINE = "show step definitions";
export const SHOW_STEP_DEFINITIONS_METHOD = "Haibun-showStepDefinitions" as TStepMethod;
export const SHOW_RESULT_SCHEMAS_LINE = "show result schemas";
export const SHOW_RESULT_SCHEMAS_METHOD = "Haibun-showResultSchemas" as TStepMethod;
/** The method of the read of a source file the instance links, and its parameters. */
export const SHOW_SOURCE_METHOD = "Haibun-showSource" as TStepMethod;
/** The method of the combinator that keeps the items of a statement's list that hold a text. */
export const MATCHING_METHOD = "Haibun-matching" as TStepMethod;
/** The method of the combinator that counts a statement's list and leaves its items out. */
export const COUNTING_METHOD = "Haibun-counting" as TStepMethod;
/** The methods of the combinators that keep the first items of a statement's list, and the items after the first. A caller
 *  over a transport reads a window of a list with them, stating the read as a call. */
export const LIMITED_TO_METHOD = "Haibun-limitedTo" as TStepMethod;
export const SKIPPING_METHOD = "Haibun-skipping" as TStepMethod;

/** The line of the read of what holds and of what its caller may call next, which the logic stepper declares. */
export const SHOW_UNIFICATION_LINE = "show unification";
/** What each first read a transport offers states of the waypoints, and of the read of what holds. */
export const WAYPOINTS_AMONG_STEPS = `Waypoints are in the same list, and are called in the same way as steps. Their kind is \`${ENTRY_KIND.waypoint}\`, and their methods begin with \`${WAYPOINTS_LISTED_AS}-\`. To see which steps can run next, or lead to a result, use \`${SHOW_UNIFICATION_LINE}\`.`;

/** The action the reads of actuality's declarations require: an unrestricted read. A caller reads them before it reads any step's
 *  declaration, so a caller names this action without a prior read. */
export const SHOW_STEPS_ACTION = readAction(Access.unrestricted);

/** The method of the step that resolves a line to one of the steps a caller may call. */
export const VALIDATE_STEP_METHOD = "Haibun-validateStep" as TStepMethod;

/** Whether a line resolves to one step: the method of that step, each of its parameters' terms as the line states them, the
 *  reading of each term whose domain states one and, for a claim, what it checks; or why the line doesn't resolve to exactly one,
 *  with the request of the action a proven caller lacks where the line states one step that caller may not call. */
export const StepValidationSchema = z.discriminatedUnion("valid", [
	z.object({
		valid: z.literal(true),
		method: z.string(),
		values: z.record(z.string(), z.string()),
		readings: z.record(z.string(), z.string()),
		entailment: EntailmentSchema.optional(),
	}),
	z.object({ valid: z.literal(false), error: z.string(), completions: z.array(z.string()), remedy: RemedySchema }),
]);

/** The product domains of the reads of actuality's declarations. Each holds a list, which the list combinators read. */
export const DOMAIN_STEP_SUMMARIES = "step-summaries";
export const DOMAIN_STEP_DEFINITIONS = "step-definitions";
export const DOMAIN_RESULT_SCHEMAS = "result-schemas";
/** The product domain of the read of a source file the instance links. */
export const DOMAIN_SOURCE_FILE = "source-file";

/** The JSON Schema of a step's arguments. It is an object with a property for each argument, and every property is required. */
/** A text a field may leave out, which each optional text field of these schemas shares. */
const OptionalText = z.string().optional();
const InputSchemaSchema = z.looseObject({ type: z.literal("object"), properties: z.record(z.string(), z.record(z.string(), z.unknown())), required: z.array(z.string()) });
export type TInputSchema = z.infer<typeof InputSchemaSchema>;

const StepFormatSchema = z.object({ mediaType: z.string().min(1), of: z.string().min(1).optional() }).strict() satisfies z.ZodType<TStepFormat>;

/** A step or a waypoint as every caller discovers it, in one shape, with its kind. One another host declares is named with that host's
 *  prefix. A waypoint's pattern is its outcome, its parameters are its outcome's placeholders, and its description is its wayfare's title. */
export const StepDescriptorSchema = z
	.object({
		/** Whether the entry is a step or a waypoint, which each reader that treats them apart reads. */
		kind: z.enum(ENTRY_KIND),
		/** The library that states a waypoint's rule. */
		library: OptionalText,
		method: StepMethodSchema,
		stepperName: z.string().min(1),
		stepperDescription: z.string().min(1),
		stepName: z.string().min(1),
		/** The step's line: its gwta, its exact text or its match. */
		pattern: z.string().min(1),
		/** The action phrase its stepper's concerns state for the step, the words a surface labels it with apart from its arguments. The
		 *  repository rules refuse a step a repository ships without one; a stepper a test declares may state none. */
		phrase: OptionalText,
		/** What the step does, which every step's declaration states. */
		description: z.string().min(1),
		/** The media type of the step's description, where the step declares one. A surface that shows the description renders it
		 *  in that media, as a markdown description renders through `<shu-markdown>`. */
		descriptionMedia: OptionalText,
		/** The domain of each parameter. */
		paramDomains: z.record(z.string(), DomainKeySchema),
		/** What a call of the step produces, and whether it is a read, where the step declares a contract (`contract.ts`). */
		contract: StepContractSchema.optional(),
		/** Each parameter naming a record by its id, with the parameter naming the record's type. */
		recordIds: z.record(z.string(), z.string()).optional(),
		/** Each parameter taking a record's fields, with the parameter naming the record's type. */
		recordData: z.record(z.string(), z.string()).optional(),
		/** Each parameter taking another step's arguments, with the parameter naming that step. */
		stepArgs: z.record(z.string(), z.string()).optional(),
		...RequirementFields,
		/** The reason a key calls the step by invoking its own root, where the step admits that root. */
		admitsOwnRoot: OwnRootSchema.optional(),
		/** The access levels of the records the step writes, where it states them for a route that calls it. */
		/** Whether the step is a kaname step of the types it takes, shown and listed first. */
		kaname: z.boolean(),
		/** Whether the step leaves a line, and its step's name, to another step whose pattern opens with the same words or that has the same name, where that one isn't a fallback. */
		fallback: z.boolean(),
		/** The formats the step states its result as text in, each by its media type, which a call names under `as`, and the type it is limited
		 *  to where it states that type's records alone. */
		formats: z.array(StepFormatSchema).min(1).optional(),
		/** Whether the step's result is the response to the turn that called it. That turn ends with the result and doesn't
		 *  send its model another request. */
		answersTheTurn: z.boolean(),
		/** The read step that returns what the step changed, where the step names one. `StepCalls.answered` calls it after the step,
		 *  whether the step passed or failed. */
		answeredBy: OptionalText,
		/** The origin of the instance that runs the step, where another instance runs it. A transport calls the step at
		 *  this origin. */
		remoteOrigin: OptionalText,
		inputSchema: InputSchemaSchema,
		/** The JSON Schema of the products the step returns, where it declares them. */
		outputSchema: z.record(z.string(), z.unknown()).optional(),
	})
	.strict();
export type TStepDescriptor = z.infer<typeof StepDescriptorSchema>;

/** A domain as a read of actuality's declarations states it. */
const DomainDiscoveryInfoSchema = z
	.object({
		description: OptionalText,
		values: z.array(z.string()).optional(),
		stepperName: OptionalText,
		/** The media type of the domain's description, where the domain declares one. A surface that shows the description renders
		 *  it in that media, as a markdown description renders through `<shu-markdown>`. */
		descriptionMedia: OptionalText,
		persistedAs: OptionalText,
		/** The domain's presentation: the component that renders it, the URL of the component's source, its labels and its preview. It
		 *  doesn't contain the component's source. A client loads the source from the URL. */
		ui: DomainUiSchema.optional(),
		/** The source that declares the domain, where `declareDomain` declared it. */
		[HYPERMEDIA.LINKS]: z.object({ source: SourceLinkSchema }).strict().optional(),
	})
	.strict();
export type TDomainDiscoveryInfo = z.infer<typeof DomainDiscoveryInfoSchema>;

/** The call that keeps the items of a read of actuality's declarations that hold a text: the read's line, under the matching combinator. */
const matchingLink = <L extends string>(text: string, statement: L) => ({ method: MATCHING_METHOD, params: { text, statement } }) as const;
const matchingLinkSchema = <L extends string>(statement: L) =>
	z.object({ method: z.literal(MATCHING_METHOD), params: z.object({ text: z.string(), statement: z.literal(statement) }).strict() }).strict();
const definitionLinksSchema = z.object({ definition: matchingLinkSchema(SHOW_STEP_DEFINITIONS_LINE) }).strict();

/** One stepper whose steps a read matched: its name, what it does, how many of its steps matched, and the read of the
 *  summaries of its steps. A stepper another host declares is named with that host's prefix. */
const StepperSummarySchema = z
	.object({ stepper: z.string(), description: z.string(), steps: z.number(), [HYPERMEDIA.LINKS]: z.object({ steps: matchingLinkSchema(SHOW_STEPS_LINE) }).strict() })
	.strict();
export type TStepperSummary = z.infer<typeof StepperSummarySchema>;

/** Whether the stepper a read of actuality's declarations lists as `stepper` declares the step named by `method`. */
const declares = (stepper: string, method: string): boolean => method.startsWith(`${stepper}-`);
/** How many of the steps named by `methods` the listed stepper declares. */
export const declaredCount = ({ stepper }: TStepperSummary, methods: readonly string[]): number => methods.filter((method) => declares(stepper, method)).length;
/** What the stepper that declares the step named by `method` does, as the read of the definitions states it among its steppers. */
export function stepperDescriptionOf(steppers: readonly TStepperSummary[], method: string): string {
	const declaring = steppers.find(({ stepper }) => declares(stepper, method));
	if (declaring === undefined) throw new Error(`the read of the step definitions lists the step ${method} and doesn't list its stepper`);
	return declaring.description;
}

/** Whether the caller of a read of actuality's declarations may call a step. A step the caller can't call is listed, so a link
 *  to it leads to the action it requires. */
const CallableFields = { callable: z.boolean() };

/** A step as a summary states it, with what a call of it requires, linking its definition. */
const StepSummarySchema = StepDescriptorSchema.pick({ kind: true, method: true, stepperName: true, pattern: true, description: true }).extend({
	...RequirementFields,
	...CallableFields,
	[HYPERMEDIA.LINKS]: definitionLinksSchema,
});
/** A domain as a summary states it, linking its definition. */
const DomainSummarySchema = z.object({ description: OptionalText, [HYPERMEDIA.LINKS]: definitionLinksSchema }).strict();
/** A step as a definition states it, linking its call, the schema of its result where it declares its products, and, for a step this instance declares, the source
 *  that declares it. The read states what each stepper does once, among its steppers, so the words of a stepper's description don't match each of its steps. */
const StepDefinitionSchema = StepDescriptorSchema.omit({ stepperDescription: true, outputSchema: true }).extend({
	...CallableFields,
	[HYPERMEDIA.LINKS]: z
		.object({ call: z.object({ method: z.string() }).strict(), resultSchema: matchingLinkSchema(SHOW_RESULT_SCHEMAS_LINE).optional(), source: SourceLinkSchema.optional() })
		.strict(),
});
export type TStepDefinition = z.infer<typeof StepDefinitionSchema>;

/** The JSON Schema of the products of one step that declares them. */
const ResultSchemaSchema = z.object({ method: StepMethodSchema, outputSchema: z.record(z.string(), z.unknown()) }).strict();
/** What a read of the result schemas returns: a counted list of each step that declares its products, with their schema. */
export const ResultSchemasSchema = z.object({ steps: z.array(ResultSchemaSchema), ...CountedFields }).strict();
export type TResultSchemas = z.infer<typeof ResultSchemasSchema>;

/** A predicate of the registry as a definition states it: its name, its parts with their domains and whether a line may leave
 *  each out, and, where a line states it, the line and the step whose method proves it. A formula names a predicate by its name, with
 *  its parts in order. */
const PredicateSchema = z
	.object({
		name: z.string(),
		parts: z.array(z.object({ name: z.string(), domain: z.string(), optional: z.boolean() }).strict()).readonly(),
		line: OptionalText,
		method: OptionalText,
		waypoint: OptionalText,
		description: OptionalText,
	})
	.strict();
export type TPredicate = z.infer<typeof PredicateSchema>;

/** How an offer of a waypoint marks it: its description, then its kind with the library that states its rule. */
export const waypointMark = ({ description, kind, library }: Pick<TStepDescriptor, "description" | "kind" | "library">): string => `${description} · ${kind} · ${library}`;

/** What a read of actuality's declarations returns: a counted list of every step actuality declares, as a summary or as a
 *  definition, each with whether its caller may call it. Both key their domains by name. */
export const StepSummariesSchema = z
	.object({ steppers: z.array(StepperSummarySchema), steps: z.array(StepSummarySchema), domains: z.record(z.string(), DomainSummarySchema), ...CountedFields })
	.strict();
export const StepDefinitionsSchema = z
	.object({
		/** The version of the declarations, which differs where what the instance declares differs. A caller that holds a list compares it with a count of the list, which
		 *  states it without the items. */
		version: z.string(),
		steppers: z.array(StepperSummarySchema),
		steps: z.array(StepDefinitionSchema),
		domains: z.record(z.string(), DomainDiscoveryInfoSchema),
		concerns: TypeCatalogSchema,
		/** The predicates that no definition states: a step's method names the predicate it proves, whose parts are its pattern's, unless this list names another. */
		predicates: z.array(PredicateSchema),
		...CountedFields,
	})
	.strict();
export type TStepSummaries = z.infer<typeof StepSummariesSchema>;
export type TStepDefinitions = z.infer<typeof StepDefinitionsSchema>;

/** A tool as MCP defines it. A model provider sends the same fields under its own field names. */
export type TToolDefinition = {
	name: string;
	description: string;
	inputSchema: TInputSchema;
	outputSchema?: TObjectSchema;
	annotations: { title: string; readOnlyHint: boolean; destructiveHint: boolean };
};

/** A JSON Schema of an object, as a tool's output schema states its structured content. */
type TObjectSchema = { type: "object"; properties?: Record<string, object>; required?: string[]; [key: string]: unknown };

/** Whether a step's products schema states an object, as a tool's output schema states its structured content. */
export const statesObject = (schema: TStepDescriptor["outputSchema"]): schema is TObjectSchema => schema?.type === "object";

/** The read of the summaries of a stepper's steps, by the stepper's name and the hyphen that separates a method's
 *  stepper from its step. */
export const stepperStepsLink = (stepper: string) => matchingLink(`${stepper}-`, SHOW_STEPS_LINE);
/** The read of the definitions of the steps whose definitions hold a text. */
export const definitionLink = (text: string) => matchingLink(text, SHOW_STEP_DEFINITIONS_LINE);
/** The read of the schemas of the results of the steps whose methods hold a text. */
const resultSchemaLink = (text: string) => matchingLink(text, SHOW_RESULT_SCHEMAS_LINE);

/** A step as a summary states it, with whether its caller may call it. */
export const stepSummary = ({ kind, method, stepperName, pattern, description, ...step }: TStepDescriptor, callable: boolean): TStepSummaries["steps"][number] => ({
	kind,
	method,
	stepperName,
	pattern,
	description,
	...requirementsOf(step),
	callable,
	[HYPERMEDIA.LINKS]: { definition: definitionLink(method) },
});
/** A domain as a summary states it. */
export const domainSummary = (domain: string, description: string | undefined): TStepSummaries["domains"][string] => ({
	description,
	[HYPERMEDIA.LINKS]: { definition: definitionLink(domain) },
});
/** The source that declares each step and each domain, where this instance declares it, as its definition links it, and the link of
 *  a line of a source file, where a package holds the file, as a refusal of a declaration that a feature's line states opens it. */
export type TDeclaredSources = {
	step(step: TStepDescriptor): TSourceLink | undefined;
	domain(domain: TRegisteredDomain): TSourceLink | undefined;
	line(line: TDeclaredLine): TSourceLink | undefined;
	/** The source path of the file at `file`, a path from the working directory, as a record states it, where a package that states its repository holds the file. */
	path(file: string): string | undefined;
	/** The link of the file `sourcePath` names, where a base names its package or the instance serves it, or undefined for any other text. */
	linkOf(sourcePath: string): TSourceLink | undefined;
	/** The source file named, with its text, where the instance serves it, or undefined for any other file. */
	read(source: TSourceName): TSourceFile | undefined;
};

/** A step as a definition states it, with whether its caller may call it, and the source that declares it where this instance does. */
export const stepDefinition = ({ stepperDescription: _statedOnce, outputSchema, ...step }: TStepDescriptor, callable: boolean, source?: TSourceLink): TStepDefinition => ({
	...step,
	callable,
	[HYPERMEDIA.LINKS]: {
		call: { method: step.method },
		...(outputSchema === undefined ? {} : { resultSchema: resultSchemaLink(step.method) }),
		...(source === undefined ? {} : { source }),
	},
});

/** The products of a read of the step summaries. */
export const ShownStepSummariesSchema = shownIn(StepSummariesSchema);
/** The products of a read of the step definitions, which a caller passes to the call that reads them. */
export const ShownStepDefinitionsSchema = shownIn(StepDefinitionsSchema);
/** The products of a read of the schemas of results. */
export const ShownResultSchemasSchema = shownIn(ResultSchemasSchema);
/** Parses the products of a read of the step summaries. */
export const readStepSummaries = (products: unknown): TStepSummaries => ShownStepSummariesSchema.parse(products);
/** Parses the products of a read of the step definitions. */
export const readStepDefinitions = (products: unknown): z.output<typeof StepDefinitionsSchema> => ShownStepDefinitionsSchema.parse(products);

/** What a tool states of a waypoint beside its description: its kind, its library, and what a call of it does. */
const waypointSaid = (library: string | undefined): string =>
	`A ${ENTRY_KIND.waypoint} of ${library}: a call proves its outcome, and runs its wayfare where its proof doesn't hold. Its result states its verdict.`;

/** A step or a waypoint as a tool: its method as the name, its pattern with its description, what a call of a waypoint does, its
 *  contract's sentences, each action it requires, the origin of the instance that runs it, the schema of its arguments, and the
 *  schema of its products where they state an object. */
export function toolDefinition(step: TStepDescriptor): TToolDefinition {
	const parts = [
		step.pattern,
		step.description,
		step.kind === ENTRY_KIND.waypoint ? waypointSaid(step.library) : undefined,
		...contractLines(step.contract),
		`Requires ${actionsRequired(step).join(" and ")}.`,
		step.remoteOrigin === undefined ? undefined : `Runs at ${step.remoteOrigin}.`,
	];
	// A read leaves the records as they are, and MCP takes a tool that doesn't state it reads as one that may destroy, so an act states it may.
	const annotations = { title: prettifyGwta(step.pattern), readOnlyHint: isRead(step), destructiveHint: !isRead(step) };
	const output = statesObject(step.outputSchema) ? { outputSchema: step.outputSchema } : {};
	return { name: step.method, description: parts.filter((part) => part !== undefined).join("\n\n"), inputSchema: step.inputSchema, ...output, annotations };
}

/** Returns a step's pattern as a reader reads it, without its optional groups (`set( empty)? {what}`). */
export const prettifyGwta = (gwta: string): string =>
	gwta
		.replace(/\(\s*[^()]*?\s*\)\?/g, "")
		.replace(/ {2,}/g, " ")
		.trim();

/** The call by which a caller reads the definitions of the steps a request needs, with the statement that reads them. */
export const MATCHING_DEFINITIONS_CALL = `${MATCHING_METHOD} with a text and the statement "${SHOW_STEP_DEFINITIONS_LINE}"`;

/** The text by which the matching combinator keeps steps, and how a caller states it. */
const MATCHING_TEXT = `${MATCHING_METHOD} keeps the steps and the waypoints that hold every word of its text, so pass a word one holds, such as its method, a verb of its pattern or a word of its description; a word added narrows the lookup, and fewer words widen one that finds nothing.`;

/** A stepper as the instructions list it: its name, how many of its steps the caller holds, and what it does. */
export const stepperLine = (stepper: string, steps: number, description: string): string => `- ${stepper} (${steps} steps): ${description}`;

/** Returns `ask` with each stepper of the steps the caller holds, with its name, what it does and how many of its steps it holds. */
const withSteppers = (ask: string, steppers: TStepperSummary[]): string =>
	steppers.length === 0
		? ask
		: `${ask}\n\nSteppers, each with how many of its steps can be looked up:\n${steppers.map((entry) => stepperLine(entry.stepper, entry.steps, entry.description)).join("\n")}`;

/** The instructions a caller receives before its first request. They name the step that reads actuality's declarations.
 *  They list each stepper of the steps the caller holds, with its name, what it does and how many of its steps the caller
 *  holds. The definition of show steps states how to read the declarations. An MCP host sets its instructions before any
 *  caller connects, so they don't list a stepper. */
export function stepsInstructions(steppers: TStepperSummary[]): string {
	const ask = `Call ${SHOW_STEPS_METHOD} to list the steps and the waypoints, ${MATCHING_METHOD} with a text and the statement "${SHOW_STEPS_LINE}" to find the one a request needs, and ${SHOW_STEP_DEFINITIONS_METHOD} under ${MATCHING_METHOD} to read its definition. ${MATCHING_TEXT} ${WAYPOINTS_AMONG_STEPS}`;
	return withSteppers(ask, steppers);
}

/** The instructions of a caller that reads the definitions of the steps a request needs in one call, as a model's turn does: each
 *  definition links its call, which the caller then makes. A text that matches more than `mostLinked` steps returns their summaries
 *  without their calls, so the caller narrows it. They list each stepper of the steps the caller holds. */
export function definitionsInstructions(steppers: TStepperSummary[], mostLinked: number): string {
	const ask = `Call ${MATCHING_DEFINITIONS_CALL} to read the definitions of the steps and the waypoints a request needs; each definition links its call, to be made next. A text that matches more than ${mostLinked} steps returns each one's method, pattern and the first sentence of its description without its call: pass the method of the one chosen as the text. ${MATCHING_TEXT} ${WAYPOINTS_AMONG_STEPS}`;
	return withSteppers(ask, steppers);
}
