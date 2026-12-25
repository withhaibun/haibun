// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { SHU_ATTR, SHU_EVENT } from "../../domains/elements.js";
import { drag } from "../../test/drag.js";
import { aControllerHost, ControllerHostFake } from "../components/controller-host.test-fake.js";
import { DROP_STATE, dropInvitedSaid, dropKeepingSaid, FileDropController, type TFileDrop } from "./file-drop-controller.js";

const FILE = new File(["a"], "a.txt");

/** A view that takes drops, whose keeping ends when the case ends it. */
function view(host: ControllerHostFake, more: Partial<TFileDrop> = {}) {
	const taken: File[][] = [];
	const kept: Array<() => void> = [];
	const take = (files: File[]) => {
		taken.push(files);
		return new Promise<void>((resolve) => kept.push(resolve));
	};
	new FileDropController(host, { accepts: () => true, take, target: "keep them", ...more });
	host.connect();
	return { taken, kept };
}

const state = (host: Element) => host.getAttribute(SHU_ATTR.DROP);

describe("files dragged onto a view", () => {
	const said: string[] = [];
	const hear = (event: Event) => said.push((event as CustomEvent<{ text: string }>).detail.text);
	document.addEventListener(SHU_EVENT.ANNOUNCE, hear);
	afterEach(() => {
		said.length = 0;
		document.body.replaceChildren();
	});

	it("marks the view while the drag is over any element within it, and says once what a drop does", () => {
		const host = aControllerHost();
		const inner = host.appendChild(document.createElement("div"));
		view(host);
		drag(host, "dragenter");
		drag(inner, "dragenter");
		drag(host, "dragleave");
		expect(state(host)).toBe(DROP_STATE.over);
		expect(said).toEqual([dropInvitedSaid("keep them")]);
		drag(inner, "dragleave");
		expect(state(host)).toBeNull();
	});

	it("takes the dropped files, and states that it keeps them until it has", async () => {
		const host = aControllerHost();
		const { taken, kept } = view(host);
		drag(host, "dragenter");
		expect(drag(host, "dragover").dataTransfer.dropEffect).toBe("copy");
		expect(drag(host, "drop", [FILE]).event.defaultPrevented).toBe(true);
		expect(taken).toEqual([[FILE]]);
		expect(state(host)).toBe(DROP_STATE.keeping);
		expect(said.at(-1)).toBe(dropKeepingSaid(1));
		kept[0]?.();
		await Promise.resolve();
		await Promise.resolve();
		expect(state(host)).toBeNull();
	});

	it("leaves a drag that holds no file, and a drop it doesn't take, to the browser and the views that hold it", () => {
		const host = aControllerHost();
		const { taken } = view(host);
		expect(drag(host, "dragenter", [], ["text/plain"]).event.defaultPrevented).toBe(false);
		expect(drag(host, "drop", [], ["text/plain"]).event.defaultPrevented).toBe(false);
		const refusing = aControllerHost();
		view(refusing, { accepts: () => false });
		expect(drag(refusing, "drop", [FILE]).event.defaultPrevented).toBe(false);
		expect(taken).toEqual([]);
	});

	it("keeps a drop from the views that hold the one that takes it", () => {
		const outer = aControllerHost();
		const inner = outer.appendChild(new ControllerHostFake());
		const [around, within] = [view(outer), view(inner)];
		drag(inner, "dragenter");
		drag(inner, "drop", [FILE]);
		expect([within.taken.length, around.taken.length]).toEqual([1, 0]);
		expect(state(outer)).toBeNull();
	});
});
