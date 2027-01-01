// @vitest-environment jsdom
/**
 * An Action's column shows the images it links or carries: its description, whose declared media is markdown, shows the image a
 * markdown image link names through the page's one markdown component, and the File its `object` edge names shows through the page's
 * one file reference, whose bytes are read through the call the File's type declares.
 */
import { Access } from "@haibun/core/lib/domains/resources.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { PCM_PARAMETER_MISSING } from "@haibun/core/lib/domains/pcm.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { makeEntityDispatch, setupShuTest, stepsShown, type TShuTestHandle, stepNames, refusalsIn } from "../../test/setup.js";
import { catalogOf, type TCatalogSpec } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** A plan row that names one image it changed, and describes its goal with another. */
const SPEC: TCatalogSpec = {
	types: ["Action", "File"],
	rels: { Action: { name: "name", description: "content", object: "object" } },
	edgeRanges: { Action: { object: ["File"] } },
	fieldMedia: { Action: { description: MEDIA_TYPE.markdown } },
	titledBy: { Action: { key: "name", through: false } },
	links: { File: { content: { method: stepMethodName("FileStepper", "contentOf"), param: "file", summary: "Open the file" } } },
};
const ACTION_VERTEX = {
	"@id": recordIri("Action", "a1"),
	id: "a1",
	name: "Show the images",
	description: "A goal ![the shot](#File:docs%2Fshot.png) shows what it leaves behind.",
	generatedAtTime: "2026-12-01T10:00:00.000Z",
};
/** The bytes actuality returns for the File the Action links: a one-pixel PNG. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const FILE_STEP = {
	...stepNames("FileStepper", "contentOf"),
	pattern: "the bytes of {file}",
	contract: { read: true },
	readsRecordsAt: Access.unrestricted,
	paramDomains: { file: "muskeg-file" },
};

/** The calls of the file stepper the page sent, with their parameters. */
let fileCalls: Array<Record<string, unknown>> = [];
/** The data: URL the File stepper returns for the File the Action links. */
let fileData = "";
let handle: TShuTestHandle;

/** Opens the Action's column on a page that reads its record, its file's bytes, and the steps above, and waits for the two images it shows, or
 *  for nothing where `waits` is false. */
async function openActionColumn(waits = true): Promise<ShuEntityColumn> {
	const inner = makeEntityDispatch({
		entity: () => ({
			vertex: ACTION_VERTEX,
			edges: [{ type: "object", direction: "out", target: { "@id": recordIri("File", "docs/shot.png"), "@type": "File", id: "docs/shot.png", name: "shot.png" } }],
			incomingCount: counted(0),
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		}),
		concerns: catalogOf(SPEC),
	});
	handle = setupShuTest({
		dispatch: (method, params, link) => {
			if (method === SHOW_STEP_DEFINITIONS_METHOD)
				return stepsShown([{ ...stepNames("GraphStepper", "getIndividualWithEdges"), pattern: "get vertex {label} {id}" }, FILE_STEP], {}, catalogOf(SPEC));
			if (method === FILE_STEP.method) {
				fileCalls.push(params as Record<string, unknown>);
				return { name: "shot.png", file: fileData };
			}
			return inner(method, params, link);
		},
	});
	// An object URL that states the bytes it was made of, which a test page can hold as an `<img>`'s source.
	URL.createObjectURL = (bytes: Blob) => `blob:${bytes.type}`;
	const el = document.body.appendChild(new ShuEntityColumn());
	await el.open("a1", "Action");
	if (!waits) return el;
	// Both images the column shows: the description's, and the File its `object` edge names. Each reads its bytes, so a test that
	// counts the reads the page made waits for them all rather than racing the last one.
	const body = await shown(el.shadowRoot, targetSelector(SHU_TARGETS["entity-body"]("description")));
	const described = await shown(body.querySelector(SHU_TAG.MARKDOWN)?.shadowRoot ?? null, `${SHU_TAG.REF}[inline-file]`);
	await shown(described.shadowRoot, "img");
	const attached = await shown(el.shadowRoot, `${SHU_TAG.REF}[inline-file]`);
	await shown(attached.shadowRoot, "img");
	return el;
}

/** Waits until the column's shadow shows `wanted`, and returns it. */
function shown<T extends Element>(root: ShadowRoot | null, wanted: string): Promise<T> {
	return vi.waitFor(() => {
		const found = root?.querySelector<T>(wanted);
		if (found === null || found === undefined) throw new Error(`${wanted} isn't shown yet`);
		return found;
	});
}

describe("an Action's column shows the images it links or carries, and the audio", () => {
	beforeEach(() => {
		endPage();
		fileCalls = [];
		fileData = `data:${MEDIA_TYPE.png};base64,${PNG}`;
	});
	afterEach(() => handle.teardown());

	it("renders its description's markdown image through the shared markdown component", async () => {
		const el = await openActionColumn();
		const body = await shown(el.shadowRoot, targetSelector(SHU_TARGETS["entity-body"]("description")));
		const markdown = body.querySelector(SHU_TAG.MARKDOWN) as (HTMLElement & { text: string }) | null;
		expect(markdown, "the description shows through the page's one markdown component").not.toBeNull();
		expect(markdown?.text).toContain("![the shot](#File:docs%2Fshot.png)");
		expect(markdown?.querySelector(SHU_TAG.REF), "the image is the page's one reference component").toBeNull();
		await shown(markdown?.shadowRoot ?? null, `${SHU_TAG.REF}[inline-file]`);
	});

	it("shows the image of the File its object edge names, read through the call the File's type declares", async () => {
		const el = await openActionColumn();
		const ref = await shown<HTMLElement>(el.shadowRoot, `${SHU_TAG.REF}[inline-file]`);
		expect(JSON.parse(ref.getAttribute("linktarget") ?? "null")).toEqual({ persistedAs: "File", id: "docs/shot.png" });
		const image = await shown(ref.shadowRoot, "img");
		expect(image.getAttribute("src")).toBe(`blob:${MEDIA_TYPE.png}`);
		expect(fileCalls).toContainEqual({ file: "docs/shot.png" });
	});

	it("shows the audio of the File its edge names as a control that doesn't play before a press", async () => {
		fileData = `data:${MEDIA_TYPE.pcm};rate=24000;channels=1;base64,AAABAA==`;
		const el = await openActionColumn(false);
		const ref = await shown<HTMLElement>(el.shadowRoot, `${SHU_TAG.REF}[inline-file]`);
		const audio = await shown<HTMLAudioElement>(ref.shadowRoot, "audio");
		expect(audio.controls).toBe(true);
		expect(audio.autoplay).toBe(false);
		expect(audio.getAttribute("src")).toBe(`blob:${MEDIA_TYPE.wav}`);
	});

	it("shows why a PCM File that states no rate isn't played", async () => {
		fileData = `data:${MEDIA_TYPE.pcm};base64,AAABAA==`;
		const el = await openActionColumn(false);
		const ref = await shown<HTMLElement>(el.shadowRoot, `${SHU_TAG.REF}[inline-file]`);
		await vi.waitFor(() => expect(refusalsIn(ref)).toContainEqual(expect.objectContaining({ refused: expect.objectContaining({ issue: PCM_PARAMETER_MISSING }) })));
		expect(ref.shadowRoot?.querySelector("audio")).toBeNull();
	});
});
