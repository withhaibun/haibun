import { namedByItself } from "../domains/record-identity.js";
import { ActionSchema, NamedActionSchema } from "../domains/actions.js";
import { notRegisteredStepRefusal } from "../steps/pipelines/step-registry.js";
import { REFUSAL_CAUSE } from "../domains/refusal-terms.js";
import * as z from "zod";
import { DOMAIN_GRAPH_QUERY, RecordQuerySchema, DOMAIN_DENSITY_QUERY, DensityRequestSchema, DOMAIN_RECORD_SELECTION, RecordSelectionSchema } from "../steps/domains/quad-types.js";
import { fromJsonText, JsonObjectTextSchema } from "../domains/json-text.js";
import { fieldComparisonSchema } from "../domains/lists.js";
import { DOMAIN_FILE_DATA, DOMAIN_IMAGE_REFERENCE, FileDataSchema, ImageReferenceSchema, recordedFileData } from "../domains/media-object.js";
import { influenceDomainDefinition } from "../records/domains/influence.js";
import { seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { outsideActivityDomainDefinition } from "../actuality/domains/outside-activity.js";
import { TRACE_RECORD_DOMAINS } from "../actuality/domains/trace-records.js";
import { factDomainDefinition } from "../records/domains/facts.js";
import { variableDomainDefinition } from "../records/domains/variables.js";
import { classDomainDefinition, propertyDomainDefinition } from "../records/domains/ontology.js";
import { DOMAIN_FIELD, DOMAIN_LABEL, DOMAIN_RECORD_DOMAIN, DomainRecordSchema } from "../records/domains/domain-record.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { mediaTypeForPath } from "../domains/media-type-extensions.js";
import { READ_FILES_ACTION, STORAGE_FILES, storageMissingRefusal, type TStorageFilesPort } from "../domains/storage-port.js";
import { requireHeld } from "../steps/pipelines/gate.js";
import { hostFilesOf } from "../steps/domains/host-files.js";
import { refusalError } from "../transport/domains/rpc-wire.js";
import { RDFS_DATATYPE } from "../domains/vocabularies.js";
import { Access, AccessLevelSchema, CLASS_LABEL, PRINCIPAL_DOMAIN, HELD_BY, LinkRelations, type TDomainDefinition, VISIBILITIES } from "../domains/resources.js";
import { runSteppers, type TWorld } from "../actuality/domains/world.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, IndividualAddressSchema } from "../domains/references.js";
import { DOMAIN_TIME_WINDOW, TimeWindowSchema } from "../records/domains/time-window.js";
import {
	DOMAIN_ACTIONS,
	DOMAIN_DATE,
	DOMAIN_JSON,
	DOMAIN_JSON_OBJECT,
	DOMAIN_LINK,
	DOMAIN_NUMBER,
	DOMAIN_RECORD_ID,
	DOMAIN_STATEMENT,
	DOMAIN_CLAUSE,
	DOMAIN_READ_STATEMENT,
	DOMAIN_CONJUNCTS,
	DOMAIN_ALTERNATIVES,
	takesOneStatement,
	DOMAIN_STRING,
	DOMAIN_TEXT,
	DOMAIN_MEMBER_NAME,
	DOMAIN_VARIABLE_NAME,
	DOMAIN_DOMAIN_NAME,
	DOMAIN_FILE_PATH,
	DOMAIN_FILE_TREE,
	DOMAIN_REPOSITORY,
	DOMAIN_SOURCE_PATH,
	DOMAIN_GLOB,
	DOMAIN_ROUTE,
	DOMAIN_BEARER_TOKEN,
	DOMAIN_PERSISTED_TYPES,
	DOMAIN_BACKGROUND_NAMES,
	DOMAIN_STEP_PATH,
	DOMAIN_AS_OF,
	DOMAIN_STORE_NAME,
	DOMAIN_REQUEST_BEARER,
	DOMAIN_HOST_ID,
	DOMAIN_CONFIRMED_ACTIONS,
	DOMAIN_HELD_ACTIONS,
	DOMAIN_SIGNING_KEY,
	DOMAIN_ACCESS_LEVEL,
	DOMAIN_WRITE_LEVEL,
	DOMAIN_DURATION,
	DOMAIN_FIELD_COMPARISON,
	DOMAIN_STEP_METHOD,
	DOMAIN_LINK_REL,
	DOMAIN_VARIABLE_VALUE,
	DOMAIN_VERIFICATION_TIME,
	DOMAIN_WAYPOINT_ARGUMENT,
	DOMAIN_BOOLEAN,
	DOMAIN_LINE_COMMENT,
	DOMAIN_HYPERMEDIA_DECLARATION,
	DOMAIN_STATEMENT_LINES,
	listedSchema,
	actionsSchema,
	DOMAIN_REASON,
	DOMAIN_STEP_ACTION,
	DOMAIN_REFUSAL_CAUSE,
	DOMAIN_ALLOWED_ACTIONS,
	DOMAIN_EXPIRY,
	DOMAIN_RESULT_FORMAT,
	DOMAIN_TEXT_DIGEST,
	DOMAIN_INSTANCE_ADDRESS,
	individualRefDomain,
	backgroundNamesSchema,
	DOMAIN_TITLE,
	deriveNamingDomains,
	globSource,
	mapDefinitionsToDomains,
	recordIdInputSchema,
	NameSchema,
	createEnumDomainDefinition,
} from "../domains/domains.js";
import {
	DateSchema,
	DurationSchema,
	ExpirySchema,
	InstanceAddressSchema,
	NumberSchema,
	ReasonSchema,
	ResultFormatSchema,
	AsOfSchema,
	StepPathSchema,
	StringSchema,
	TextDigestSchema,
} from "../domains/value-schemas.js";
import { VerificationTimeSchema } from "../actuality/domains/verification-time.js";
import { waypointCallStatement } from "../steps/derivations/waypoint-call-statement.js";
import { WaypointCallSchema } from "../steps/domains/waypoint-call.js";
import { StatementValueSchema } from "../steps/domains/statement-value.js";
import { declareDomain } from "../domains/declared-at.js";
import { errorDetail, isRefusal } from "../domains/util.js";
import { refuseMisread } from "../actuality/pipelines/resolver.js";
import { featureStepOfCall } from "../steps/pipelines/call-step.js";

const [statementSchema] = StatementValueSchema.options;
/** A statement as a call states it: its step's method and the step's parameters. */
const StatementCallSchema = z.object({ method: z.string().min(1), params: z.record(z.string(), z.unknown()) }).strict();

/** The line of a call: its step's pattern with its parameters, each statement a parameter states as a call read as that call's
 *  line, so a call nests the calls of a statement's steps. Refuses a method actuality doesn't register, and a call whose line reads as another statement. */
function callLine(world: TWorld, { method, params }: z.infer<typeof StatementCallSchema>): string | { refused: string } {
	const tool = world.runtime.stepRegistry?.get(method);
	if (tool === undefined) return { refused: notRegisteredStepRefusal(method) };
	const stated: Record<string, unknown> = {};
	for (const [name, value] of Object.entries(params)) {
		const call = takesOneStatement(tool.paramDomainKeys.get(name)) ? StatementCallSchema.safeParse(value) : undefined;
		if (call === undefined || !call.success) stated[name] = value;
		else {
			const nested = callLine(world, call.data);
			if (typeof nested !== "string") return nested;
			stated[name] = nested;
		}
	}
	const step = featureStepOfCall(tool, stated, stated, [0]);
	// The host that runs a remote step reads its line.
	if (tool.stepDef === undefined) return step.in;
	try {
		refuseMisread(step, runSteppers(world), world);
	} catch (e) {
		return { refused: errorDetail(e) };
	}
	return step.in;
}

/** The definition of a domain `selector` whose value is a statement. A caller over a transport states a statement as a call: the method of its step and the step's
 *  parameters, which read as the step's line, or a waypoint's outcome and its values, which the instance builds as the waypoint's statement with the line it renders as. A
 *  list combinator's caller states the read it lists that way. */
const statementDomain = (world: TWorld, selector: string, description: string): TDomainDefinition =>
	declareDomain({
		selectors: [selector],
		schema: z.union([
			statementSchema,
			StatementCallSchema.transform((call, ctx) => statedOrIssue(callLine(world, call), ctx)),
			WaypointCallSchema.transform(({ waypoint, params }, ctx) => statedOrIssue(waypointCallStatement(waypoint, params, world.domains), ctx)),
		]),
		written: true,
		description,
		// A validated value is a line or the stated statement a waypoint call builds, which the schema doesn't take from a caller, so it is
		// read as a statement value rather than parsed by the schema again.
		coerce: (proto) => StatementValueSchema.parse(proto.value),
	});

/** Returns what a call states, or adds the call's refusal as the parse's issue. */
function statedOrIssue<T>(read: T | { refused: string }, ctx: z.RefinementCtx): T {
	if (!isRefusal(read)) return read;
	ctx.addIssue({ code: "custom", message: read.refused });
	return z.NEVER;
}

/** The Domain type, whose records core derives from the declarations, so the type states `heldBy: declarations`. */
const domainRecordDefinition: TDomainDefinition = declareDomain({
	selectors: [DOMAIN_RECORD_DOMAIN],
	schema: DomainRecordSchema,
	description: "A registered domain: its key, what it holds, its values where it is a set, the component that draws it where it is a view, and the type it is persisted as.",
	topology: {
		persistedAs: DOMAIN_LABEL,
		identity: namedByItself(DOMAIN_FIELD.name),
		type: RDFS_DATATYPE,
		id: DOMAIN_FIELD.name,
		heldBy: HELD_BY.declarations,
		// The declarations state how the deployment is set up, so a view groups the records they hold with configuration.
		configuration: true,
		accessLevel: Access.unrestricted,
		displayLabel: DOMAIN_FIELD.name,
		properties: {
			[DOMAIN_FIELD.name]: LinkRelations.IDENTIFIER.rel,
			[DOMAIN_FIELD.description]: LinkRelations.DESCRIPTION.rel,
			[DOMAIN_FIELD.values]: LinkRelations.TAG.rel,
			[DOMAIN_FIELD.component]: LinkRelations.TAG.rel,
			[DOMAIN_FIELD.topology]: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.json },
			[DOMAIN_FIELD.accessLevel]: LinkRelations.ACCESS_LEVEL.rel,
		},
		// A persisted domain's record links the Class of the type it is persisted as.
		edges: { [DOMAIN_FIELD.persisted]: { rel: LinkRelations.IS_RELATED_TO.rel, range: CLASS_LABEL } },
	},
});

/** The most bytes a property read of a file's text may copy into Node. */
const TEXT_MAX_BYTES = 4 * 1024 * 1024;

/** The files of the storage actuality loaded, and the path to open for `stated`, a file or, with `judgedTree`, a directory too, for the call in progress. Throws where the call may not
 *  read the host's files or that path, and, naming what to run, where actuality loaded a feature without a storage. */
function storageFileOf(world: TWorld, stated: unknown, by: "judged" | "judgedTree" = "judged"): { files: TStorageFilesPort; path: string } {
	requireHeld(world, READ_FILES_ACTION);
	const files = (world.runtime as Record<string, unknown>)[STORAGE_FILES] as TStorageFilesPort | undefined;
	if (files === undefined) throw new Error(storageMissingRefusal(stated));
	const path = hostFilesOf(world)[by](["read"], DOMAIN_FILE_PATH, String(stated));
	if (typeof path !== "string") throw refusalError(path);
	return { files, path };
}

/** A file's text as the loaded storage reads it. */
function storageText(world: TWorld, subject: unknown): string {
	const { files, path } = storageFileOf(world, subject);
	const read = files.readFile(path, "utf8");
	return typeof read === "string" ? read : read.toString("utf8");
}

/** Whether the loaded storage has a file or a directory at a path. */
function existsAt(subject: unknown, world: TWorld): Promise<boolean> {
	const { files, path } = storageFileOf(world, subject, "judgedTree");
	return Promise.resolve(files.exists(path));
}

const getCoreDomainDefinitions = (world: TWorld): TDomainDefinition[] => [
	// The types of the records core writes or derives: each step's record, the facts and variables actuality holds, the ontology,
	// and the registered domains.
	seqPathDomainDefinition,
	outsideActivityDomainDefinition,
	influenceDomainDefinition,
	...TRACE_RECORD_DOMAINS,
	factDomainDefinition,
	variableDomainDefinition,
	classDomainDefinition,
	propertyDomainDefinition,
	domainRecordDefinition,
	declareDomain({ selectors: [DOMAIN_STRING], schema: StringSchema, takesAny: true, description: "A plain string literal captured from feature text." }),
	declareDomain({ selectors: [DOMAIN_TEXT], schema: StringSchema, description: "Free text a person writes: a note, a question, a reason or a passage quoted, read as written." }),
	declareDomain({
		selectors: [DOMAIN_VARIABLE_NAME],
		schema: NameSchema,
		written: true,
		filled: true,
		description: "The name of a variable, as written in the line. Each {name} in it is replaced by the resolved value of name.",
	}),
	declareDomain({
		selectors: [DOMAIN_MEMBER_NAME],
		schema: NameSchema,
		written: true,
		filled: true,
		description: "The name that a statement about each member binds the member to, as written in the line. Each {name} in it is replaced by the resolved value of name.",
	}),
	declareDomain({
		selectors: [DOMAIN_IMAGE_REFERENCE],
		schema: ImageReferenceSchema,
		description: "An image: the location of its bytes in actuality's storage, and their media type.",
	}),
	declareDomain({
		selectors: [DOMAIN_FILE_DATA],
		schema: FileDataSchema,
		recordedAs: recordedFileData,
		description:
			"A file's contents as a data: URL: its text, or its bytes in base64, as a page reads a file. A step's record states the file's type and size in place of its bytes.",
	}),
	declareDomain({
		selectors: [DOMAIN_DOMAIN_NAME],
		schema: NameSchema,
		written: true,
		description: "The name of a domain or of a set, as written in the line: one a declaration declares, or one a statement ranges over.",
	}),
	declareDomain({ selectors: [DOMAIN_GLOB], schema: NameSchema, description: "A pattern in which * matches any sequence of characters." }),
	// The FilePath domain's readers take their files from the storage actuality loaded, which a storage publishes on the
	// world's runtime; a property read taken before any storage loaded refuses the step, naming what to run.
	declareDomain({
		selectors: [DOMAIN_FILE_PATH],
		schema: NameSchema,
		description: "The path of a file of the host, in a directory that READ_DIRECTORIES or WRITE_DIRECTORIES states.",
		properties: {
			// A file's text is copied within the ceiling, and checked at the file where a statement only checks whether it
			// holds, is, or contains a value, so a large file never enters a variable whole.
			text: {
				domain: DOMAIN_TEXT,
				maxBytes: TEXT_MAX_BYTES,
				read: (subject, world) => Promise.resolve(storageText(world, subject)),
				evaluate: (subject, operator, expected, world) => {
					const text = storageText(world, subject);
					const byteLength = new TextEncoder().encode(text).length;
					if (operator === "exists") return Promise.resolve({ matches: true, byteLength });
					if (operator === "eq") return Promise.resolve({ matches: text === String(expected), byteLength });
					if (operator === "contains") return Promise.resolve({ matches: text.includes(String(expected)), byteLength });
					if (operator === "matches") return Promise.resolve({ matches: new RegExp(globSource(String(expected)), "s").test(text), byteLength });
					return Promise.resolve(undefined);
				},
			},
			size: {
				domain: DOMAIN_NUMBER,
				maxBytes: 32,
				read: async (subject, world) => {
					const { files, path } = storageFileOf(world, subject);
					return (await files.lstatToIFile(path)).size;
				},
			},
			exists: { domain: DOMAIN_BOOLEAN, maxBytes: 8, read: existsAt },
			mediaType: { domain: DOMAIN_STRING, maxBytes: 256, read: (subject) => Promise.resolve(mediaTypeForPath(String(subject))) },
		},
	}),
	declareDomain({ selectors: [DOMAIN_TITLE], schema: NameSchema, written: true, description: "The title of a feature, scenario, wayfare or waypoint, as written in the line." }),
	declareDomain({
		selectors: [DOMAIN_WAYPOINT_ARGUMENT],
		schema: NameSchema,
		takesAny: true,
		description:
			"An argument in a call to a waypoint, for a placeholder in the waypoint's outcome pattern. It is quoted text, or the value of the variable that an unquoted name references. The wayfare and the proof read it as a runtime argument.",
	}),
	declareDomain({
		selectors: [DOMAIN_LINE_COMMENT],
		schema: z.string(),
		written: true,
		description: "The text of a line comment after `;;`, as written in the feature. Actuality doesn't act on it.",
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_FILE_TREE],
		schema: NameSchema,
		description: "The path of a file or a directory of the host, in a directory that READ_DIRECTORIES or WRITE_DIRECTORIES states.",
	}),
	declareDomain({
		selectors: [DOMAIN_REPOSITORY],
		schema: NameSchema,
		description: "A directory of a git repository: one that holds the sources this instance runs, or one in a directory that READ_DIRECTORIES states.",
	}),
	declareDomain({ selectors: [DOMAIN_SOURCE_PATH], schema: NameSchema, description: "The path of a source from the project's root, such as src/index.ts." }),
	declareDomain({ selectors: [DOMAIN_ROUTE], schema: NameSchema, description: "The path at which a web server serves a resource, such as /shu." }),
	declareDomain({
		selectors: [DOMAIN_BEARER_TOKEN],
		schema: NameSchema,
		description: "A token sent as `Authorization: Bearer` (RFC 6750). It grants its holder the access it carries.",
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_PERSISTED_TYPES],
		schema: listedSchema(NameSchema, "type"),
		description: "The persisted types of records, given as a list or as text separated by commas.",
	}),
	declareDomain({
		selectors: [DOMAIN_BACKGROUND_NAMES],
		schema: backgroundNamesSchema,
		written: true,
		description: "The names of the backgrounds a feature includes, given as a list or as text separated by commas, as written in the line.",
	}),
	declareDomain({
		selectors: [DOMAIN_STEP_PATH],
		schema: StepPathSchema,
		description: "A step's place in actuality: its dot-joined sequence path, such as 0.1.5.3, or an id that begins with one, as an event's does.",
	}),
	declareDomain({
		selectors: [DOMAIN_AS_OF],
		schema: AsOfSchema,
		description:
			"What a statement is proved as of: a step of actuality, as its dot-joined sequence path, such as 0.1.5.3, or an id that begins with one; or the time it is verified at, as an ISO 8601 date and time with its offset, such as 2027-01-01T00:00:00Z.",
	}),
	declareDomain({
		selectors: [DOMAIN_VERIFICATION_TIME],
		schema: VerificationTimeSchema,
		description: "The time a statement is verified at, which a comparison of a time names, with the period that ends by then where it states one.",
	}),
	declareDomain({ selectors: [DOMAIN_STORE_NAME], schema: StringSchema, description: "The name of a store a statement is proved against, in place of the default store." }),
	declareDomain({ selectors: [DOMAIN_HOST_ID], schema: NumberSchema, description: "The id of an instance this process launched, which a statement is sent to and run at." }),
	declareDomain({
		selectors: [DOMAIN_HELD_ACTIONS],
		schema: actionsSchema,
		description: `The actions a statement is narrowed to, such as \`Read:${Access.unrestricted}\` or \`WebPlaywright:attach\`, given as a list or as text separated by commas.`,
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_CONFIRMED_ACTIONS],
		schema: listedSchema(NamedActionSchema, "action"),
		description: "The actions a person confirms before a call takes them, such as `GraphStepper:deleteTyped`, each by its name, given as a list or as text separated by commas.",
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	individualRefDomain(DOMAIN_SIGNING_KEY, PRINCIPAL_DOMAIN, z.string().min(1), "The did:key of a key this process holds, which requests to other hosts are signed with."),
	declareDomain({
		selectors: [DOMAIN_REQUEST_BEARER],
		schema: NameSchema,
		description: "A bearer token (RFC 6750), which each HTTP request of a statement sends in its Authorization header. It grants its holder the access it carries.",
	}),
	// A line names a level by its word, as written. A read and a write state a level in domains of their own, since each is the one value
	// of its qualifier.
	createEnumDomainDefinition({ name: DOMAIN_ACCESS_LEVEL, values: [...VISIBILITIES], description: `The level a read reaches at most: ${VISIBILITIES.join(" or ")}.` }),
	createEnumDomainDefinition({
		name: DOMAIN_WRITE_LEVEL,
		values: [...AccessLevelSchema.options],
		description: `The level a record is written at: ${AccessLevelSchema.options.join(", ")}.`,
	}),
	declareDomain({
		selectors: [DOMAIN_DURATION],
		schema: DurationSchema,
		description: "A length of time, given as seconds or milliseconds, such as 2s or 30 ms, read as milliseconds.",
	}),
	declareDomain({
		selectors: [DOMAIN_FIELD_COMPARISON],
		schema: fieldComparisonSchema,
		written: true,
		filled: true,
		description: "A comparison of a field's value with a value: matches, is, is more than or is less than, then the value, such as is more than 3.",
	}),
	declareDomain({
		selectors: [DOMAIN_STEP_METHOD],
		schema: z.string().regex(/^[A-Za-z0-9_]+-[A-Za-z0-9_]+$/, "doesn't name a step: a step is named by its stepper and step joined by a hyphen"),
		description: "A step's name in a call: its stepper and step joined by a hyphen, such as Haibun-showSteps.",
	}),
	declareDomain({ selectors: [DOMAIN_LINK_REL], schema: NameSchema, description: "A link relation's name, as a statement's predicate uses it, such as cites." }),
	declareDomain({
		selectors: [DOMAIN_VARIABLE_VALUE],
		schema: z.unknown(),
		takesAny: true,
		description:
			"A value to assign to a variable or to compare with a variable's value. The step receives it as a TStepValue with its domain, and the variable's domain coerces it.",
	}),
	declareDomain({
		selectors: [DOMAIN_HYPERMEDIA_DECLARATION],
		schema: z.string().trim().min(1, EMPTY_DECLARATION_SAID),
		written: true,
		description: "A declared type's hypermedia declaration, as written in the line: its JSON-LD @context, or prose naming its fields.",
	}),
	declareDomain({
		selectors: [DOMAIN_STATEMENT_LINES],
		schema: fromJsonText(z.array(z.string().min(1)).min(1)),
		description: "Step lines, in order, as a JSON array: the lines a saved declaration states, as a feature states them.",
	}),
	declareDomain({ selectors: [DOMAIN_LINK], schema: StringSchema, description: "A URI string for a navigable link." }),
	declareDomain({
		selectors: [DOMAIN_NUMBER],
		schema: NumberSchema,
		description: "A numeric literal coerced with Number().",
		comparator: (value, baseline) => (value as number) - (baseline as number),
	}),
	declareDomain({
		selectors: [DOMAIN_DATE],
		schema: DateSchema,
		description: "A Date object coerced from an ISO timestamp, epoch milliseconds or a Date literal.",
		comparator: (value, baseline) => (value as Date).getTime() - (baseline as Date).getTime(),
	}),
	declareDomain({
		// Core declares this domain once, with RecordQuerySchema, so every step that takes a graph query validates it with one
		// schema. registerDomains keeps the first declaration of a domain key and skips later ones.
		selectors: [DOMAIN_GRAPH_QUERY],
		schema: fromJsonText(RecordQuerySchema),
		description: "A request for records from the graph: the class expression they are members of, in Manchester syntax, with sort order and a result limit.",
	}),
	declareDomain({
		selectors: [DOMAIN_RECORD_SELECTION],
		schema: fromJsonText(RecordSelectionSchema),
		description: "What a read of many types selects their records by: the level they are stored at, or `all` for every level its caller reads, and a window of time.",
	}),
	declareDomain({
		selectors: [DOMAIN_DENSITY_QUERY],
		schema: fromJsonText(DensityRequestSchema),
		description: "A request for the number of records of one type in each division of a span of time, grouped by a field that states each record's outcome.",
	}),
	declareDomain({
		selectors: [DOMAIN_ACTIONS],
		schema: actionsSchema,
		description: `The actions a caller holds or a delegation allows, such as \`Read:${Access.unrestricted}\` or \`WebPlaywright:attach\`, given as a list or as text separated by commas.`,
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_STEP_ACTION],
		schema: ActionSchema,
		description: `One action, such as \`Read:${Access.unrestricted}\` or \`VariablesStepper:given\`, as a step requires it.`,
	}),
	createEnumDomainDefinition({ name: DOMAIN_REFUSAL_CAUSE, values: Object.values(REFUSAL_CAUSE), description: "Why a step or a call was refused, by the name of its cause." }),
	declareDomain({
		selectors: [DOMAIN_REASON],
		schema: ReasonSchema,
		description:
			"Why an action is taken, which the `because` modifier states: one line of text that isn't blank, of a bounded length, without a control character, a character that reorders text or a double quote.",
	}),
	declareDomain({
		selectors: [DOMAIN_ALLOWED_ACTIONS],
		schema: actionsSchema,
		description: `The actions a delegation allows, which the \`allowing\` modifier states, such as \`Read:${Access.unrestricted}\`, given as a list or as text separated by commas.`,
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_EXPIRY],
		schema: ExpirySchema,
		description: "When what an action grants ends, which the `until` modifier states: an ISO 8601 date and time with its offset, such as 2027-01-01T00:00:00Z.",
	}),
	declareDomain({
		selectors: [DOMAIN_RESULT_FORMAT],
		schema: ResultFormatSchema,
		description: "The media type an action's result is written in, which the `as` modifier states, such as text/turtle.",
	}),
	declareDomain({
		selectors: [DOMAIN_TEXT_DIGEST],
		schema: TextDigestSchema,
		description: "The digest of the text an edit replaces, which the `replacing` modifier states, as a read of the text states it.",
	}),
	declareDomain({
		selectors: [DOMAIN_INSTANCE_ADDRESS],
		schema: InstanceAddressSchema,
		description: "The origin of the instance an action is taken at, which the `at` modifier states, such as https://a.example or http://localhost:8123.",
	}),
	declareDomain({
		selectors: [DOMAIN_INDIVIDUAL_ADDRESS],
		schema: fromJsonText(IndividualAddressSchema),
		description: "An individual, by its persisted type and its id, given as its JSON text or as the value.",
	}),
	declareDomain({
		selectors: [DOMAIN_TIME_WINDOW],
		schema: fromJsonText(TimeWindowSchema),
		description: "The window of time a read narrows its records to, as a graph query states one, given as its JSON text or as the value.",
	}),
	declareDomain({ selectors: [DOMAIN_RECORD_ID], schema: recordIdInputSchema, description: "The id of a record, of the type another parameter of the same step names." }),
	declareDomain({ selectors: [DOMAIN_JSON], schema: fromJsonText(z.json()), description: "A JSON value, given as its text or as the value." }),
	declareDomain({ selectors: [DOMAIN_JSON_OBJECT], schema: JsonObjectTextSchema, description: "A JSON object, given as its text or as the object." }),
	statementDomain(
		world,
		DOMAIN_STATEMENT,
		"A reference to another Haibun statement: its line, a call of its step by method and parameters, or a call of a waypoint by its outcome and values.",
	),
	statementDomain(world, DOMAIN_CLAUSE, "A reference to one Haibun statement that a connective doesn't join to another, stated as a statement is."),
	declareDomain({
		selectors: [DOMAIN_READ_STATEMENT],
		schema: z.string().min(1, "the statement is empty"),
		written: true,
		description:
			"A statement that reads and doesn't act: a step that writes nothing and acts on nothing outside the store, a combinator over such steps, or a waypoint read through its proof alone. A record holds one for a later evaluation, as a standing query does.",
	}),
	declareDomain({
		selectors: [DOMAIN_CONJUNCTS],
		schema: z.string().min(1),
		written: true,
		description: "The statements `and` joins, as a line writes them.",
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
	declareDomain({
		selectors: [DOMAIN_ALTERNATIVES],
		schema: z.string().min(1),
		written: true,
		description: "The statements `or` joins, as a line writes them.",
		descriptionMedia: MEDIA_TYPE.markdown,
	}),
];

// Returns the core domains as registered domains, with the naming domains that deriveNamingDomains adds.
/** The statement that a declaration holds no text. */
export const EMPTY_DECLARATION_SAID = "the declaration is empty";

export const getCoreDomains = (world: TWorld) => deriveNamingDomains(mapDefinitionsToDomains(getCoreDomainDefinitions(world), world.resolveOrigin), world.resolveOrigin);
