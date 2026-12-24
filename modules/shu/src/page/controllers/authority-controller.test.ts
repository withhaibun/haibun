// @vitest-environment jsdom
/**
 * What the page lacks to call a step, which each control a view locks reads: the first action it lacks of those the step requires.
 */
import { afterEach, describe, expect, it } from "vitest";
import { ActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { pageLacks } from "./authority-controller.js";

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
});
