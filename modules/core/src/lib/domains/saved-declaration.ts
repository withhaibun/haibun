/** The saved declaration type: statements a feature can declare, a waypoint with its proof and its wayfare or a type, parsed once as
 *  they are saved, which the instance states again from their statements as each feature starts after a restart. */
import { HOLDING } from "./holding.js";
import * as z from "zod";
import { DECLARED_IN, PROV_PLAN } from "./vocabularies.js";
import { Access, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "./resources.js";
import { DeclarationOriginSchema, declareDomain, ORIGIN_IN, originSaid, type TDeclarationOrigin } from "./declared-at.js";
import { StatedStatementSchema } from "../steps/domains/statement-value.js";

export const SAVED_DECLARATION_LABEL = "SavedDeclaration";
export const SAVED_DECLARATION_DOMAIN = "saved-declaration";
/** The one level a saved declaration is written at: the instance's own statements. */
export const SAVED_DECLARATION_LEVEL = Access.private;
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
		holding: { category: HOLDING.fact },
		accessLevel: SAVED_DECLARATION_LEVEL,
		type: PROV_PLAN,
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			statements: LinkRelations.STEP.rel,
			origin: { rel: LinkRelations.TAG.rel, iri: DECLARED_IN },
			sourcePath: LinkRelations.SOURCE_PATH.rel,
		},
		displayLabel: "id",
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});

/** The source path of the statements a declaration states: its feature's path, or the origin's text where a call stated it. */
export const originPath = (origin: TDeclarationOrigin): string => (origin.in === ORIGIN_IN.feature ? origin.path : originSaid(origin));

/** The statements and the origin a declaration states. */
type TDeclared = Pick<TSavedDeclaration, "statements" | "origin">;

/** Whether two declarations state the same lines in the same order. */
export const sameLines = (held: Pick<TDeclared, "statements">, stated: Pick<TDeclared, "statements">): boolean =>
	held.statements.length === stated.statements.length && held.statements.every(({ line }, at) => line === stated.statements[at]?.line);

/** Whether two declarations state the same lines at the same origin. */
export const sameDeclaration = (held: TDeclared, stated: TDeclared): boolean => originSaid(held.origin) === originSaid(stated.origin) && sameLines(held, stated);
