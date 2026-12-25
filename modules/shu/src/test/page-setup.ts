/** Provides each test file that runs in a window with what jsdom lacks of one, clears its document after each test, as the teardown of `setupShuTest` does for a
 *  test that holds a page, and refuses a view that draws two controls under one accessible name leading to different places (`repeatedControls`). A test project names this file in its `setupFiles`. */
import { afterEach, expect } from "vitest";

if (typeof window !== "undefined") {
	const { DrawnViews, repeatedControls } = await import("./repeated-controls.js");
	(await import("./jsdom-layout.js")).provideLayout();
	const views = new DrawnViews();
	afterEach((ctx) => {
		for (const view of views.take()) {
			const found = repeatedControls(view);
			expect(found, `${view.localName} in "${ctx.task.name}" draws two controls under one accessible name that lead to different places`).toEqual([]);
		}
		document.body.replaceChildren();
	});
}
