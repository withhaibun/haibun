import { describe, it, expect } from "vitest";
import { generateDocumentMarkdown, headingAnchor, stepAncestors } from "./document-content.js";
import { isResourceAddress, isWebAddress, pathSegment, segmentText, webOriginOf } from "./web-address.js";
import type { THaibunEvent } from "./protocol.js";
import { LOG_LEVEL_INFO, LifecycleEvent } from "./protocol.js";
import { itemAt } from "./item-at.js";

/** The time of a run's first event, from which the markdown states each step's time. */
const firstAt = (events: THaibunEvent[]): number => itemAt(events, 0).timestamp;

function featureEvent(featurePath: string, featureName: string): THaibunEvent {
	return {
		id: "feat-1",
		timestamp: 1000,
		source: "haibun",
		level: "info",
		kind: "lifecycle",
		stage: "start",
		type: "feature",
		featurePath,
		featureName,
		status: "running",
	} as unknown as THaibunEvent;
}

function scenarioEvent(scenarioName: string): THaibunEvent {
	return {
		id: "feat-1.scen-1",
		timestamp: 2000,
		source: "haibun",
		level: "info",
		kind: "lifecycle",
		stage: "start",
		type: "scenario",
		scenarioName,
		status: "running",
	} as unknown as THaibunEvent;
}

describe("what a run logged is text", () => {
	const said = (message: string): THaibunEvent => ({ id: "feat-1.1", timestamp: 3000, source: "haibun", level: "info", kind: "log", message }) as unknown as THaibunEvent;
	const ran = (text: string): THaibunEvent =>
		({
			id: "feat-1.2",
			timestamp: 4000,
			source: "haibun",
			level: "info",
			kind: "lifecycle",
			stage: "end",
			type: "step",
			status: "passed",
			in: text,
			actionName: "act",
		}) as unknown as THaibunEvent;

	it("places a message's markup as text, so what a run reported never becomes elements of the document", () => {
		// A failure report quotes the elements it inspected. Placed as markup, those became a list item carrying a
		// page target and three canvases the rendering library sized, which the next run found and pressed.
		const events = [featureEvent("/f.feature", "F"), said(`saw <li data-concern="shu:views-picker-row">…</li> and <canvas class="a-canvas"></canvas>`)];
		const { md } = generateDocumentMarkdown(events, LOG_LEVEL_INFO, firstAt(events));
		expect(md).not.toContain("<li data-concern");
		expect(md).not.toContain("<canvas");
		expect(md).toContain("&lt;li data-concern=&quot;shu:views-picker-row&quot;&gt;");
	});

	it("places a step's own text as text, since a step quotes markup to assert about it", () => {
		const events = [featureEvent("/f.feature", "F"), ran('not that text at "/tmp/out.html" contains "<script>alert(1)</script>"')];
		const { md } = generateDocumentMarkdown(events, LOG_LEVEL_INFO, firstAt(events));
		expect(md).not.toContain("<script>");
		expect(md).toContain("&lt;script&gt;");
	});
});

describe("generateDocumentMarkdown", () => {
	it("renders Feature: with featureName", () => {
		const events = [featureEvent("/path/to/test.feature", "Test Feature")];
		const { md } = generateDocumentMarkdown(events, LOG_LEVEL_INFO, firstAt(events));
		expect(md).toContain("# Feature: Test Feature");
		expect(md).not.toContain("undefined");
	});

	it("stamps each heading with its own name, which is what a link to it can be written from", () => {
		const md = generateDocumentMarkdown([featureEvent("/test", "Test"), scenarioEvent("5. Confirming the permit was stored")], "info", 1000).md;
		expect(md, "the name a feature author wrote, not the id assigned while running").toContain('data-heading="5-confirming-the-permit-was-stored"');
		expect(md, "and a page target a feature can wait for, from the same name").toContain('data-concern="shu:doc-heading" data-concern-key="5-confirming-the-permit-was-stored"');
	});

	it("names a heading by lower case, with every run of anything else one hyphen", () => {
		expect(headingAnchor("8. The border checks the permit, and it passes")).toBe("8-the-border-checks-the-permit-and-it-passes");
		expect(headingAnchor("  Trailing and leading  ")).toBe("trailing-and-leading");
	});

	it("renders Scenario: with scenarioName", () => {
		const events = [featureEvent("/test", "Test"), scenarioEvent("Create issuer identity")];
		const { md } = generateDocumentMarkdown(events, LOG_LEVEL_INFO, firstAt(events));
		expect(md).toContain("## Scenario: Create issuer identity");
		expect(md).not.toContain("undefined");
	});

	it("handles JSON-serialized events (SSE round-trip)", () => {
		const raw = [
			JSON.parse(
				JSON.stringify({
					id: "feat-1",
					timestamp: 1000,
					source: "haibun",
					level: "info",
					kind: "lifecycle",
					stage: "start",
					type: "feature",
					featurePath: "/test.feature",
					featureName: "My Feature",
					status: "running",
				}),
			),
			JSON.parse(
				JSON.stringify({
					id: "feat-1.scen-1",
					timestamp: 2000,
					source: "haibun",
					level: "info",
					kind: "lifecycle",
					stage: "start",
					type: "scenario",
					scenarioName: "My Scenario",
					status: "running",
				}),
			),
		] as THaibunEvent[];
		const { md } = generateDocumentMarkdown(raw, LOG_LEVEL_INFO, firstAt(raw));
		expect(md).toContain("# Feature: My Feature");
		expect(md).toContain("## Scenario: My Scenario");
		expect(md).not.toContain("undefined");
	});

	it("handles events parsed through LifecycleEvent.parse()", () => {
		const featureInput = {
			id: "feat-1",
			timestamp: 1000,
			source: "haibun",
			level: "info",
			kind: "lifecycle",
			stage: "start",
			type: "feature",
			featurePath: "/test.feature",
			featureName: "My Feature",
			status: "running",
		};
		const scenarioInput = {
			id: "feat-1.scen-1",
			timestamp: 2000,
			source: "haibun",
			level: "info",
			kind: "lifecycle",
			stage: "start",
			type: "scenario",
			scenarioName: "My Scenario",
			status: "running",
		};
		const parsedFeature = LifecycleEvent.parse(featureInput);
		const parsedScenario = LifecycleEvent.parse(scenarioInput);
		// Simulate getEvents serialization, only specific fields are passed through
		const serialized = [parsedFeature, parsedScenario].map(({ kind, level, timestamp, id, source, ...rest }) => {
			const r = rest as Record<string, unknown>;
			return { kind, level, timestamp, id, source, type: r.type, stage: r.stage, featurePath: r.featurePath, featureName: r.featureName, scenarioName: r.scenarioName };
		}) as THaibunEvent[];
		expect((serialized[0] as Record<string, unknown>).featureName).toBe("My Feature");
		expect((serialized[1] as Record<string, unknown>).scenarioName).toBe("My Scenario");
		const parsed = serialized;
		const { md } = generateDocumentMarkdown(parsed, LOG_LEVEL_INFO, firstAt(parsed));
		expect(md).toContain("# Feature: My Feature");
		expect(md).toContain("## Scenario: My Scenario");
		expect(md).not.toContain("undefined");
	});

	describe("a step's row holds the artifacts its rendered record carries", () => {
		const RUN = "1700000000000-1";
		const STEP = `${RUN}.0.1.2`;
		const shot = { id: `${STEP}@0`, timestamp: 1060, source: "h", level: "info", kind: "artifact", artifactType: "image", path: "image/x.png", isPartOf: STEP };
		const step = (produced: unknown[]) =>
			({
				id: STEP,
				timestamp: 1000,
				source: "h",
				level: "log",
				kind: "lifecycle",
				stage: "end",
				type: "step",
				status: "passed",
				in: "take a screenshot",
				actionName: "takeScreenshot",
				produced,
			}) as unknown as THaibunEvent;
		const holders = (md: string) => md.match(/class="(feature-artifacts|standalone-artifact)"[^>]*(data-ids|data-id)="[^"]*@0/g) ?? [];

		it("names a carried artifact in its step's holder once, wherever the artifact's own record is", () => {
			const carried = { ...shot, carriedBy: STEP } as unknown as THaibunEvent;
			for (const events of [
				[step([carried]), carried],
				[carried, step([carried])],
			]) {
				const { md } = generateDocumentMarkdown(events, "log", firstAt(events));
				expect(holders(md)).toEqual([`class="feature-artifacts" data-ids="${STEP}@0`]);
			}
		});

		it("renders an artifact at its own place where a row doesn't carry it", () => {
			const events = [step([]), shot as unknown as THaibunEvent];
			const { md } = generateDocumentMarkdown(events, "log", firstAt(events));
			expect(holders(md)).toEqual([`class="standalone-artifact" data-id="${STEP}@0`]);
		});

		it("lists a step's enclosing step ids innermost first", () => {
			expect(stepAncestors("0.3.12")).toEqual(["0.3.12", "0.3", "0"]);
		});
	});
});

describe("a segment of an address's path", () => {
	it("encodes every character RFC 3986 reserves, and reads back as the text", () => {
		const text = "work/INBOX ?#[]@!$&'()*+,;=% é";
		expect(pathSegment(text)).toBe("work%2FINBOX%20%3F%23%5B%5D%40%21%24%26%27%28%29%2A%2B%2C%3B%3D%25%20%C3%A9");
		expect(segmentText(pathSegment(text))).toBe(text);
	});

	it("reads as undefined where its escapes don't encode text in UTF-8", () => {
		for (const segment of ["%FF", "%", "%E0%A4"]) expect(segmentText(segment), segment).toBeUndefined();
	});
});

describe("isResourceAddress", () => {
	it("takes a web address, a DID and a UUID's URN, each of which names a resource apart from any record of it", () => {
		for (const id of ["https://site.test/notes/1", "http://localhost:8123/a", "did:key:z6MkhaXg", "did:web:site.test", "urn:uuid:6f0c1d6e-5d0c-4a51-9f0b-0a1b2c3d4e5f"])
			expect(isResourceAddress(id), id).toBe(true);
	});

	it("refuses other text, a file's address, a scheme alone, and a character that no IRI holds between angle brackets", () => {
		for (const id of [
			"a@site.test",
			"feature.0.1",
			"/files/a.txt",
			"file:///files/a.txt",
			"https://",
			"did:key:",
			"https://site.test/a b",
			"https://site.test/<a>",
			'https://site.test/"a"',
		])
			expect(isResourceAddress(id), id).toBe(false);
	});
});

describe("isWebAddress", () => {
	it("is a web address over http or https, and not one that runs script, another scheme or a relative path", () => {
		expect(["https://example.com/a", "http://localhost:8123/a11y.html", "javascript:alert(1)", "data:text/html,x", "/artifacts/a.html"].map(isWebAddress)).toEqual([
			true,
			true,
			false,
			false,
			false,
		]);
	});
});

describe("prose step classification", () => {
	it("renders a step with actionName: prose as prose even if its line starts with a lowercase letter", () => {
		const proseStep: THaibunEvent = {
			id: "feat-1.0.1",
			timestamp: 3000,
			source: "haibun",
			level: "info",
			kind: "lifecycle",
			stage: "end",
			type: "step",
			status: "passed",
			actionName: "prose",
			stepperName: "Haibun",
			in: "status lists are published by the issuer Coastal Fisheries Authority itself, so every check of one of its credentials requests the list from it.",
		} as unknown as THaibunEvent;

		const { md } = generateDocumentMarkdown([proseStep], LOG_LEVEL_INFO, 3000);
		expect(md).toContain('class="prose-block"');
		expect(md).not.toContain("log-row");
	});
});

describe("the origin of a web address", () => {
	it("states the origin of a web address alone", () => {
		expect(webOriginOf("https://site.test/actors/me")).toBe("https://site.test");
		expect(webOriginOf("urn:uuid:1")).toBeUndefined();
		expect(webOriginOf("ni:///sha-256;abc")).toBeUndefined();
		expect(webOriginOf("javascript:alert(1)"), "a scheme that runs script").toBeUndefined();
	});
});
