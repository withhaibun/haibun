/** What the browser reports of the page: each script and request its Content-Security-Policies refuse, each long animation frame, an
 *  element's resizes and attribute changes, and the changes of a media query. */
import type { TPageObservers } from "../ports.js";
import { isLongFrame } from "../domains/long-frame.js";

/** The entry type of a long animation frame. */
const LONG_FRAME = "long-animation-frame";

/** Returns the observers of `page`. */
export function browserObservers(page: Window & typeof globalThis): TPageObservers {
	return {
		policyRefusals: (fn) => page.document.addEventListener("securitypolicyviolation", fn),
		longFrames: (fn) => {
			if (!page.PerformanceObserver.supportedEntryTypes.includes(LONG_FRAME)) return false;
			new page.PerformanceObserver((list) =>
				list.getEntries().forEach((entry) => {
					if (!isLongFrame(entry)) throw new Error(`a ${LONG_FRAME} entry doesn't state the fields a long frame states: ${JSON.stringify(entry.toJSON())}`);
					fn(entry);
				}),
			).observe({ type: LONG_FRAME, buffered: true });
			return true;
		},
		resizes: (target, fn) => {
			const observer = new page.ResizeObserver(fn);
			observer.observe(target);
			return () => observer.disconnect();
		},
		attributes: (target, names, subtree, fn) => {
			const observer = new page.MutationObserver(fn);
			observer.observe(target, { attributes: true, subtree, attributeFilter: [...names] });
			return () => observer.disconnect();
		},
		mediaChanges: (query, fn) => {
			const media = page.matchMedia(query);
			media.addEventListener("change", fn);
			return () => media.removeEventListener("change", fn);
		},
		shownAgain: (fn) => {
			const changed = (): void => {
				if (page.document.visibilityState === "visible") fn();
			};
			page.document.addEventListener("visibilitychange", changed);
			return () => page.document.removeEventListener("visibilitychange", changed);
		},
	};
}
