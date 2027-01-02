import { describe, expect, it } from "vitest";
import { leadingOn, placesOf } from "./outline.js";

const node = (address: string, ...parts: string[]) => ({ address, parts });
const placesIn = (...listed: ReturnType<typeof node>[]) => Object.fromEntries(placesOf(listed, ({ parts }) => parts));

describe("the place of each listed node", () => {
	it.each([
		["nodes that hold none", [node("a"), node("b")], { a: ["a"], b: ["b"] }],
		["a part beneath what holds it, at any depth", [node("c"), node("b", "c"), node("a", "b")], { a: ["a"], b: ["a", "b"], c: ["a", "b", "c"] }],
		["a part of several beneath the first", [node("a", "p"), node("b", "p"), node("p")], { a: ["a"], p: ["a", "p"], b: ["b"] }],
		["a cycle beneath its first", [node("a", "b"), node("b", "a")], { a: ["a"], b: ["a", "b"] }],
		["a node that is a part of itself", [node("a", "a")], { a: ["a"] }],
		["a part that isn't listed, nowhere", [node("a", "gone")], { a: ["a"] }],
	])("is one: %s", (_, listed, places) => {
		expect(placesIn(...listed)).toEqual(places);
	});
});

describe("the relations that lead on from a row", () => {
	const relations = [
		{ relation: "part of", to: ["whole"] },
		{ relation: "tested by", to: ["whole", "test"] },
	];
	it.each([
		["all of them at the top", ["part"], ["part of", "tested by"]],
		["not the one that leads back alone", ["whole", "part"], ["tested by"]],
		["none of a node the trail holds already", ["part", "whole", "part"], []],
	])("are %s", (_, trail, names) => {
		expect(leadingOn(relations, trail).map(({ relation }) => relation)).toEqual(names);
	});
});
