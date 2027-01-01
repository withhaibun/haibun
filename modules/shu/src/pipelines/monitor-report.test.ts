import { describe, expect, it } from "vitest";
import { Access, contextDocumentAddress, HAIBUN_NS, LinkRelations, SCENE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { heldDocuments, latestSceneId, sceneWithoutTimeRefusal } from "./monitor-report.js";

describe("the shared documents a report holds, each under its address", () => {
	const world = { domains: {}, runtime: {} } as unknown as Parameters<typeof heldDocuments>[0];
	const served = contextDocumentAddress(HAIBUN_NS);

	it("holds the actuality's own context document where its data names no other", () => {
		expect(Object.keys(heldDocuments(world, { cache: { quads: [] } }))).toEqual([served]);
	});

	it("holds a named context document once however many records name it, and a second namespace's document beside it, built at that namespace", () => {
		const other = contextDocumentAddress("https://example.org/ns/");
		const held = heldDocuments(world, { products: [{ "@context": served }, { "@context": [served, other] }, { nested: { "@context": served } }] });
		expect(Object.keys(held).sort()).toEqual([served, other].sort());
		expect(held[other]?.["@context"].hbn, "under an address rides the document the site builds at that namespace").toBe("https://example.org/ns/");
	});

	it("holds no copy of a vocabulary whose document its reader reads from the publisher, whose terms ride inside the held documents", () => {
		expect(Object.keys(heldDocuments(world, { products: [{ "@context": "https://www.w3.org/2018/credentials/v1" }] }))).toEqual([served]);
	});
});

const quad = (subject: string, predicate: string, object: string, timestamp: number) => ({
	subject,
	predicate,
	object,
	namedGraph: SCENE_LABEL,
	timestamp,
	accessLevel: Access.confidential,
});

describe("the Scene a report opens on", () => {
	it("is the one saved last, and is refused where a Scene doesn't state when it was saved", () => {
		const saved = [quad("a", LinkRelations.GENERATED_AT_TIME.rel, "2026-12-01T00:00:00.000Z", 1), quad("b", LinkRelations.GENERATED_AT_TIME.rel, "2026-12-02T00:00:00.000Z", 1)];
		expect(latestSceneId(saved)).toBe("b");
		expect(() => latestSceneId([...saved, quad("c", LinkRelations.NAME.rel, "unsaved", 2)])).toThrow(sceneWithoutTimeRefusal("c"));
	});
});
