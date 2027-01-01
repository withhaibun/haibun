import { describe, it, expect } from "vitest";
import * as z from "zod";
import { extractQuadsFromEvents, typesWritten } from "../derivations/quad-events.js";
import {
	BOUND_PER,
	GraphQuerySchema,
	leveledQuad,
	QuadSchema,
	RecordQuerySchema,
	type TQuad,
	matchesQuadPattern,
	OBSERVATION_VALUE_MAX,
	quadObservation,
	quadObservations,
} from "./quad-types.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import { jsonSchemaFor, withoutUiOnly } from "../../domains/json-schema-of.js";
import { EVENT_KIND, EVENT_TYPE, LIFECYCLE_STAGE } from "../../domains/protocol.js";
import { Access, LinkRelations, SEQ_PATH_LABEL, type AccessLevel } from "../../domains/resources.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal-terms.js";
import { refusalOf } from "../../test/refusals.js";

const quad = (subject: string, object: unknown, namedGraph: string, timestamp: number): TQuad => ({
	accessLevel: Access.confidential,
	subject,
	predicate: "name",
	object,
	namedGraph,
	timestamp,
});
const quadEvent = (namedGraph: string) => quadObservation(`unit-${namedGraph}`, 1000, [quad("s", "v", namedGraph, 1000)]);

describe("extractQuadsFromEvents", () => {
	it("extracts the quads of each unit's observation, in the order of the events and of each unit's changes", () => {
		const events = [
			{ id: "log-1", timestamp: 1000, kind: "log", level: "info", source: "test" },
			quadObservation("unit-1", 2000, [quad("/api/test", "GET 200 5ms", "observation/http", 2000), quad("/api/test", "GET", "observation/http", 2000)]),
			quadObservation("unit-2", 3000, [quad("/api/other", "POST 201 12ms", "observation/http", 3000)]),
			{ id: "artifact-1", timestamp: 4000, kind: "artifact", artifactType: "screenshot", source: "test" },
		];
		expect(extractQuadsFromEvents(events).map(({ subject, object }) => [subject, object])).toEqual([
			["/api/test", "GET 200 5ms"],
			["/api/test", "GET"],
			["/api/other", "POST 201 12ms"],
		]);
	});

	it("returns empty array for events without quadObservations", () => {
		const events = [
			{ id: "log-1", timestamp: 1000, kind: "log", level: "info", source: "test" },
			{ id: "artifact-1", timestamp: 2000, kind: "artifact", artifactType: "screenshot", source: "test" },
		];
		expect(extractQuadsFromEvents(events)).toEqual([]);
	});

	it("skips an observation whose quad lacks a required field", () => {
		const unit = (quads: unknown[]) => ({ id: "bad", timestamp: 1000, kind: "artifact", artifactType: "json", json: { quadObservation: { timestamp: 1000, quads } } });
		const events = [
			unit([{ accessLevel: Access.confidential, subject: "", predicate: "name", namedGraph: "test", timestamp: 1000 }]),
			unit([{ accessLevel: Access.confidential, subject: "x", predicate: "", namedGraph: "test", timestamp: 1000 }]),
			{ id: "bad-3", timestamp: 3000, kind: "artifact", artifactType: "json", json: { other: "data" } },
		];
		expect(extractQuadsFromEvents(events)).toEqual([]);
	});

	it("doesn't read an observation of a quad that doesn't state when it was written, which a store's write always states", () => {
		const events = [
			{
				id: "q-1",
				timestamp: 5000,
				kind: "artifact",
				artifactType: "json",
				json: { quadObservation: { timestamp: 5000, quads: [{ subject: "/x", predicate: "name", object: "val", namedGraph: "test" }] } },
			},
		];
		expect(extractQuadsFromEvents(events)).toEqual([]);
	});
});

describe("the types a batch states a written record of", () => {
	const step = (stage: (typeof LIFECYCLE_STAGE)[keyof typeof LIFECYCLE_STAGE]) => ({ id: "0.1", timestamp: 1, kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.step, stage });

	it("are the type of each quad it announces, and none for an event that announces no quad", () => {
		expect(typesWritten([quadEvent("FieldReport"), quadEvent("Letter"), { id: "log-1", timestamp: 1, kind: "log", level: "info" }])).toEqual(new Set(["FieldReport", "Letter"]));
		expect(typesWritten([])).toEqual(new Set());
	});

	it("include a step's record as the step ends, whose write a store may leave unannounced, and not as it starts", () => {
		expect(typesWritten([step(LIFECYCLE_STAGE.end)])).toEqual(new Set([SEQ_PATH_LABEL]));
		expect(typesWritten([step(LIFECYCLE_STAGE.start)])).toEqual(new Set());
	});
});

describe("the level a quad observation is sent at", () => {
	const at = (accessLevel: AccessLevel, subject: string): TQuad => ({ ...quad(subject, "v", "FieldReport", 1000), accessLevel });

	it("is the level of the quads it holds: a unit that changed quads of two levels has an observation of each, so a follower receives each change its read level allows", () => {
		const [shown, withheld, alsoShown] = [at(Access.unrestricted, "r1"), at(Access.confidential, "r2"), at(Access.unrestricted, "r3")];
		const observations = quadObservations("unit-1", 1000, [shown, withheld, alsoShown]);
		expect(observations.map((event) => [event.accessLevel, extractQuadsFromEvents([event])])).toEqual([
			[Access.unrestricted, [shown, alsoShown]],
			[Access.confidential, [withheld]],
		]);
		expect(new Set(observations.map(({ id }) => id)).size, "each observation has an id of its own").toBe(observations.length);
	});

	it("is the level whose readers read every quad it holds, where one observation holds quads of two levels", () => {
		expect(quadObservation("unit-1", 1000, [at(Access.unrestricted, "r1"), at(Access.confidential, "r2")]).accessLevel).toBe(Access.confidential);
	});
});

describe("a quad observation carries previews, never payloads", () => {
	it("bounds a long string value to OBSERVATION_VALUE_MAX, marks it a preview, and passes short values by reference", () => {
		const body = "x".repeat(OBSERVATION_VALUE_MAX * 200);
		const short: TQuad = { accessLevel: Access.confidential, subject: "e1", predicate: "subject", object: "short", namedGraph: "Letter", timestamp: 2 };
		const [preview, kept] = extractQuadsFromEvents([
			quadObservation("unit-1", 1, [{ accessLevel: Access.confidential, subject: "e1", predicate: "content", object: body, namedGraph: "Body", timestamp: 1 }, short]),
		]);
		expect(String(preview?.object).length).toBe(OBSERVATION_VALUE_MAX);
		expect(String(preview?.object).endsWith("\u2026")).toBe(true);
		expect(preview?.properties?.preview).toBe(true);
		expect(itemAt((quadObservation("unit-2", 2, [short]).json.quadObservation as { quads: TQuad[] }).quads, 0)).toBe(short);
		expect(kept).toEqual(short);
	});
});

describe("matching a quad against a pattern", () => {
	const quad = (object: unknown) => ({ accessLevel: Access.confidential, subject: "s", predicate: "p", object, namedGraph: "G", timestamp: 1 });

	it("compares an object as a value, so an array or an object read back from any store is the same object", () => {
		expect(matchesQuadPattern(quad(["x", "y"]), { object: ["x", "y"] })).toBe(true);
		expect(matchesQuadPattern(quad({ a: 1 }), { object: { a: 1 } })).toBe(true);
		expect(matchesQuadPattern(quad(true), { object: true })).toBe(true);
		expect(matchesQuadPattern(quad("one"), { object: "two" })).toBe(false);
	});

	it("names only the fields it states, so an empty pattern matches every quad", () => {
		expect(matchesQuadPattern(quad("one"), {})).toBe(true);
		expect(matchesQuadPattern(quad("one"), { subject: "s", predicate: "q" })).toBe(false);
		expect(matchesQuadPattern(quad("one"), { namedGraph: "H" })).toBe(false);
	});
});

describe("the bound of a read, as JSON Schema states it to a caller", () => {
	/** The bound a read's schema requires, as JSON Schema states it, and whether the read admits other members. */
	const boundOf = (schema: z.ZodType) =>
		z
			.object({ required: z.array(z.string()), additionalProperties: z.literal(false), properties: z.object({ bound: z.unknown() }).loose() })
			.parse(z.toJSONSchema(schema, { io: "input" }));

	it("states one closed bound, a limit from 1 to MAX_PAGE_ROWS of a page or of each type, which each read requires", () => {
		for (const schema of [GraphQuerySchema, RecordQuerySchema]) {
			const { required, properties } = boundOf(schema);
			expect(required).toEqual(["accessLevel", "bound"]);
			expect(properties.bound).toEqual({
				type: "object",
				properties: { limit: { type: "integer", minimum: 1, maximum: MAX_PAGE_ROWS }, per: { type: "string", enum: [BOUND_PER.page, BOUND_PER.type] } },
				required: ["limit", "per"],
				additionalProperties: false,
			});
		}
	});
});

describe("a quad's level", () => {
	it("returns a quad that states its level, and refuses one that doesn't, naming accessLevel, with its edit as the remedy", () => {
		const unleveled = { subject: "s", predicate: "p", object: "o", namedGraph: "G", timestamp: 1 };
		expect(leveledQuad({ ...unleveled, accessLevel: Access.unrestricted })).toEqual({ ...unleveled, accessLevel: Access.unrestricted });
		const field = LinkRelations.ACCESS_LEVEL.rel;
		expect(refusalOf(() => leveledQuad(unleveled))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue: "invalid_value" }, remedy: { do: REMEDY.edit, field } });
	});

	it("refuses a quad without a level as its schema reads it", () => {
		expect(QuadSchema.safeParse({ subject: "s", predicate: "p", object: "o", namedGraph: "G", timestamp: 1 }).error?.issues.map(({ path }) => path)).toEqual([
			[LinkRelations.ACCESS_LEVEL.rel],
		]);
	});
});

describe("the record query's definition", () => {
	// A turn's first request offers this definition, so it describes the fields whose names alone don't say which records they select, and a small window still has room for the turn's records.
	it.each(["label", "types", "idPrefix", "references", "referencedBy", "reachedFrom", "named", "accessLevel"])(
		"states which records %s selects, since a caller reads the definition alone",
		(field) => {
			const { properties } = z.object({ properties: z.record(z.string(), z.looseObject({})) }).parse(withoutUiOnly(jsonSchemaFor("the record query", RecordQuerySchema, "input")));
			expect(properties[field]?.description).toEqual(expect.any(String));
		},
	);
});
