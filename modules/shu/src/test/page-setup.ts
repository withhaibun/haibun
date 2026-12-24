/** Provides each test file that runs in a window with what jsdom lacks of one, and clears its document after each test, as the
 *  teardown of `setupShuTest` does for a test that holds a page. A test project names this file in its `setupFiles`. */
import { afterEach } from "vitest";

if (typeof window !== "undefined") {
	(await import("./jsdom-layout.js")).provideLayout();
	afterEach(() => document.body.replaceChildren());
}
