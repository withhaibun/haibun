/**
 * What the graph shows after a person has put things away: the filters compose in one order, hidden types first,
 * then hidden predicates, then the prune over what is left. Every medium the scene renders into reads this one
 * derivation, so a chip put away has to disappear from the drawing, the still image and the accessible reading alike.
 */
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { describe, it, expect } from "vitest";
import { sceneDataHash, visibleGraph, visibleGraphModel, type TSceneData } from "./scene-data.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";

const quad = (subject: string, predicate: string, object: string, namedGraph: string, objectType?: string): TQuad => ({
	accessLevel: Access.private,
	subject,
	predicate,
	object,
	namedGraph,
	objectType,
	timestamp: 1,
});

// An email that names its sender, a person without an incoming edge, and a file the email attaches.
const quads: TQuad[] = [
	quad("email-1", "subject", "Invoice", "Email"),
	quad("email-1", "sender", "person-1", "Email", "Principal"),
	quad("email-1", "attachment", "file-1", "Email", "File"),
	quad("person-1", "name", "Vid", "Principal"),
	quad("file-1", "name", "invoice.pdf", "File"),
];

type TInput = Parameters<typeof visibleGraphModel>[0];
const input = (over: Partial<TInput> = {}): TInput => ({
	quads,
	clusters: [],
	hiddenGraphs: [],
	hiddenPredicates: [],
	prune: false,
	about: undefined,
	roleRels: [],
	groupRels: [],
	references: [],
	nodeNotes: new Map(),
	...over,
});
const model = (over: Partial<TInput> = {}) => visibleGraphModel(input(over));

const ids = (m: ReturnType<typeof visibleGraphModel>): string[] => m.nodes.map((n) => n.id).sort();
const rels = (m: ReturnType<typeof visibleGraphModel>): string[] => m.edges.map((e) => e.predicate).sort();

describe("what a person's filter leaves of the graph", () => {
	it("shows every type when the filter doesn't hide a type", () => {
		expect(ids(model())).toEqual(["email-1", "file-1", "person-1"]);
		expect(rels(model())).toEqual(["attachment", "sender"]);
	});

	it("draws the edge from a node to a record its note names where another record links that one, so no part of the graph is cut from the node", () => {
		const note = { title: "Vid's invoice", lines: [], names: [{ as: "sent by", record: { label: "Principal", id: "person-1" } }] };
		const linked = [...quads, { ...quad("note-1", "author", "person-1", "Note"), objectType: "Principal" }];
		const shown = model({ quads: linked, nodeNotes: new Map([["email-1", note]]), prune: true });
		expect(
			shown.edges
				.filter(({ to }) => to === "person-1")
				.map(({ from }) => from)
				.sort(),
		).toEqual(["email-1", "note-1"]);
	});

	it("draws a node by its note, without an edge to a record the note names, whose node the prune then puts away", () => {
		const note = { title: "Vid's invoice", lines: [{ drawn: "paid", whole: "paid on Friday" }], names: [{ as: "sent by", record: { label: "Principal", id: "person-1" } }] };
		const shown = model({ nodeNotes: new Map([["email-1", note]]), prune: true });
		expect(shown.nodes.find(({ id }) => id === "email-1")).toMatchObject({ displayLabel: note.title, note });
		expect([ids(shown), rels(shown)]).toEqual([["email-1", "file-1"], ["attachment"]]);
	});

	it("a type put away takes its records with it, and the edges that pointed at them", () => {
		const shown = model({ hiddenGraphs: ["File"] });
		expect(ids(shown)).toEqual(["email-1", "person-1"]);
		expect(rels(shown), "an edge to a record that the view doesn't show is not an edge").toEqual(["sender"]);
	});

	it("a predicate put away takes only its edges: the records it linked stay", () => {
		const shown = model({ hiddenPredicates: ["sender"] });
		expect(ids(shown)).toEqual(["email-1", "file-1", "person-1"]);
		expect(rels(shown)).toEqual(["attachment"]);
	});
});

describe("the prune, which reads what is left rather than what was there", () => {
	it("drops a node without an incoming link", () => {
		const shown = model({ quads: [...quads, quad("note-1", "name", "aside", "Note")], prune: true });
		expect(ids(shown), "the note without an incoming edge goes").toEqual(["email-1", "file-1", "person-1"]);
	});

	it("counts a record edgeless when its every edge was put away, since the hiding comes first", () => {
		const shown = model({ hiddenPredicates: ["sender"], prune: true });
		expect(ids(shown), "the person no longer has an incoming link").toEqual(["email-1", "file-1"]);
	});
});

describe("a record the store doesn't hold, which a held task requires", () => {
	const heatOven = { persistedAs: "Action", id: "heat-oven" };
	const absent = { ...heatOven, cause: { cause: REFUSAL_CAUSE.unheld, ref: heatOven }, requiredBy: [{ persistedAs: "Action", id: "bake" }] };
	const tasks = [quad("bake", "name", "Bake", "Action")];

	it("is a node marked as a reference of its type, with an edge from the task that requires it", () => {
		const shown = model({ quads: tasks, references: [absent] });
		expect(shown.nodes.find((node) => node.id === "heat-oven")).toMatchObject({ type: "Action", displayLabel: "heat-oven", properties: { _reference: true } });
		expect(shown.edges.map((edge) => [edge.from, edge.predicate, edge.to])).toEqual([["bake", LinkRelations.INTERVAL_AFTER.rel, "heat-oven"]]);
	});

	it("isn't drawn where no held task requires it, where its type is hidden, or where the store holds the record", () => {
		expect(ids(model({ quads: [quad("other", "name", "Other", "Action")], references: [absent] }))).toEqual(["other"]);
		expect(ids(model({ quads: [...tasks, quad("heat-oven", "name", "Oven", "Action")], references: [absent] })), "the record is held").toEqual(["bake", "heat-oven"]);
		expect(ids(model({ quads: tasks, references: [absent], hiddenGraphs: ["Action"] }))).toEqual([]);
	});

	it("changes the hash of the scene's inputs", () => {
		const data = (references: TSceneData["references"]): TSceneData => ({ ...input({ quads: tasks, references }), viewType: "gantt", options: {}, timeCursor: null });
		expect(sceneDataHash(data([absent]))).not.toBe(sceneDataHash(data([])));
	});
});

describe("what depicts a record", () => {
	it("carries an image edge onto the source node's properties, first edge wins", () => {
		const depicted = model({
			quads: [quad("catsalot", "image", "cat.jpg", "Place", "File"), quad("catsalot", "image", "other.jpg", "Place", "File"), quad("cat.jpg", "mediaType", "image/jpeg", "File")],
		});
		expect(depicted.nodes.find((n) => n.id === "catsalot")?.properties[LinkRelations.IMAGE.rel]).toBe("cat.jpg");
	});

	it("does not depict through a hidden image predicate", () => {
		const hidden = model({ quads: [quad("catsalot", "image", "cat.jpg", "Place", "File")], hiddenPredicates: ["image"] });
		expect(hidden.nodes.find((n) => n.id === "catsalot")?.properties[LinkRelations.IMAGE.rel]).toBeUndefined();
	});
});

describe("the hash a repaint compares before it builds a model (PF31)", () => {
	const data = (over: Partial<TSceneData> = {}): TSceneData => ({
		...input({ hiddenGraphs: ["Note"] }),
		viewType: "force",
		options: { flatten: false },
		timeCursor: null,
		...over,
	});

	it("leaves the hash of a batch that brings only quads of a hidden type", () => {
		expect(sceneDataHash(data({ quads: [...quads, quad("note-1", "name", "aside", "Note")] }))).toBe(sceneDataHash(data()));
	});

	it("reads a quad it has hashed no further, in whichever batch the quad comes again", () => {
		let reads = 0;
		const counted = {
			...quad("note-2", "name", "aside", "Email"),
			get object() {
				reads++;
				return "aside";
			},
		};
		const first = sceneDataHash(data({ quads: [counted] }));
		expect(reads).toBeGreaterThan(0);
		reads = 0;
		expect(sceneDataHash(data({ quads: [counted] }))).toBe(first);
		expect(sceneDataHash(data({ quads: [...quads, counted] }))).not.toBe(first);
		expect(reads).toBe(0);
	});

	it("changes with a visible quad, a hidden type, the view, an option and the time cursor", () => {
		const base = sceneDataHash(data());
		for (const over of [
			{ quads: [...quads, quad("person-2", "name", "Ana", "Principal")] },
			{ hiddenGraphs: ["File"] },
			{ viewType: "gantt" },
			{ options: { flatten: true } },
			{ timeCursor: 5 },
		])
			expect(sceneDataHash(data(over))).not.toBe(base);
	});
});

describe("how many nodes prune takes out", () => {
	it("counts the nodes without an edge, and counts zero when prune is off", () => {
		expect(visibleGraph(input()).pruned).toBe(0);
		const pruned = visibleGraph(input({ hiddenGraphs: ["Email", "File"], prune: true }));
		expect(ids(pruned.model), "the one linked node is the Principal, whose edges went with the hidden types").toEqual([]);
		expect(pruned.pruned).toBe(1);
	});
});

describe("the graph about one record", () => {
	const mail: TQuad[] = [
		...quads,
		quad("email-2", "sender", "person-1", "Email", "Principal"),
		quad("email-2", "attachment", "file-2", "Email", "File"),
		quad("file-2", "name", "rota.pdf", "File"),
	];
	const about = (id: string): Partial<TInput> => ({ quads: mail, about: { id } });

	it("holds what leads to the record and what that rests on, and counts the rest as pruned", () => {
		const { model: shown, pruned } = visibleGraph(input({ ...about("file-1"), prune: true }));
		expect(ids(shown)).toEqual(["email-1", "file-1", "person-1"]);
		expect(pruned).toBe(2);
	});

	it("is the whole graph where the reader shows what the prune left out", () => {
		expect(ids(model(about("file-1")))).toEqual(["email-1", "email-2", "file-1", "file-2", "person-1"]);
	});

	it("holds nothing where the page doesn't hold the record", () => {
		expect(ids(model({ ...about("unread"), prune: true }))).toEqual([]);
	});

	it("is drawn again as it is about another record", () => {
		const data = (over: Partial<TSceneData>): TSceneData => ({ ...input({ quads: mail }), viewType: "lr", options: {}, timeCursor: null, ...over });
		const drawn = [data({}), data(about("file-1")), data(about("file-2"))];
		expect(new Set(drawn.map(sceneDataHash)).size).toBe(drawn.length);
	});
});
