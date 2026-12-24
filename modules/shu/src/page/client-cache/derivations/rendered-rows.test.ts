// @vitest-environment jsdom
/**
 * A step's row, as actuality's document renders it from the records a page holds: a prose line is prose, which renders as
 * markdown, and a step line is a step's row.
 */
import { describe, it, expect } from "vitest";
import { generateDocumentMarkdown } from "@haibun/core/lib/domains/document-content.js";
import { calledOf } from "@haibun/core/lib/seq-path.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EVENT_TYPE, FEATURE_START, SCENARIO_START, type TActualityLevel, type THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { renderRefBody } from "../../derivations/markdown-render.js";
import { asRendered } from "./rendered-rows.js";
import { rowOfRecord, type TActualityRow } from "./actuality-rows.js";

const refs = { isType: () => false, locatedAt: () => undefined, propertyDefinition: () => undefined };

const RUN = "1700000000000-1";
/** The document `rows` render as. */
const documentOf = (rows: TActualityRow[]): DocumentFragment => {
	const template = document.createElement("template");
	template.innerHTML = renderRefBody(generateDocumentMarkdown(rows.map(asRendered) as unknown as THaibunEvent[], "info", 0), refs);
	return template.content;
};
/** The row of a step's record: its text, and the stepper and action it called. */
const stepRow = (i: number, stepText: string, called: string): TActualityRow =>
	rowOfRecord(SEQ_PATH_LABEL, {
		id: `${RUN}.0.1.${i}`,
		stepText,
		called,
		actionStatus: "passed",
		accessLevel: "private",
		level: "info",
		generatedAtTime: new Date(i).toISOString(),
	});

describe("a step's row in actuality's document", () => {
	it("names its stepper and its action apart, as actuality's event of the step does", () => {
		expect(asRendered(stepRow(1, "set x to 1", calledOf("VariablesStepper", "set")))).toMatchObject({ stepperName: "VariablesStepper", actionName: "set" });
	});

	it("renders a prose line as markdown paragraphs, and a step line as a step's row", () => {
		const drawn = documentOf([stepRow(1, "A person reads this *prose*.", calledOf("Haibun", "prose")), stepRow(2, "set x to 1", calledOf("VariablesStepper", "set"))]);
		const prose = drawn.querySelector(".prose-block");
		expect(prose?.querySelector("p")?.innerHTML, "prose renders as a paragraph of markdown").toBe("A person reads this <em>prose</em>.");
		expect(drawn.querySelector("pre"), "prose doesn't render as preformatted text").toBeNull();
		expect([...drawn.querySelectorAll(".log-row")].map((row) => row.textContent)).toEqual(["set x to 1"]);
	});

	it("renders a feature and a scenario once, as the heading of the line that declares each, and draws no row for the record of a level that holds its lines", () => {
		const level = (i: number, actualityLevel: TActualityLevel, stepText: string): TActualityRow =>
			rowOfRecord(SEQ_PATH_LABEL, { ...stepRow(i, stepText, "").record, called: undefined, actualityLevel });
		const drawn = documentOf([
			level(1, EVENT_TYPE.actuality, "the features' folder"),
			level(2, EVENT_TYPE.feature, "/features/permits"),
			stepRow(3, "Feature: Permits", calledOf("Haibun", FEATURE_START)),
			level(4, EVENT_TYPE.scenario, "A permit is issued"),
			stepRow(5, "Scenario: A permit is issued", calledOf("Haibun", SCENARIO_START)),
		]);
		expect([...drawn.querySelectorAll(".header-block")].map((heading) => heading.textContent.trim())).toEqual(["Feature: Permits", "Scenario: A permit is issued"]);
		expect(drawn.querySelectorAll(".log-row")).toHaveLength(0);
	});
});
