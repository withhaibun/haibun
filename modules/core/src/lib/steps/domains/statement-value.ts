/**
 * The value of a statement's domain: a statement's line, or a stated statement, which holds the statement with the line it renders as.
 * A caller over a transport states a waypoint call as its outcome and its values, and the instance builds the call's statement. A
 * record that holds a statement, as a standing query does, holds a stated statement. Dispatch reads the statement, so its values don't
 * pass through a parse of its line.
 */
import * as z from "zod";
import { StatementAstSchema } from "./statement-ast.js";

/** A statement as data with its line: the statement of any step or waypoint, which dispatch reads, and the canonical line the
 *  statement renders as, which a record of it and a reader's page show. */
export const StatedStatementSchema = z.object({ statement: StatementAstSchema, line: z.string().min(1) }).strict();
export type TStatedStatement = z.infer<typeof StatedStatementSchema>;
/** The value of a statement's domain: a statement's line, or a stated statement. */
export const StatementValueSchema = z.union([z.string({ error: "statement label is required" }).min(1, "statement cannot be empty"), StatedStatementSchema]);
export type TStatementValue = z.infer<typeof StatementValueSchema>;
/** The line a statement's value states. */
export const lineOfStatementValue = (value: TStatementValue): string => (typeof value === "string" ? value : value.line);
