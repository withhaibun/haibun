// @vitest-environment jsdom
/** The link to the graph of permissions, in each place that shows it: what the graph it opens is about, and where the page doesn't offer it. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "lit";
import { ActionSchema, CAPABILITY_LABEL, EVERY_ACTION, readAction } from "@haibun/core/lib/domains/actions.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { Access, NOTE_LABEL, principalAddress } from "@haibun/core/lib/domains/resources.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { refusal as gateRefusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { AUTHORITY_SAID, type TAuthorityPlace } from "../../domains/guide.js";
import { authorityLinks, declareDelegations } from "../../test/authority-fixture.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { carryAnActuality, hydrate, mounted, PAGE_ACTUALITY, servedWith, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { hydrateFromDom } from "../controllers/hydration-controller.js";
import type { TDeploymentSettings } from "../../domains/hydration.js";
import { GRAPH_ABOUT } from "../domains/route.js";
import { authorityLinkTpl, readersLinkTpl } from "./authority-link.js";
import { holderTpl } from "./held.js";
import "./shu-refusal.js";
import type { ShuRefusal } from "./shu-refusal.js";
import { SHU_TAG } from "../../domains/elements.js";

const DELEGATION = { persistedAs: CAPABILITY_LABEL, id: "urn:uuid:delegation" };
const KEY = "did:key:zOwner";
const NOTE = { persistedAs: NOTE_LABEL, id: "urn:uuid:note" };
const [READS_PRIVATE, READS_PUBLIC] = [readAction(Access.confidential), readAction(Access.unrestricted)];
const scene = BUILT_IN_SCENE.authority;

let handle: TShuTestHandle;
/** Starts a page that holds the actions `held`. */
const start = (held: readonly string[]): void => {
	handle = setupShuTest({ may: (action) => held.includes(action) });
	declareDelegations();
};
beforeEach(() => start([READS_PRIVATE, READS_PUBLIC]));
afterEach(() => handle.teardown());

/** What `template` draws. */
const drawn = (template: unknown): HTMLElement => {
	const at = document.createElement("div");
	render(template, at);
	return at;
};
const deployed = (settings: Partial<TDeploymentSettings>): void => {
	hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith(settings) });
	hydrateFromDom();
};

describe("the link to the graph of permissions", () => {
	it.each<[TAuthorityPlace, typeof DELEGATION, object]>([
		["key", principalAddress(KEY), {}],
		["delegation", DELEGATION, {}],
		["turn", principalAddress(KEY), {}],
		["delegator", principalAddress(KEY), {}],
		["record", NOTE, { about: GRAPH_ABOUT.readers }],
	])("opens the authority scene about what the place %s shows, in the guide's words for it", (place, record, about) => {
		expect(authorityLinks(drawn(authorityLinkTpl(place, record)), place)).toEqual([
			{ said: AUTHORITY_SAID[place], shown: { scene, focus: { label: record.persistedAs, id: record.id }, ...about } },
		]);
	});

	it("isn't offered where the site's types don't state the scene", () => {
		declareSpec({ types: [NOTE_LABEL] });
		expect(authorityLinkTpl("delegation", DELEGATION)).toBeUndefined();
	});

	it("isn't offered to a page that may not read a delegation, whose graph would show none", () => {
		handle.teardown();
		start([READS_PUBLIC]);
		expect(authorityLinkTpl("delegation", DELEGATION)).toBeUndefined();
	});
});

describe("who may read a record", () => {
	it("is linked where a delegation decides it", () => {
		deployed({ verifiesDelegations: true, allowedWithoutDelegation: [READS_PUBLIC] });
		expect(authorityLinks(drawn(readersLinkTpl(NOTE, Access.confidential)), "record")).toHaveLength(1);
	});

	it.each<[string, Partial<TDeploymentSettings>]>([
		["allows the read of it without a delegation", { verifiesDelegations: true, allowedWithoutDelegation: [READS_PUBLIC] }],
		["verifies no delegation", { verifiesDelegations: false }],
	])("isn't linked where the instance %s", (_what, settings) => {
		deployed(settings);
		expect(readersLinkTpl(NOTE, Access.unrestricted)).toBeUndefined();
	});

	it("isn't linked on a page that carries its records, as a saved report does, since no instance decides its reads", () => {
		carryAnActuality();
		expect(readersLinkTpl(NOTE, Access.confidential)).toBeUndefined();
	});
});

describe("the places that state who holds an action", () => {
	const DRAIN = ActionSchema.parse("Pool:drain");

	it("link the delegation of an action the page holds, and the key that could give one it doesn't hold", () => {
		const [about] = authorityLinks(drawn(holderTpl(DRAIN, { holds: true, delegation: DELEGATION })), "delegation");
		expect(about?.shown.focus?.id).toBe(DELEGATION.id);
		const [gives] = authorityLinks(drawn(holderTpl(DRAIN, { holds: false, delegator: KEY })), "delegator");
		expect(gives?.shown.focus?.id).toBe(KEY);
		expect(authorityLinks(drawn(holderTpl(DRAIN, { holds: false })), "delegator"), "a page whose delegations state no such key").toEqual([]);
	});

	it("link from a refusal to what the key that could give the permission holds, and to none where the refusal states no key", async () => {
		const step = stepMethodName("Pool", "drain");
		const refused = async (restsOn?: Parameters<typeof gateRefusal>[2]["restsOn"]) => {
			const refusal = gateRefusal(step, DRAIN, { delegate: "did:key:zSwimmer", ...(restsOn === undefined ? {} : { restsOn }) });
			return authorityLinks((await mounted(document.createElement(SHU_TAG.REFUSAL) as ShuRefusal, { refusal })).shadowRoot, "delegator").map(({ shown }) => shown.focus?.id);
		};
		expect(await refused({ delegators: [{ key: KEY, allowedAction: [ActionSchema.parse(EVERY_ACTION)] }] })).toEqual([KEY]);
		expect(await refused()).toEqual([]);
	});
});
