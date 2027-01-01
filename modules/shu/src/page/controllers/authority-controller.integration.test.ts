// @vitest-environment jsdom
/**
 * What the page lacks to call a step, which each control a view locks reads: the first action it lacks of those the step requires.
 */
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { ZCAP_ROOT_PREFIX, ActionSchema, CAPABILITY_LABEL, DELEGATION_PURPOSE, EVERY_ACTION, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, NOTE_LABEL, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { everythingSaid, HOLDER_SAID } from "../../domains/guide.js";
import { WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { hydrate, PAGE_ACTUALITY, SERVED_SETTINGS, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { holdGiven, openPageAuthority } from "../authority/controllers/page-authority-controller.js";
import { outcomeOf } from "../pipelines/call-step.js";
import { callableStep, identityNow, pageLacks, titlesForReader } from "./authority-controller.js";
import { hydrateFromDom } from "./hydration-controller.js";
import { getAvailableSteps, requiredActionOf } from "./registry-controller.js";

const COPY = ActionSchema.parse("Page:copy");
const STEP = { capability: COPY, readsAt: Access.confidential, alsoRequires: [WRITE_FILES_ACTION] };

describe("the title a reader knows a record by", () => {
	let page: TShuTestHandle;
	afterEach(() => page.teardown());

	const given = (controller: string, signer: string, over: string) => ({
		id: `urn:uuid:${signer}`,
		controller,
		parentCapability: `${ZCAP_ROOT_PREFIX}${encodeURIComponent(over)}`,
		invocationTarget: window.location.origin,
		allowedAction: [COPY],
		expires: "2099-01-01T00:00:00Z",
		proof: { proofPurpose: DELEGATION_PURPOSE, verificationMethod: `${signer}#k` },
	});
	const key = (id: string) => ({ label: PRINCIPAL_LABEL, id });

	it("is whose key it is, for the page's own, for the one that signed from this site's root and for the identity the site writes its records under, beside the name the key's record states", async () => {
		page = setupShuTest();
		const { controller } = await openPageAuthority(undefined, []);
		holdGiven(given(controller, "did:key:zInstance", window.location.origin), undefined);
		holdGiven(given(controller, "did:key:zParty", "https://other.example"), undefined);
		const titled = titlesForReader();
		expect(titled(key(controller), controller)).toBe(HOLDER_SAID.browser);
		expect(titled(key(controller), "Harbour")).toBe(`Harbour (${HOLDER_SAID.browser})`);
		expect(titled(key(SERVED_SETTINGS.sitePrincipal), SERVED_SETTINGS.sitePrincipal)).toBe(HOLDER_SAID.instance);
		expect(titled(key("did:key:zInstance"), "did:key:zInstance")).toBe(HOLDER_SAID.instance);
		expect(titled(key("did:key:zParty"), "did:key:zParty"), "a root over another target isn't this instance's").toBe("did:key:zParty");
	});

	it("is whose key it is on a page no instance serves, which has no identity of an instance to name", async () => {
		page = setupShuTest();
		hydrate({ actualityId: PAGE_ACTUALITY });
		hydrateFromDom();
		const { controller } = await openPageAuthority(undefined, []);
		expect([titlesForReader()(key(controller), controller), identityNow()]).toEqual([HOLDER_SAID.browser, undefined]);
	});

	it("has the end of the key beside a name its record states, since whoever writes the record states the name", () => {
		page = setupShuTest();
		const titled = titlesForReader();
		expect(titled(key("did:key:zAbcdef"), HOLDER_SAID.you)).toBe(`${HOLDER_SAID.you} (Abcdef)`);
		expect(titled(key("did:key:zGhijkl"), HOLDER_SAID.you), "two parties of one name are told apart").toBe(`${HOLDER_SAID.you} (Ghijkl)`);
	});

	it("is every action in words for a permission that allows them all, and what any other record states of itself", () => {
		page = setupShuTest();
		const titled = titlesForReader();
		expect(titled({ label: CAPABILITY_LABEL, id: "root" }, EVERY_ACTION)).toBe(everythingSaid);
		const allowed = [COPY, "Page:list", "Page:file", readAction(Access.confidential)];
		expect(titled({ label: CAPABILITY_LABEL, id: "d" }, allowed), "a list by what leads, and the count of the rest").toBe(`${readAction(Access.confidential)}, ${COPY} +2`);
		expect([titled({ label: CAPABILITY_LABEL, id: "d" }, COPY), titled({ label: NOTE_LABEL, id: "n" }, EVERY_ACTION)]).toEqual([COPY, EVERY_ACTION]);
	});
});

describe("what the page lacks to call a step", () => {
	let page: TShuTestHandle;
	afterEach(() => page.teardown());

	it("is the first action it lacks of all the step requires, so a control is locked where the gate would refuse its call", () => {
		const held = new Set<string>();
		page = setupShuTest({ may: (action) => held.has(action) });
		for (const action of [COPY, readAction(Access.confidential), WRITE_FILES_ACTION]) {
			expect(pageLacks(STEP)).toBe(action);
			held.add(action);
		}
		expect(pageLacks(STEP)).toBeUndefined();
	});

	it("is what every reading of a step the page may call states, as an embedding page gives the page a delegation and as the page loses one", async () => {
		page = setupShuTest();
		const copy = { ...stepNames("Page", "copy"), pattern: "copy permit" };
		declareRegistry(stepsShown([copy]));
		const action = ActionSchema.parse(requiredActionOf(copy.method));
		const readings = async () => {
			const [definition, ...others] = await getAvailableSteps();
			return {
				lacks: pageLacks({ capability: action }),
				called: (await outcomeOf(() => callableStep(copy.method))).ok,
				listed: definition?.method === copy.method && others.length === 0,
			};
		};
		const { controller } = await openPageAuthority(undefined, []);
		expect(await readings()).toEqual({ lacks: action, called: false, listed: false });
		holdGiven(
			{
				id: "urn:uuid:given",
				controller,
				parentCapability: `${ZCAP_ROOT_PREFIX}page`,
				invocationTarget: window.location.origin,
				allowedAction: [action],
				expires: "2099-01-01T00:00:00Z",
			},
			undefined,
		);
		expect(await readings()).toEqual({ lacks: undefined, called: true, listed: true });
	});
});
