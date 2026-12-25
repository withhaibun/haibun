import { describe, expect, it } from "vitest";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { lacksActionSaid } from "@haibun/core/lib/domains/refusal.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { caveatRefusal, getDefaultWorld, inPrivateTurn, LOOPBACK_CAVEAT, turnRefusalFrom, underCaveat } from "@haibun/core/lib/test/lib.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "../domains/actions.js";
import { ownDocumentReceiver, PageOpening } from "./page-opening.js";

const PAGE = "http://localhost:8223/app#?col=index";

describe("an address a page opens", () => {
	const openedBy = (held: string[], address: string) => () =>
		runInCall(callerAt({ held, principal: undefined }), () => new PageOpening(getDefaultWorld()).require(new URL(address)));
	it("requires the read of the host's files where its scheme isn't the web's or a document's own", () => {
		for (const address of ["file:///etc/hostname", "view-source:file:///etc/hostname", "chrome://version"]) {
			expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act], address), address).toThrow(lacksActionSaid(READ_FILES_ACTION));
			expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act, READ_FILES_ACTION], address), address).not.toThrow();
		}
		for (const address of [PAGE, "about:blank", "data:text/html,<p>a page</p>"]) expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act], address), address).not.toThrow();
	});
	it("is held to a host caveat of its call where it is a web address, and not where the address holds its own document", async () => {
		const opening = (address: string) => underCaveat(LOOPBACK_CAVEAT, [WEB_PLAYWRIGHT_ACTIONS.act], async () => new PageOpening(getDefaultWorld()).require(new URL(address)));
		await expect(opening(PAGE)).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, "localhost:8223"));
		for (const address of ["http://127.0.0.1:8223/app", "about:blank", "data:text/html,<p>a page</p>"]) await expect(opening(address), address).resolves.toBeUndefined();
	});
	it("is refused in a model's turn that reads above public, except at this instance's own origins and a page the browser already holds", async () => {
		const opening = (address: string) =>
			inPrivateTurn(async () => new PageOpening(getDefaultWorld()).require(new URL(address)), ["https://records.example", "http://localhost:8223"]);
		for (const address of [PAGE, "https://records.example/shu?label=Email", "about:blank"]) await expect(opening(address), address).resolves.toBeUndefined();
		await expect(opening("http://localhost:8224/?private-words")).rejects.toMatchObject({ ...turnRefusalFrom("localhost") });
		await expect(opening("data:text/html,<img src=https://elsewhere.example/?private-words>")).rejects.toMatchObject({ ...turnRefusalFrom(ownDocumentReceiver("data:")) });
	});
});
