/**
 * The JSON Schema of each schema a host sends or reads across a process boundary, as `zod` states its input. A test of a repository
 * names its wire schemas and holds their JSON Schemas in a reviewed file, so a change to a field, and a `.default()` added to one,
 * changes that file; the RPC protocol's version check reads the same JSON Schemas.
 */
import type * as z from "zod";
import { wireJsonSchemas } from "../records/domains/stored-shapes.js";

/** The text of the reviewed file that holds the JSON Schema of each of `schemas`. */
export const wireSchemasText = (schemas: Readonly<Record<string, z.ZodType>>): string => `${JSON.stringify(wireJsonSchemas(schemas), null, "\t")}\n`;
