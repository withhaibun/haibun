/**
 * The value of a statement's domain: a statement's line, or a waypoint call's statement with the line the statement renders as. A
 * caller over a transport states a waypoint call as its outcome and its values, and the instance builds the call's statement, which
 * dispatch reads, so the call's values don't pass through a parse of its line.
 */
import * as z from "zod";
import { StatementAstSchema } from "./statement-ast.js";

/** A waypoint call as the instance states it: the call's statement, which dispatch reads, and the line the statement renders as, which
 *  the record of the call holds. */
export const WaypointCallStatementSchema = z.object({ statement: StatementAstSchema, line: z.string().min(1) }).strict();
export type TWaypointCallStatement = z.infer<typeof WaypointCallStatementSchema>;
/** The value of a statement's domain: a statement's line, or a waypoint call's statement with its line. */
export const StatementValueSchema = z.union([z.string({ error: "statement label is required" }).min(1, "statement cannot be empty"), WaypointCallStatementSchema]);
export type TStatementValue = z.infer<typeof StatementValueSchema>;
/** The line a statement's value states. */
export const lineOfStatementValue = (value: TStatementValue): string => (typeof value === "string" ? value : value.line);
