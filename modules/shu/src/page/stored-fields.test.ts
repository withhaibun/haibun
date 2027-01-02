// @vitest-environment jsdom
/// <reference types="vite/client" />
/**
 * The JSON Schema of the fields each view stores across reloads (`persistFields`), held in stored-fields.json, which a reviewer reads. A
 * browser holds what an earlier version of a view stored, so a change that narrows a stored field changes the file, which `vitest -u`
 * writes again for review; a view removes stored fields its schema refuses.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { SHU_TAG } from "../domains/elements.js";
import { ShuElement } from "./components/shu-element.js";
import { setupShuTest, type TShuTestHandle } from "../test/setup.js";

/** Each module that declares a component, loaded so its element is defined. */
const modules = import.meta.glob(["./**/components/*.ts", "!./**/*.test.ts", "!./**/*.test-fake.ts"], { eager: true });

/** The views that don't store whether their settings are open, and why. */
const SETTINGS_NOT_STORED: Readonly<Record<string, string>> = {
	[SHU_TAG.ASK]: "its settings are a drawer over the page, which a press elsewhere closes",
	[SHU_TAG.ACTIONS_BAR]: "it states what its question's drawer does",
	[SHU_TAG.GRAPH_FILTER]: "the graph that holds it opens it",
	[SHU_TAG.PRODUCT_VIEW]: "the view that holds it opens its settings",
};

describe("the fields each view stores", () => {
	let handle: TShuTestHandle;
	beforeAll(() => {
		handle = setupShuTest();
	});
	afterAll(() => handle.teardown());

	it("hold whether its settings are open, so they stay open until a person closes them, apart from the views that another opens", () => {
		const shown = Object.values(SHU_TAG).filter((tag) => {
			const view = customElements.get(tag);
			return view !== undefined && view.prototype instanceof ShuElement && Object.values((view as unknown as typeof ShuElement).attributeFields).includes("showControls");
		});
		const unstored = shown.filter((tag) => !(customElements.get(tag) as unknown as typeof ShuElement).persistFields.includes("showControls"));
		expect(unstored.toSorted()).toEqual(Object.keys(SETTINGS_NOT_STORED).toSorted());
	});

	it("hold the JSON Schemas stored-fields.json records, one for each view that states persistFields", async () => {
		type TStoringView = (new () => ShuElement<z.ZodObject>) & { readonly persistFields: readonly string[] };
		const storing = (candidate: unknown): candidate is TStoringView =>
			typeof candidate === "function" && candidate.prototype instanceof ShuElement && (candidate as TStoringView).persistFields.length > 0;
		const declared = new Set(Object.values(modules).flatMap((exported) => Object.values(exported as Record<string, unknown>).filter(storing)));
		const tagged = Object.values(SHU_TAG).flatMap((tag) => {
			const view = customElements.get(tag);
			return storing(view) ? [[tag, view] as const] : [];
		});
		expect(
			[...declared].filter((view) => !tagged.some(([, held]) => held === view)).map(({ name }) => name),
			"each view that stores fields is defined under a tag SHU_TAG names",
		).toEqual([]);
		const schemas = Object.fromEntries(
			tagged
				.toSorted(([a], [b]) => a.localeCompare(b))
				.map(([tag, view]) => {
					const { schema } = new view();
					const stored = z.object(Object.fromEntries(view.persistFields.map((field) => [field, schema.shape[field]])));
					return [tag, z.toJSONSchema(stored, { io: "input", unrepresentable: "any" })];
				}),
		);
		await expect(`${JSON.stringify(schemas, null, "\t")}\n`).toMatchFileSnapshot("./stored-fields.json");
	});
});
