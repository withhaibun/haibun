/**
 * What the graph reports to a model about what it shows, in a real browser: how many records the store holds of each type the graph read
 * and how many the view draws, so a type the view draws in part, or hides, isn't read as a type without records.
 */
import { beforeAll, expect, test } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { mountPolymorphicPage, type TMountedPage } from "../../../test/polymorphic-page.js";

const [DRAWN, HIDDEN] = ["Email", "LogMessage"];
const quad = (subject: string, namedGraph: string) => ({ subject, namedGraph, predicate: "name", object: subject, accessLevel: Access.confidential, timestamp: 0 });
const cluster = (type: string, subjects: string[], totalCount: number) => ({
	type,
	totalCount,
	sampledCount: subjects.length,
	omittedCount: totalCount - subjects.length,
	sampledSubjects: subjects,
	displayLabels: Object.fromEntries(subjects.map((s) => [s, s])),
});

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	return () => mounted.close();
}, 90_000);

test("states each type's records held and drawn, and a hidden type doesn't draw one", async () => {
	const quads = [quad("e-1", DRAWN), quad("e-2", DRAWN), quad("l-1", HIDDEN)];
	const summary = await mounted.page.evaluate(
		({ quads, clusters, hidden }) => {
			const el = document.querySelector("shu-polymorphic-graph-view") as unknown as {
				scene: { setModel(model: unknown): void; summarizeForContext(): unknown; shownRecords(): { of: unknown; rows(): unknown[] } };
			};
			el.scene.setModel({
				quads,
				visibleQuads: quads,
				clusters,
				knownClusters: new Map(),
				taskStates: new Map(),
				references: [],
				edgeNotes: new Map(),
				nodeNotes: new Map(),
				hiddenGraphs: [hidden],
				hiddenPredicates: [],
				perTypeLimit: 2,
				timeCursor: null,
			});
			const { of, rows } = el.scene.shownRecords();
			return { ...(el.scene.summarizeForContext() as { typesHeld: unknown[]; items: Array<{ namedGraph: string }> }), shown: { of, rows: rows() } };
		},
		{ quads, clusters: [cluster(DRAWN, ["e-1", "e-2"], 40), cluster(HIDDEN, ["l-1"], 7)], hidden: HIDDEN },
	);
	expect(summary.typesHeld).toEqual([
		{ type: DRAWN, held: 40, drawn: 2 },
		{ type: HIDDEN, held: 7, drawn: 0 },
	]);
	expect(
		summary.items.every((item) => item.namedGraph === DRAWN),
		"the hidden type's statements are not among what the view draws",
	).toBe(true);
	const drawn = (id: string) => ({ "@id": recordIri(DRAWN, id), "@type": DRAWN, name: id, accessLevel: Access.confidential });
	expect(summary.shown, "a copy takes each record the view draws, of those the store holds of the types it shows").toEqual({
		of: { total: 40, saturated: false },
		rows: [drawn("e-1"), drawn("e-2")],
	});
});
