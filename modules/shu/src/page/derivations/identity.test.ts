/** Who a page is taken for, from its delegations and from what the instance allows without one. */
import { describe, expect, it } from "vitest";
import { EVERY_ACTION, readAction, ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import { Access, ACCESS_BROADEST_FIRST, levelsWithin } from "@haibun/core/lib/domains/access-levels.js";
import { identityOf } from "./identity.js";

type THeld = Parameters<typeof identityOf>[0];
const NOW = Date.parse("2026-06-01T12:00:00Z");
const [LATER, EARLIER] = ["2026-06-01T13:00:00Z", "2026-06-01T11:00:00Z"];
const delegation = (id: string, allowedAction: string[], expires: string) =>
	({ id, parentCapability: `${ZCAP_ROOT_PREFIX}test`, allowedAction, expires }) as unknown as THeld["delegations"][number];
const page = (delegations: THeld["delegations"], records: unknown = {}): THeld =>
	({ delegations, records, withoutDelegation: [readAction(Access.unrestricted)] }) as unknown as THeld;
const EVERYTHING = delegation("urn:uuid:one", [EVERY_ACTION], LATER);

describe("who a page is taken for", () => {
	it("is a visitor without a delegation, who reads what everyone may", () => {
		expect(identityOf(page([]), true, NOW)).toMatchObject({ kind: "visitor", reads: levelsWithin(Access.unrestricted), everyStep: false });
	});

	it("reads nothing where the instance allows everyone no read", () => {
		expect(identityOf({ ...page([]), withoutDelegation: [] }, true, NOW)).toMatchObject({ kind: "visitor", reads: [], unread: ACCESS_BROADEST_FIRST });
	});

	it("is this browser's key where nobody was proved, until the delegation ends", () => {
		expect(identityOf(page([EVERYTHING]), true, NOW)).toMatchObject({ kind: "browserKey", until: LATER, unread: [], everyStep: true });
	});

	it("is the person whom a passkey proved", () => {
		expect(identityOf(page([EVERYTHING], { "urn:uuid:one": { person: "did:site:0:ada" } }), true, NOW)).toMatchObject({ kind: "person", person: "did:site:0:ada" });
	});

	it("states that access ended, and allows what a visitor may do", () => {
		const ended = identityOf(page([delegation("urn:uuid:one", [EVERY_ACTION], EARLIER)]), true, NOW);
		expect(ended).toMatchObject({ kind: "ended", until: EARLIER, reads: levelsWithin(Access.unrestricted), everyStep: false });
	});

	it("is unchecked on an instance that checks nobody", () => {
		expect(identityOf(page([]), false, NOW).kind).toBe("unchecked");
	});
});
