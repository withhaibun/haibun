/** The graph of a read follows from what its call names, what its step declares and what the read states, so two reads of different data are drawn differently, and a read whose data the page can't tell isn't drawn. */
import { describe, expect, it } from "vitest";
import { DOMAIN_STRING } from "@haibun/core/lib/domains/domains.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { STAGE_STATUS, type TStage, type TStageStatus } from "../domains/stage.js";
import { readShape } from "./read-shape.js";

const concerns = catalogOf({
	types: ["Email", "Person", "Attachment", "Note", "Place"],
	edgeRanges: { Email: { sender: ["Person"], to: ["Person"], has: ["Attachment"] }, Note: { about: ["Email"] } },
});
const QUERY = "Mail-query";
const step = (stepName: string, paramDomains: Record<string, string>, contract: object) => ({
	method: `Mail-${stepName}`,
	stepperName: "Mail",
	stepName,
	pattern: stepName,
	paramDomains,
	contract: { read: true, ...contract },
});
const steps = [step("query", { query: "mail-query", words: DOMAIN_STRING }, {}), step("people", {}, { products: "person" })];
const list = { steps, concerns, domains: { person: { persistedAs: "Person" } } } as unknown as Parameters<typeof readShape>[0];
const call = (what: string, params: Record<string, unknown>, status: TStageStatus = STAGE_STATUS.running): TStage => ({ what, params, status, after: [] });
const drawn = (stages: TStage[], stated: string[] = []) => {
	const shape = readShape(list, stages, stated);
	return (
		shape && {
			types: Object.fromEntries(shape.types.map((type) => [type.label, "status" in type ? type.status : type.linkedBy])),
			relations: shape.relations.length,
			centre: shape.types[0]?.label,
		}
	);
};
const { running, completed } = STAGE_STATUS;

describe("the graph of a read", () => {
	it.each([
		[
			"a query of one type, with what its records link to around it",
			[call(QUERY, { query: { label: "Email" } })],
			[],
			{ types: { Email: running, Person: ["sender", "to"], Attachment: ["has"] }, relations: 2, centre: "Email" },
		],
		[
			"a query of two types, with the relation between them alone",
			[call(QUERY, { query: { types: ["Email", "Note"] } })],
			[],
			{ types: { Email: running, Note: running }, relations: 1, centre: "Email" },
		],
		["the type a step returns", [call("Mail-people", {})], [], { types: { Person: running }, relations: 0, centre: "Person" }],
		[
			"calls that are here and under way",
			[call("Mail-people", {}, completed), call(QUERY, { query: { label: "Email" } })],
			[],
			{ types: { Person: completed, Email: running }, relations: 1, centre: "Person" },
		],
		[
			"the types a read states, before its call starts",
			[],
			["Email", "Note", "Place"],
			{ types: { Email: running, Note: running, Place: running }, relations: 1, centre: "Email" },
		],
		["nothing for plain text that reads as a type", [call(QUERY, { words: "Email" })], [], undefined],
		["nothing for a step or a type the site doesn't declare", [call("Mail-gone", { query: "Email" })], ["Gone"], undefined],
	] as const)("draws %s", (_, stages, stated, expected) => {
		expect(drawn([...stages], [...stated])).toEqual(expected);
	});

	it("keeps the marks of any count of types apart", () => {
		const types = Array.from({ length: 300 }, (_, i) => `T${i}`);
		const shape = readShape({ ...list, concerns: catalogOf({ types }) }, [], types);
		const at = shape?.types ?? [];
		expect(at).toHaveLength(300);
		const nearest = Math.min(...at.flatMap((a, i) => at.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
		expect(nearest).toBeGreaterThan(0.8);
		expect(Math.max(...at.map(({ x, y }) => Math.hypot(x, y)))).toBeLessThanOrEqual(shape?.radius ?? 0);
	});
});
