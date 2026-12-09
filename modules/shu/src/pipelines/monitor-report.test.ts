import { describe, expect, it } from "vitest";
import { Access, LinkRelations, SCENE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { latestSceneId } from "./monitor-report.js";

const quad = (subject: string, predicate: string, object: string, timestamp: number) => ({
	subject,
	predicate,
	object,
	namedGraph: SCENE_LABEL,
	timestamp,
	accessLevel: Access.private,
});

describe("the Scene a report opens on", () => {
	it("is the one saved last, and is refused where a Scene doesn't state when it was saved", () => {
		const saved = [quad("a", LinkRelations.GENERATED_AT_TIME.rel, "2026-12-01T00:00:00.000Z", 1), quad("b", LinkRelations.GENERATED_AT_TIME.rel, "2026-12-02T00:00:00.000Z", 1)];
		expect(latestSceneId(saved)).toBe("b");
		expect(() => latestSceneId([...saved, quad("c", LinkRelations.NAME.rel, "unsaved", 2)])).toThrow(/Scene c doesn't state its generatedAtTime/);
	});
});
