/** The saved declaration type: statements a feature can declare, a waypoint with its proof and its wayfare or a type, parsed once as
 *  they are saved, which the instance states again from their statements as each feature starts after a restart. */
import { RECORD_REL } from "./call-links.js";
import { MADE_HERE } from "./record-identity.js";
import { HOLDING } from "./holding.js";
import * as z from "zod";
import { DECLARED_IN, LINES_DIGEST, PROV_PLAN } from "./vocabularies.js";
import { AllowedActionsSchema, type TAction } from "./actions.js";
import { canonicalJson, contentHash } from "./content-address.js";
import { Access, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "./resources.js";
import { DeclarationOriginSchema, declareDomain, ORIGIN_IN, originSaid, type TDeclarationOrigin } from "./declared-at.js";
import { StatedStatementSchema } from "../steps/domains/statement-value.js";
import { stepMethodName } from "../steps/domains/step-method.js";
import { WAYFARE_STEPPER } from "../steps/domains/waypoint-call.js";
import { VARIABLES_STEPPER } from "../../steps/domains/variables-actions.js";

export const SAVED_DECLARATION_LABEL = "SavedDeclaration";
export const SAVED_DECLARATION_DOMAIN = "saved-declaration";
/** The step that saves a waypoint's lines, and with them the actions that they run under. */
export const SAVE_DECLARATION_METHOD = stepMethodName(WAYFARE_STEPPER, "saveDeclaration");
/** The step that removes a saved declaration, and with it the actions that its lines run under. */
export const REMOVE_DECLARATION_METHOD = stepMethodName(WAYFARE_STEPPER, "removeSavedDeclaration");
/** The mark of the fields that state what a declaration's lines may do, which the steps that check the lines write alone. An import leaves such a field out. */
const WRITTEN_AS_SAVED = { writtenByEngine: [SAVE_DECLARATION_METHOD, stepMethodName(VARIABLES_STEPPER, "declareType")] } as const;
/** The one level a saved declaration is written at: the instance's own statements. */
export const SAVED_DECLARATION_LEVEL = Access.confidential;
export const SavedDeclarationSchema = PersistedVertexSchema.extend({
	/** What the declaration declares: a waypoint's outcome, or a type's domain key. */
	id: z.string().min(1),
	/** The statements as they were parsed when saved, each with its line, in order. */
	statements: z.array(StatedStatementSchema).min(1),
	/** Where the declaration was stated: a feature's step, or the step of a call outside a feature. */
	origin: DeclarationOriginSchema,
	/** The source of the file that states it, where a package holds the file. */
	sourcePath: z.string().min(1).optional(),
	generatedAtTime: z.string(),
	/** The actions that a waypoint's lines run under, of which each run holds those that its caller holds. None where the record states none: that of a declared type, since nothing of it runs, and that of lines
	 *  that no save here recorded actions for, as after an import. */
	allowedAction: AllowedActionsSchema.optional(),
	/** The digest of the statements that the actions were recorded for (`digestOfLines`). */
	linesDigest: z.string().optional(),
});
export type TSavedDeclaration = z.infer<typeof SavedDeclarationSchema>;

/** A saved declaration's record. It holds what it declares, its statements in order and where it was stated. WayfareStepper reads these
 *  records as each feature starts, so a declaration saved before a restart applies again. The type is a PROV plan whose steps are the
 *  statements. */
export const savedDeclarationDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "saved declaration", plural: "saved declarations" },
	selectors: [SAVED_DECLARATION_DOMAIN],
	schema: SavedDeclarationSchema,
	description:
		"What a saved declaration declares, a waypoint with its proof and its wayfare or a type, as its statements in order. The statements are declared again when each feature starts after a restart.",
	topology: {
		persistedAs: SAVED_DECLARATION_LABEL,
		identity: MADE_HERE,
		holding: { category: HOLDING.fact },
		accessLevel: SAVED_DECLARATION_LEVEL,
		type: PROV_PLAN,
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			statements: LinkRelations.STEP.rel,
			origin: { rel: LinkRelations.TAG.rel, iri: DECLARED_IN },
			sourcePath: LinkRelations.SOURCE_PATH.rel,
			allowedAction: { rel: LinkRelations.ALLOWED_ACTION.rel, ...WRITTEN_AS_SAVED },
			linesDigest: { rel: LinkRelations.TAG.rel, iri: LINES_DIGEST, ...WRITTEN_AS_SAVED },
		},
		displayLabel: "id",
		links: { [RECORD_REL.remove]: { method: REMOVE_DECLARATION_METHOD, param: "declaration", summary: "Remove this declaration, so its lines no longer run" } },
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});

/** The source path of the statements a declaration states: its feature's path, or the origin's text where a call stated it. */
export const originPath = (origin: TDeclarationOrigin): string => (origin.in === ORIGIN_IN.feature ? origin.path : originSaid(origin));

/** The statements and the origin a declaration states. */
type TDeclared = Pick<TSavedDeclaration, "statements" | "origin">;

const digestOfLines = (statements: TSavedDeclaration["statements"]): string => contentHash(canonicalJson(statements));

/** Returns the fields that record `actions` as those that `statements` run under. */
export const linesAllowed = (statements: TSavedDeclaration["statements"], actions: readonly TAction[]): Pick<TSavedDeclaration, "allowedAction" | "linesDigest"> => ({
	allowedAction: [...actions],
	linesDigest: digestOfLines(statements),
});

/** Returns the actions that the lines of a held declaration run under: none where its record lists none, or lists them for other statements than it states now, as a record that an import or
 *  another write changed does. */
export const actionsOfSaved = ({ statements, allowedAction = [], linesDigest }: Pick<TSavedDeclaration, "statements" | "allowedAction" | "linesDigest">): readonly TAction[] =>
	linesDigest === digestOfLines(statements) ? allowedAction : [];

/** Whether two declarations state the same lines in the same order. */
export const sameLines = (held: Pick<TDeclared, "statements">, stated: Pick<TDeclared, "statements">): boolean =>
	held.statements.length === stated.statements.length && held.statements.every(({ line }, at) => line === stated.statements[at]?.line);

/** Whether two declarations state the same lines at the same origin. */
export const sameDeclaration = (held: TDeclared, stated: TDeclared): boolean => originSaid(held.origin) === originSaid(stated.origin) && sameLines(held, stated);
