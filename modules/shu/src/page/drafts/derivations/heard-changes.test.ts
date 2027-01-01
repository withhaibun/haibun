import { describe, expect, it } from "vitest";
import { Access, BODY_LABEL } from "@haibun/core/lib/domains/resources.js";
import { TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { DRAFT_SOURCE } from "@haibun/core/lib/domains/text-draft.js";
import { heardOf } from "./heard-changes.js";

const [BODY, OTHER] = ["body-1", "body-2"];
const quad = (namedGraph: string, subject: string, predicate: string, object: string) => ({
	accessLevel: Access.confidential,
	namedGraph,
	subject,
	predicate,
	object,
	timestamp: 1,
});

describe("what a batch of events announces of a text's draft", () => {
	it("names each update of the text once, and none of another text", () => {
		const quads = [
			quad(TEXT_DRAFT_UPDATE_LABEL, "u-1", DRAFT_SOURCE, BODY),
			quad(TEXT_DRAFT_UPDATE_LABEL, "u-1", "update", "AAA"),
			quad(TEXT_DRAFT_UPDATE_LABEL, "u-1", DRAFT_SOURCE, BODY),
			quad(TEXT_DRAFT_UPDATE_LABEL, "u-2", DRAFT_SOURCE, OTHER),
		];
		expect(heardOf(quads, BODY)).toEqual({ updates: ["u-1"], rewritten: false });
	});

	it("states a write of the text, and a draft started on it", () => {
		expect(heardOf([quad(BODY_LABEL, BODY, "content", "a new text")], BODY).rewritten).toBe(true);
		expect(heardOf([quad(TEXT_DRAFT_LABEL, "d-1", DRAFT_SOURCE, BODY)], BODY).rewritten).toBe(true);
		expect(heardOf([quad(BODY_LABEL, OTHER, "content", "a new text"), quad(TEXT_DRAFT_LABEL, "d-2", DRAFT_SOURCE, OTHER)], BODY).rewritten).toBe(false);
	});
});
