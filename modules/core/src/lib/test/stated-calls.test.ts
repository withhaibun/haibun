import { describe, expect, it } from "vitest";
import { DOMAIN_RECORD_ID, DOMAIN_RESULT_FORMAT, DOMAIN_STATEMENT } from "../domains/domains.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { DOMAIN_PERSISTED_TYPE } from "../domains/resources.js";
import type { TStepDescriptor } from "../steps/domains/step-discovery.js";
import { holdsStatement, lineOf, statedCalls } from "./stated-calls.js";

const NAMED = {
	records: [
		{ label: "Note", id: "a" },
		{ label: "Email", id: "b" },
	],
	statements: ['get "Note" "a"', 'show var "kept"'],
	method: "Kept-read",
	variable: "kept",
	field: "accessLevel",
	word: "stated",
};
const step = (paramDomains: Record<string, string>, properties: Record<string, unknown>, rest: Partial<TStepDescriptor> = {}): TStepDescriptor =>
	({ paramDomains, inputSchema: { type: "object", properties, required: Object.keys(properties) }, ...rest }) as unknown as TStepDescriptor;
const TEXT = { type: "string" };

describe("the calls made from a step's declaration", () => {
	it("name each record by the domains of the parameters, and the first record of each format in that format", () => {
		const formats = [{ mediaType: MEDIA_TYPE.jsonld }, { mediaType: MEDIA_TYPE.n3, of: "Email" }];
		const read = step({ label: DOMAIN_PERSISTED_TYPE, id: DOMAIN_RECORD_ID, as: DOMAIN_RESULT_FORMAT }, { label: TEXT, id: TEXT }, { formats } as Partial<TStepDescriptor>);
		expect(statedCalls(read, NAMED)).toEqual([
			{ label: "Note", id: "a" },
			{ label: "Email", id: "b" },
			{ label: "Note", id: "a", as: MEDIA_TYPE.jsonld },
			{ label: "Email", id: "b", as: MEDIA_TYPE.n3 },
		]);
	});

	it("hold each statement once, whichever record is named", () => {
		const holds = step({ what: DOMAIN_STATEMENT }, { what: TEXT });
		expect(holdsStatement(holds)).toBe(true);
		expect(statedCalls(holds, NAMED)).toEqual(NAMED.statements.map((what) => ({ what })));
	});

	it("name a record within an object, beside the fields its schema requires", () => {
		const query = { type: "object", properties: { label: TEXT, limit: { type: "number" }, note: TEXT }, required: ["limit"] };
		const reads = step({ query: "query" }, { query });
		expect(holdsStatement(reads)).toBe(false);
		expect(statedCalls(reads, NAMED)).toEqual([{ query: { label: "Note", limit: 1 } }, { query: { label: "Email", limit: 1 } }]);
	});

	it("are one call where no parameter names a record", () => {
		expect(statedCalls(step({}, {}), NAMED)).toEqual([{}]);
	});

	it("have a line that states their arguments, without the parts the pattern leaves optional", () => {
		expect(lineOf({ pattern: "get {label: persisted-type} {id: record-id}( as {as: format})?" }, { label: "Note", id: "a" })).toBe('get "Note" "a"');
	});
});
