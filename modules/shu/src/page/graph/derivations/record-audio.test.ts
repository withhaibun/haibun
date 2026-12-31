import { describe, expect, it } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { GraphModel } from "../../../domains/graph-model.js";
import { recordAudio } from "./record-audio.js";

const node = (id: string, type: string) => ({ id, type, properties: {} }) as unknown as GraphModel["nodes"][number];
const edge = (from: string, predicate: string, to: string) => ({ from, predicate, to, graph: "Place" });
const model: GraphModel = {
	nodes: [node("cat", "Place"), node("dog", "Place"), node("cat.jpg", "File"), node("miaow.pcm", "File"), node("purr.pcm", "File")],
	edges: [
		edge("cat", LinkRelations.IMAGE.rel, "cat.jpg"),
		edge("cat", LinkRelations.AUDIO.rel, "miaow.pcm"),
		edge("cat", LinkRelations.AUDIO.rel, "purr.pcm"),
		edge("dog", LinkRelations.AUDIO.rel, "bark.pcm"),
	],
};

describe("the audio of a record", () => {
	it("is the File that the record's first audio edge names", () => expect(recordAudio(model, "cat")).toEqual({ record: "cat", file: { id: "miaow.pcm", label: "File" } }));
	it("is absent where the model doesn't hold the File, the record has none, or no record is visited", () => {
		for (const id of ["dog", "cat.jpg", null]) expect(recordAudio(model, id)).toBeUndefined();
	});
});
