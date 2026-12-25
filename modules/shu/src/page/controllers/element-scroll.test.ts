// @vitest-environment jsdom
/** A part an element scrolls returns to where a reader left it once it holds enough to, and stays where the reader moves it. jsdom doesn't lay out, so the
 *  part's height is stated and its scroll held within it, as a browser holds it. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactiveControllerHost } from "lit";
import { endPage } from "../adapters/page-held.js";
import { ElementScroll } from "./element-scroll.js";

const HEIGHT = 100;

/** A part whose content is `content` pixels high, and the browser's report of a change of it. */
function aPart(content: number) {
	const watching = new Set<() => void>();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(private readonly resized: () => void) {}
			observe = () => watching.add(this.resized);
			disconnect = () => watching.delete(this.resized);
		},
	);
	const host = Object.assign(document.createElement("div"), { addController: () => undefined }) as unknown as HTMLElement & ReactiveControllerHost;
	host.append(document.createElement("p"));
	const held = { content, top: 0 };
	Object.defineProperties(host, {
		clientHeight: { value: HEIGHT },
		scrollHeight: { get: () => held.content },
		scrollTop: { get: () => held.top, set: (top: number) => void (held.top = Math.min(top, held.content - HEIGHT)) },
	});
	const part = new ElementScroll(host, () => host);
	return {
		host,
		part,
		grows: (to: number) => {
			held.content = to;
			for (const resized of [...watching]) resized();
		},
		followed: () => watching.size,
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
	endPage();
});

describe("a part an element scrolls", () => {
	it("stands where the reader left it once its content holds that far, and follows its content until then", () => {
		const { host, part, grows, followed } = aPart(HEIGHT);
		part.put(250);
		expect([host.scrollTop, part.at()]).toEqual([0, 250]);
		grows(300);
		expect([host.scrollTop, part.at()]).toEqual([200, 250]);
		grows(900);
		expect([host.scrollTop, part.at(), followed()]).toEqual([250, 250, 0]);
	});

	it("stays where the reader moves it while its content grows", () => {
		const { host, part, grows } = aPart(HEIGHT);
		part.put(250);
		host.dispatchEvent(new WheelEvent("wheel"));
		grows(900);
		expect([host.scrollTop, part.at()]).toEqual([0, 0]);
	});
});
