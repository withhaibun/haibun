// @vitest-environment jsdom
/**
 * What a reader is shown about their own authority: the key their page signs as, the actions delegated to it, where each
 * was recorded, and the principals this deployment holds.
 */
import { VERDICT_MARK } from "@haibun/core/lib/domains/protocol.js";
import { beforeEach, describe, it, expect } from "vitest";
import { newPage } from "../../test/setup.js";
import { NO_DELEGATION, ShuPermissions, type TPermissionsSummary } from "./shu-permissions.js";
import "./shu-page-key.js";
import type { TAuthority } from "../controllers/authority-controller.js";
import { pageAuthorityFails, pageHolding } from "../controllers/authority-controller.test-fake.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { Access, AccessQueryLevelSchema, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { appAccessLevel, selectAccessLevel } from "../controllers/view-query-controller.js";
import { levelsChosen } from "../derivations/access.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const PAGE = "did:key:zDnaePage";
const held: TAuthority = {
	controller: PAGE,
	holds: [ActionSchema.parse("Instance:read"), ActionSchema.parse("note.grant")],
	grantedBy: {},
	principals: [{ id: "did:site:0" }, { id: "did:site:0:kihan-session" }],
};

/** The records this view offers a way to, by the name each is shown under. */
const refTexts = (el: ShuPermissions, kind?: string): string[] =>
	Array.from(el.shadowRoot?.querySelectorAll(kind ? `shu-ref[kind="${kind}"]` : "shu-ref") ?? []).map((r) => r.getAttribute("text") ?? "");

async function mounted(authority = held) {
	pageHolding(authority);
	const el = document.body.appendChild(new ShuPermissions());
	await el.updateComplete;
	await new Promise((resolve) => setTimeout(resolve, 0));
	await el.updateComplete;
	return el;
}

beforeEach(newPage);

describe("what a reader may do here", () => {
	it("shows what this reader holds, so a refusal is explicable", async () => {
		const el = await mounted();
		expect(el.shadowRoot?.textContent).toContain("Instance:read");
		expect(el.shadowRoot?.textContent, "and the rest of them").toContain("note.grant");
	});

	it("shows the key this page signs as, which is what a holder delegates to", async () => {
		const el = await mounted();
		expect(el.shadowRoot?.querySelector("shu-page-key")?.getAttribute("controller")).toBe(PAGE);
	});

	it("opens what a reader holds as the record of the delegation that granted it, which leads on to what that was delegated from", async () => {
		const delegation = { persistedAs: "Capability", id: "urn:uuid:page-delegation" };
		const el = await mounted({ ...held, grantedBy: { "Instance:read": delegation, "note.grant": delegation } });
		const link = Array.from(el.shadowRoot?.querySelectorAll("shu-ref") ?? []).find((r) => r.getAttribute("text") === "Instance:read");
		expect(link?.getAttribute("kind"), "the ordinary way a record opens here").toBe("entity");
		expect(link?.getAttribute("linkTarget"), "the delegation the reader acts under").toContain("urn:uuid:page-delegation");
		expect(refTexts(el, "entity"), "and every action it holds leads there").toEqual(expect.arrayContaining(["Instance:read", "note.grant"]));
	});

	it("links an action without a record here, such as one allowed without a delegation, to what it allows rather than to a record", async () => {
		const el = await mounted();
		expect(refTexts(el, "entity"), "the records don't account for what it holds").not.toContain("note.grant");
		expect(refTexts(el, "action"), "so it opens the steps it allows").toContain("note.grant");
	});

	it("shows what awaits the reader's decision when the count arrives after the panel opened, with the way to read them", async () => {
		const el = await mounted();
		const row = () => el.shadowRoot?.querySelector<HTMLElement>(".awaiting-row");
		expect(row()?.hidden, "the row is hidden before a count arrives").toBe(true);
		el.awaiting = 1;
		el.awaitingRef = { kind: REF_DENOTES.type, target: { domain: "Proposal" } };
		await el.updateComplete;
		expect(row()?.hidden, "the row shows as the count arrives, without another render of the panel").toBe(false);
		expect(row()?.querySelector(targetSelector(SHU_TARGETS["permissions-awaiting"]))?.getAttribute("text")).toBe("read them");
	});

	it("offers the choice of the level the page selects records at, and shows the level its address states, without a host that supplies either", async () => {
		selectAccessLevel(Access.public);
		const el = await mounted();
		const choice = el.shadowRoot?.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["read-level"]));
		if (choice === null || choice === undefined) throw new Error("the panel offers no choice of the level");
		expect(choice.labels[0]?.textContent.trim()).toBe("Records stored at");
		expect([...choice.options].map((option) => option.text)).toEqual(AccessQueryLevelSchema.options.map(levelsChosen));
		expect(choice.value).toBe(Access.public);
		choice.value = Access.opened;
		choice.dispatchEvent(new Event("change"));
		expect(appAccessLevel(), "a choice writes the page's address").toBe(Access.opened);
		await el.updateComplete;
		selectAccessLevel(Access.public);
		await el.updateComplete;
		expect(choice.value, "the panel shows the level the address states, whatever changed it").toBe(Access.public);
	});

	it("shows how many principals the deployment holds, and names each on request as a way to its record", async () => {
		const el = await mounted();
		expect(el.shadowRoot?.textContent, "the count, so the panel opens the size of a panel").toContain("Principals (2)");
		const principals = el.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["permissions-principals"]));
		if (principals === null || principals === undefined) throw new Error("the principals don't have their disclosure");
		expect(principals.open).toBe(false);
		principals.open = true;
		principals.dispatchEvent(new Event("toggle"));
		await el.updateComplete;
		expect(el.state.principalsOpen).toBe(true);
		expect(refTexts(el, "entity"), "each named, and each a way to its own record").toEqual(["did:site:0", "did:site:0:kihan-session"]);
	});

	it("a failure is text a reader can take away, and shows it with a control", async () => {
		pageAuthorityFails(new Error("graphQuery: step not registered"));
		const el = document.body.appendChild(new ShuPermissions());
		await el.updateComplete;
		await new Promise((resolve) => setTimeout(resolve, 0));
		await el.updateComplete;
		const refusal = el.shadowRoot?.querySelector("shu-refusal") as (HTMLElement & { updateComplete: Promise<unknown> }) | null;
		if (refusal === null) throw new Error("the panel doesn't render the refusal of its read");
		await refusal.updateComplete;
		expect(refusal.shadowRoot?.textContent, "what went wrong, in the panel rather than only in a console").toContain("graphQuery: step not registered");
		const copyable = refusal.shadowRoot?.querySelector(`[data-copy="${VERDICT_MARK.refuted} graphQuery: step not registered"]`);
		expect(copyable, "and it can be taken away as text, with the mark of its verdict").toBeTruthy();
	});

	it("states plainly when this page's key doesn't hold a delegation", async () => {
		const el = await mounted({ controller: PAGE, holds: [], grantedBy: {}, principals: [] });
		expect(el.shadowRoot?.textContent).toContain(NO_DELEGATION);
		expect(refTexts(el, REF_DENOTES.type), "and leads to the principals, who delegate").toContain(PRINCIPAL_LABEL);
	});
});

describe("what the indicator receives", () => {
	it("counts each thing the panel lists", async () => {
		const heard: TPermissionsSummary[] = [];
		document.addEventListener("permissions-summary", (e) => heard.push((e as CustomEvent<TPermissionsSummary>).detail));
		await mounted();
		expect(heard.at(-1), "one count per thing it lists, so each thing it shows is counted").toEqual({ holds: 2, principals: 2 });
	});
});
