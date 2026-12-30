// @vitest-environment jsdom
/**
 * What the page lacks to call a step, which each control a view locks reads: the first action it lacks of those the step requires.
 */
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { ZCAP_ROOT_PREFIX, ActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { holdGiven, openPageAuthority } from "../authority/controllers/page-authority-controller.js";
import { outcomeOf } from "../pipelines/call-step.js";
import { callableStep, pageLacks } from "./authority-controller.js";
import { getAvailableSteps, requiredActionOf } from "./registry-controller.js";

const COPY = ActionSchema.parse("Permits:copy");
const STEP = { capability: COPY, readsAt: Access.private, alsoRequires: [WRITE_FILES_ACTION] };

describe("what the page lacks to call a step", () => {
	let page: TShuTestHandle;
	afterEach(() => page.teardown());

	it("is the first action it lacks of all the step requires, so a control is locked where the gate would refuse its call", () => {
		const held = new Set<string>();
		page = setupShuTest({ may: (action) => held.has(action) });
		for (const action of [COPY, readAction(Access.private), WRITE_FILES_ACTION]) {
			expect(pageLacks(STEP)).toBe(action);
			held.add(action);
		}
		expect(pageLacks(STEP)).toBeUndefined();
	});

	it("is what every reading of a step the page may call states, as an embedding page gives the page a delegation and as the page loses one", async () => {
		page = setupShuTest();
		const copy = { ...stepNames("Permits", "copy"), pattern: "copy permit" };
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
