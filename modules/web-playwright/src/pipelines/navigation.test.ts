import { describe, expect, it } from "vitest";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { lacksActionSaid } from "@haibun/core/lib/domains/refusal.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { caveatRefusal, getDefaultWorld, LOOPBACK_CAVEAT, underCaveat } from "@haibun/core/lib/test/lib.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "../domains/actions.js";
import { isFragmentNavigation, requireOpenable } from "./navigation.js";

const PAGE = "http://localhost:8223/app#?col=index";

describe("isFragmentNavigation", () => {
	it("holds for a change of the fragment alone", () => {
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/app#?col=graph"))).toBe(true);
		expect(isFragmentNavigation("http://localhost:8223/app", new URL("http://localhost:8223/app#?col=graph"))).toBe(true);
	});
	it("fails for an address that leaves the document or drops the fragment", () => {
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/app"))).toBe(false);
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/app?q=1#?col=graph"))).toBe(false);
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/other#?col=graph"))).toBe(false);
		expect(isFragmentNavigation("about:blank", new URL("http://localhost:8223/app#?col=graph"))).toBe(false);
	});
});

describe("an address a page opens", () => {
	const openedBy = (held: string[], address: string) => () => runInCall(callerAt({ held, principal: undefined }), () => requireOpenable(getDefaultWorld(), new URL(address)));
	it("requires the read of the host's files where its scheme isn't the web's or a document's own", () => {
		for (const address of ["file:///etc/hostname", "view-source:file:///etc/hostname", "chrome://version"]) {
			expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act], address), address).toThrow(lacksActionSaid(READ_FILES_ACTION));
			expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act, READ_FILES_ACTION], address), address).not.toThrow();
		}
		for (const address of [PAGE, "about:blank", "data:text/html,<p>a page</p>"]) expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act], address), address).not.toThrow();
	});
	it("is held to a host caveat of its call where it is a web address, and not where the address holds its own document", async () => {
		const opening = (address: string) => underCaveat(LOOPBACK_CAVEAT, [WEB_PLAYWRIGHT_ACTIONS.act], async () => requireOpenable(getDefaultWorld(), new URL(address)));
		await expect(opening(PAGE)).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, "localhost:8223"));
		for (const address of ["http://127.0.0.1:8223/app", "about:blank", "data:text/html,<p>a page</p>"]) await expect(opening(address), address).resolves.toBeUndefined();
	});
});
