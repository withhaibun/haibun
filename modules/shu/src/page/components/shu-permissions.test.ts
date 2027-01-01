// @vitest-environment jsdom
/**
 * What a reader is shown about what this page holds: the key it signs as, each category of what a proof of its own starts from, with the records and the types these lead to, the
 * delegation that granted each action, and the way to what steps reach from there.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { arriveAt, clearStoredFields, mounted, nextTask, refusalsIn, pageLacksStep, setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { authorityLinks, declareDelegations, graphOpenedBy } from "../../test/authority-fixture.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { heldOf, HOLDINGS_STEP, holdingsShown } from "../../test/holdings-fixture.js";
import { FORWARD_SAID, HOLDINGS_READ, NOTHING_HELD, ShuPermissions } from "./shu-permissions.js";
import type { THoldingCounts } from "../derivations/holding-said.js";
import type { TAuthority } from "../controllers/authority-controller.js";
import { pageAuthorityFails, pageHolding } from "../controllers/authority-controller.test-fake.js";
import { ActionSchema, CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { DOMAIN_ALLOWED_ACTIONS, DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { HOLDINGS_IN_ORDER } from "@haibun/core/lib/domains/holding.js";
import type { THoldings } from "@haibun/core/lib/domains/holdings.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { Access, AccessQueryLevelSchema, NOTE_LABEL, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { appAccessLevel, selectAccessLevel } from "../controllers/view-query-controller.js";
import { levelsChosen } from "../derivations/access.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { HOLDING_SAID, RPC_METHOD, SHU_TAG } from "../../domains/elements.js";
import { AUTHORITY_SAID, MORE_ACCESS_SAID, PHRASE } from "../../domains/guide.js";
import type { TIdentity } from "../derivations/identity.js";
import { RELOAD_SAID } from "./reload-control.js";
import { hashWithColumns, statedBy } from "../derivations/address.js";
import { columnEntryOf } from "../derivations/pane-kinds.js";
import { CHAINING } from "../domains/route.js";

const PAGE = "did:key:zDnaePage";
const [READ, GRANT] = [ActionSchema.parse("Instance:read"), ActionSchema.parse("note.grant")];
const held: TAuthority = { controller: PAGE, holds: [READ, GRANT], grantedBy: {} };
/** The actions held, which have no record of their own. */
const ACTIONS = { domain: DomainKeySchema.parse(DOMAIN_ALLOWED_ACTIONS), total: 2, saturated: false, records: [], values: [READ, GRANT] };
const HOLDINGS = holdingsShown({
	identity: [heldOf("principal-individual", PRINCIPAL_LABEL, ["did:site:0", "did:site:0:kihan-session"], 25)],
	authority: [ACTIONS],
	unsettled: [
		{
			domain: DomainKeySchema.parse("note"),
			total: 1,
			saturated: false,
			records: [{ persistedAs: "Note", id: "roof", title: "The roof", verdict: VERDICT.unknown, why: 'the Note "roof" is stale' }],
		},
	],
});

let handle: TShuTestHandle;
beforeEach(() => {
	handle = setupShuTest();
	clearStoredFields(SHU_TAG.PERMISSIONS);
	arriveAt("#");
});
afterEach(() => handle.teardown());

/** The read of the titles of the parties the panel names. */
const queried = vi.hoisted(() => vi.fn());
vi.mock("../controllers/read-controller.js", async (original) => ({ ...(await original<typeof import("../controllers/read-controller.js")>()), queryRead: queried }));

/** The records this view offers a way to, by the name each is shown under. */
const refTexts = (el: ShuPermissions, kind?: string): string[] =>
	Array.from(el.shadowRoot?.querySelectorAll(kind ? `${SHU_TAG.REF}[kind="${kind}"]` : SHU_TAG.REF) ?? []).map((r) => r.getAttribute("text") ?? "");
const groupsOf = (el: ShuPermissions) => Array.from(el.shadowRoot?.querySelectorAll("details") ?? []);
const headsOf = (el: ShuPermissions) => groupsOf(el).map((group) => group.querySelector("summary")?.textContent.trim());

/** The panel of a page that holds `authority`, whose read of its holdings is answered with `shown` and noted in `reads`, or refused where the page may not call the step. */
async function panel(authority = held, shown: THoldings | null = HOLDINGS, reads: unknown[] = []) {
	pageHolding(authority);
	declareRegistry(stepsShown([HOLDINGS_STEP], { note: { persistedAs: NOTE_LABEL } }));
	queried.mockResolvedValue({ ok: true, value: { vertices: [] } });
	if (shown === null) pageLacksStep(HOLDINGS_STEP.method);
	handle.answers((method, params) => {
		if (method !== RPC_METHOD.SHOW_HOLDINGS || shown === null) throw new Error(`the panel calls ${method}`);
		reads.push(params);
		return shown;
	});
	const el = await mounted(new ShuPermissions());
	await nextTask();
	await el.updateComplete;
	return el;
}

describe("what a reader may do here", () => {
	it("groups what this page holds by the categories a proof starts from, all six in one order, each with its count", async () => {
		const el = await panel();
		expect(headsOf(el)).toEqual(
			HOLDINGS_IN_ORDER.map((category) => `${PHRASE[HOLDING_SAID[category].phrase].said} (${{ identity: 25, authority: 2, unsettled: 1 }[category as string] ?? 0})`),
		);
		expect(
			groupsOf(el).map(({ open }) => open),
			"closed, so the panel opens the size of a panel",
		).toEqual(HOLDINGS_IN_ORDER.map(() => false));
		expect(groupsOf(el)[2]?.textContent, "a category that holds nothing doesn't say whether the page may not read it").toContain(NOTHING_HELD);
	});

	it("lists what this reader holds, so a refusal is explicable, each type leading to its records and each record to its own", async () => {
		const el = await panel();
		expect(refTexts(el, "action")).toEqual(["Instance:read", "note.grant"]);
		expect(refTexts(el, REF_DENOTES.type), "one way to the records of each type").toEqual(["principal-individual", NOTE_LABEL]);
		expect(refTexts(el, "entity"), "and one to each record").toEqual(["did:site:0", "did:site:0:kihan-session", "The roof"]);
		expect(groupsOf(el)[0]?.textContent, "a list shorter than its count states so").toContain("the latest 2");
		expect(groupsOf(el).at(-1)?.textContent, "a record that isn't settled states its verdict and why").toContain('unknown: the Note "roof" is stale');
	});

	it("adds the records open on the page to the open work, whose read doesn't name them to the server", async () => {
		arriveAt(hashWithColumns([columnEntryOf({ paneType: "entity", persistedAs: NOTE_LABEL, id: "urn:uuid:open-here" })]));
		const reads: unknown[] = [];
		const el = await panel(held, HOLDINGS, reads);
		const openWork = groupsOf(el).find((group) => group.querySelector("summary")?.textContent.includes(PHRASE.openWork.said));
		expect(openWork?.querySelector("summary")?.textContent).toContain("(1)");
		expect(Array.from(openWork?.querySelectorAll(`${SHU_TAG.REF}[kind="entity"]`) ?? []).map((ref) => ref.getAttribute("text"))).toEqual(["Note open-here"]);
		expect(JSON.stringify(reads), "what a page has open is the page's own").not.toContain("open-here");
	});

	it("leads to what steps reach from there once, in the forward direction of the Unification view", async () => {
		const el = await panel();
		const links = Array.from(el.shadowRoot?.querySelectorAll<HTMLAnchorElement>(targetSelector(SHU_TARGETS["permissions-forward"])) ?? []);
		expect(links.map((link) => link.textContent.trim())).toEqual([FORWARD_SAID]);
		expect(statedBy(new URL(links[0]?.href ?? "", window.location.href).hash).patch).toMatchObject({ chaining: CHAINING.forward });
	});

	it("keeps a group open that the reader opened, as the panel is shown again", async () => {
		const el = await panel();
		const [group] = groupsOf(el);
		if (group === undefined) throw new Error("the panel lists no group");
		group.open = true;
		group.dispatchEvent(new Event("toggle"));
		await el.updateComplete;
		expect(groupsOf(await panel()).map(({ open }) => open)).toEqual([true, false, false, false, false, false]);
	});

	it("states the actions the page holds and the refusal where it may not read what is held", async () => {
		const el = await panel(held, null);
		expect(headsOf(el)).toEqual([`${PHRASE.permission.said} (2)`]);
		expect(refTexts(el, "action")).toEqual(["Instance:read", "note.grant"]);
		expect(refusalsIn(el), "with the action it lacks").toHaveLength(1);
	});

	it("shows the key this page signs as, which is what a holder delegates to", async () => {
		const el = await panel();
		expect(el.shadowRoot?.querySelector(SHU_TAG.PAGE_KEY)?.getAttribute("controller")).toBe(PAGE);
	});

	it("opens what a reader holds as the record of the delegation that granted it, which leads on to what that was delegated from", async () => {
		const delegation = { persistedAs: "Capability", id: "urn:uuid:page-delegation" };
		const el = await panel({ ...held, grantedBy: { "Instance:read": delegation, "note.grant": delegation } });
		const link = Array.from(el.shadowRoot?.querySelectorAll(SHU_TAG.REF) ?? []).find((r) => r.getAttribute("text") === "Instance:read");
		expect(link?.getAttribute("kind"), "the ordinary way a record opens here").toBe("entity");
		expect(link?.getAttribute("linkTarget"), "the delegation the reader acts under").toContain("urn:uuid:page-delegation");
		expect(refTexts(el, "entity"), "and every action it holds leads there").toEqual(expect.arrayContaining(["Instance:read", "note.grant"]));
	});

	it("links an action without a record here, such as one allowed without a delegation, to what it allows rather than to a record", async () => {
		const el = await panel();
		expect(refTexts(el, "entity"), "the records don't account for what it holds").not.toContain("note.grant");
		expect(refTexts(el, "action"), "so it opens the steps it allows").toContain("note.grant");
	});

	it("shows what awaits the reader's decision when the count arrives after the panel opened, with the way to read them", async () => {
		const el = await panel();
		const row = () => el.shadowRoot?.querySelector<HTMLElement>(".awaiting-row");
		expect(row()?.hidden, "the row is hidden before a count arrives").toBe(true);
		el.awaiting = 1;
		el.awaitingRef = { kind: REF_DENOTES.type, target: { domain: "Proposal" } };
		await el.updateComplete;
		expect(row()?.hidden, "the row shows as the count arrives, without another render of the panel").toBe(false);
		expect(row()?.querySelector(targetSelector(SHU_TARGETS["permissions-awaiting"]))?.getAttribute("text")).toBe("read them");
	});

	it("offers the choice of the level the page selects records at, and shows the level its address states, without a host that supplies either", async () => {
		selectAccessLevel(Access.unrestricted);
		const el = await panel();
		const choice = el.shadowRoot?.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["read-level"]));
		if (choice === null || choice === undefined) throw new Error("the panel offers no choice of the level");
		expect(choice.labels[0]?.textContent.trim()).toBe("Show");
		expect([...choice.options].map((option) => option.text)).toEqual(AccessQueryLevelSchema.options.map(levelsChosen));
		expect(choice.value).toBe(Access.unrestricted);
		choice.value = Access.disclosed;
		choice.dispatchEvent(new Event("change"));
		expect(appAccessLevel(), "a choice writes the page's address").toBe(Access.disclosed);
		await el.updateComplete;
		selectAccessLevel(Access.unrestricted);
		await el.updateComplete;
		expect(choice.value, "the panel shows the level the address states, whatever changed it").toBe(Access.unrestricted);
	});

	it("reads what is held at the level the page selects records at, and again as a reader chooses another", async () => {
		selectAccessLevel(Access.unrestricted);
		const reads: unknown[] = [];
		await panel(held, HOLDINGS, reads);
		selectAccessLevel(Access.disclosed);
		await vi.waitFor(() => expect(reads).toMatchObject([{ selection: { accessLevel: Access.unrestricted } }, { selection: { accessLevel: Access.disclosed } }]));
	});

	it("draws the refusal of its read in the panel, rather than only in a console", async () => {
		pageAuthorityFails(new Error("graphQuery: step not registered"));
		const el = await mounted(new ShuPermissions());
		await vi.waitFor(() => expect(refusalsIn(el)).toMatchObject([{ error: expect.stringContaining("graphQuery: step not registered") }]));
	});

	/** The panel of a page taken for `identity`, and the section that leads it. */
	const identityIn = async (identity: TIdentity) => {
		const el = await panel({ ...held, identity });
		const section = el.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.identity));
		if (section === null || section === undefined) throw new Error("the panel doesn't state who the page is taken for");
		return { el, section };
	};
	const VISITOR: TIdentity = { kind: "visitor", reads: [Access.unrestricted], unread: [Access.confidential, Access.disclosed], everyStep: false };

	it("leads with who the page is taken for, what that allows, and the ways to get more access", async () => {
		const { el, section } = await identityIn(VISITOR);
		const allowed = [...section.querySelectorAll("dl > *")].map((said) => said.textContent.trim());
		expect(section.compareDocumentPosition(el.shadowRoot?.querySelector(SHU_TAG.PAGE_KEY) as Node) & Node.DOCUMENT_POSITION_FOLLOWING, "before all else").toBeTruthy();
		expect(section.querySelector("h2")?.textContent.trim()).toBe(PHRASE.visitor.said);
		expect(allowed).toEqual([
			"You can read",
			"unrestricted records",
			"Hidden from you",
			"confidential, disclosed records",
			"You can run",
			"the steps that your permissions below allow",
		]);
		const ways = section.querySelector("details");
		expect([ways?.open, ways?.querySelector("summary")?.textContent.trim()]).toEqual([true, MORE_ACCESS_SAID]);
		expect(ways?.textContent).toContain(PHRASE.askForAccess.said);
		expect(ways?.querySelector(SHU_TAG.PAGE_KEY)?.getAttribute("controller"), "with the key to send").toBe(PAGE);
		expect(ways?.querySelector("button")?.textContent, "and the control that reloads the page").toBe(RELOAD_SAID.client);
		expect(ways?.textContent, "an instance without a sign-in page doesn't name one").not.toContain(PHRASE.signIn.said);
	});

	it("names the person whose passkey proved it, as a way to their record, and offers them no other sign-in", async () => {
		const { section } = await identityIn({ ...VISITOR, kind: "person", person: "did:site:0:ada" });
		expect(section.querySelector("h2")?.textContent.trim()).toBe(PHRASE.person.said);
		expect(section.querySelector(SHU_TAG.REF)?.getAttribute("text")).toBe("did:site:0:ada");
		expect(section.querySelector("details")?.open).toBe(false);
		expect(section.querySelector("details")?.textContent).not.toContain(PHRASE.signIn.said);
	});

	it.each<[string, Partial<TIdentity>]>([
		["an instance that checks nobody", { kind: "unchecked" }],
		["a page that may do everything", { kind: "browserKey", unread: [], everyStep: true }],
	])("offers no way to more access on %s", async (_what, stated) => {
		const { el, section } = await identityIn({ ...VISITOR, ...stated });
		expect(section.querySelector("details")).toBeNull();
		expect(el.shadowRoot?.querySelector(SHU_TAG.PAGE_KEY) === null, "a key is shown where the instance checks it").toBe(stated.kind === "unchecked");
	});

	it("links who the page is taken for to the graph about its key, and each permission to the graph about the delegation that gave it", async () => {
		handle.teardown();
		handle = setupShuTest({ may: () => true });
		const delegation = { persistedAs: CAPABILITY_LABEL, id: "urn:uuid:delegation" };
		const el = await panel({ ...held, identity: { ...VISITOR, kind: "browserKey" }, grantedBy: { [GRANT]: delegation } });
		const permission = () => el.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["permissions-held"]));
		expect(permission()?.tagName, "the delegation's record, where the site doesn't have the graph").toBe(SHU_TAG.REF.toUpperCase());
		declareDelegations();
		el.requestUpdate();
		await el.updateComplete;
		expect(authorityLinks(el.shadowRoot, "key")).toEqual([{ said: AUTHORITY_SAID.key, shown: { scene: BUILT_IN_SCENE.authority, focus: { label: PRINCIPAL_LABEL, id: PAGE } } }]);
		expect(permission()?.textContent.trim()).toBe(GRANT);
		expect(graphOpenedBy(permission() as HTMLAnchorElement).focus).toEqual({ label: CAPABILITY_LABEL, id: delegation.id });
	});
});

describe("what the indicator receives", () => {
	it("counts what the panel lists, by the same categories", async () => {
		const heard: THoldingCounts[] = [];
		const hear = (e: Event) => heard.push((e as CustomEvent<THoldingCounts>).detail);
		document.addEventListener(HOLDINGS_READ, hear);
		await panel();
		document.removeEventListener(HOLDINGS_READ, hear);
		expect(heard.at(-1)?.categories.map(({ total }) => total)).toEqual([25, 2, 0, 0, 0, 1]);
	});
});
