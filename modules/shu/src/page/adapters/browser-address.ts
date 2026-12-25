/** The browser's address and its history. This adapter alone reads them, writes them and follows them, in the page, in the pages other modules serve and
 *  in a worker, so an address has one writer, and a rule of the repositories refuses another. It imports no other module's code. */
import type { TBrowserAddress } from "../ports.js";

/** Returns the origin of the document or the worker this runs in, or undefined where it runs without an address, as a test under Node does. */
export const ownOrigin = (): string | undefined => ("location" in globalThis ? globalThis.location.origin : undefined);

/** The events a page raises as it leaves its document. Chromium returns to a reloaded page what its entry held before `pagehide`, and a browser on a phone may
 *  raise `pagehide` alone. */
const LEAVES = ["beforeunload", "pagehide"] as const;

/** Returns the address of `page`. */
export function browserAddress(page: Window): TBrowserAddress {
	const { history, location } = page;
	/** The address last written or reported, by which the two events of one arrival report it once. */
	let known = location.href;
	/** Writes the current entry, or a new one, by `write`. */
	const written = (write: () => void): void => {
		try {
			write();
		} catch (err) {
			if (!(err instanceof DOMException && err.name === "SecurityError")) throw err;
		}
		known = location.href;
	};
	return {
		origin: () => location.origin,
		at: () => new URL(location.href),
		push: (address, held) => written(() => history.pushState(held, "", address)),
		replace: (address) => written(() => history.replaceState(history.state, "", address)),
		hold: (held) => written(() => history.replaceState(held, "")),
		held: () => history.state,
		onArrival: (fn) => {
			const arrived = (): void => {
				known = location.href;
				fn();
			};
			// A traversal of the history raises popstate, also between two entries of one address, and a change of the hash raises hashchange after it. An
			// edited hash raises hashchange alone in some browsers.
			const changed = (): void => {
				if (location.href !== known) arrived();
			};
			page.addEventListener("popstate", arrived);
			page.addEventListener("hashchange", changed);
			return () => {
				page.removeEventListener("popstate", arrived);
				page.removeEventListener("hashchange", changed);
			};
		},
		onLeave: (fn) => {
			for (const event of LEAVES) page.addEventListener(event, fn);
			return () => {
				for (const event of LEAVES) page.removeEventListener(event, fn);
			};
		},
		reload: () => location.reload(),
	};
}
