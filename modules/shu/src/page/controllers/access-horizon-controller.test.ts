// @vitest-environment jsdom
/** From when the instance holds the accesses of its records, where the page's window of accesses begins before that. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildConcernCatalog, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { FIRST_ACCESS } from "@haibun/core/lib/records/domains/access-ring.js";
import { WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { arriveAt, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { aControllerHost } from "../components/controller-host.test-fake.js";
import { AccessHorizonController } from "./access-horizon-controller.js";
import { selectWindow } from "./page-window-controller.js";

const QUERY_STEP = { ...stepNames("GraphStepper", "graphQuery"), pattern: "graph query {query}" };
const FIRST = "2026-12-15T12:00:00.000Z";
const ENDS = "2026-12-15T14:00:00.000Z";

describe("the access horizon", () => {
	let handle: TShuTestHandle;
	let held: string[];
	let asked: unknown[];
	beforeEach(() => {
		arriveAt("");
		held = [FIRST];
		asked = [];
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown([QUERY_STEP], {}, buildConcernCatalog({}, []));
				asked.push(params.query);
				const vertices = held.map((generatedAtTime) => ({ "@type": FIRST_ACCESS.label, id: generatedAtTime, generatedAtTime, accessLevel: Access.confidential }));
				return { vertices, ...counted(vertices.length) };
			},
		});
	});
	afterEach(() => handle.teardown());
	const horizon = () => new AccessHorizonController(aControllerHost()).settled();

	it("reads nothing where the page's window places records by when they were written", async () => {
		selectWindow({ at: ENDS, span: "4h" });
		expect([await horizon(), asked]).toEqual([null, []]);
	});

	it("is the first access the instance holds, where the window begins before it, and none where the window begins later", async () => {
		selectWindow({ at: ENDS, span: "4h", by: WINDOW_BY.read });
		expect(await horizon()).toEqual({ since: FIRST });
		expect(asked).toMatchObject([FIRST_ACCESS]);
		selectWindow({ span: "1h" });
		expect(await horizon()).toBeNull();
	});

	it("is stated without a time where the instance holds no access", async () => {
		held = [];
		selectWindow({ span: "1h", by: WINDOW_BY.accessed });
		expect(await horizon()).toEqual({ since: undefined });
	});
});
