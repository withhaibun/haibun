/** The page's location: its hash, its address without the hash, and each arrival at a new hash. */
import type { TLocation } from "../ports.js";

/** Returns the location of `page`. */
export function browserLocation(page: Window): TLocation {
	/** Writes `hash` through the history's `write`. A record opened from `file://` refuses a write of its address in some
	 *  browsers. Its views read the hash the page holds, so the refusal leaves the address as it arrived. */
	const written = (write: (data: null, unused: string, url: string) => void, hash: string): void => {
		try {
			// The history keeps the current address, its hash included, where it is given an empty one, so an empty hash is written as a bare "#".
			write.call(page.history, null, "", hash === "" ? "#" : hash);
		} catch (err) {
			if (!(err instanceof DOMException && err.name === "SecurityError")) throw err;
		}
	};
	return {
		hash: () => page.location.hash,
		navigateHash: (hash) => written(page.history.pushState, hash),
		replaceHash: (hash) => written(page.history.replaceState, hash),
		// A traversal of the history between two entries whose addresses differ only in their hash raises `hashchange`, so one
		// listener follows a link, an edited address, Back and Forward.
		onHashArrival: (fn) => {
			page.addEventListener("hashchange", fn);
			return () => page.removeEventListener("hashchange", fn);
		},
		address: () => page.location.origin + page.location.pathname + page.location.search,
	};
}
