// @vitest-environment jsdom
/**
 * A page shows results read at one moment. A batch of what actuality recorded that changes the type the index reads marks those
 * results as behind, whatever recorded it; an event that doesn't change a record doesn't.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { ShuActionsBar } from "./shu-actions-bar.js";
import { SHU_EVENT } from "../../domains/elements.js";
import { viewQuery } from "../controllers/view-query-controller.js";
import { HASH_WRITE } from "../controllers/hash-controller.js";
import { persistedTypeDefinition, serveThePage, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { CHAT_STEP, chatDispatch } from "../ask/components/chat-pane.test-fake.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { Access } from "@haibun/core/lib/domains/resources.js";

const TYPE = "Email";
const A_TYPE = chatDispatch(
	(step) => {
		throw new Error(`unexpected ${step}`);
	},
	{ steps: [CHAT_STEP.ask], concerns: buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(TYPE, { declared: true })], resolveOrigin), []) },
);

/** A quad actuality recorded in `namedGraph`, as the stream carries it. */
const recorded = (namedGraph: string) =>
	quadObservation(`q-${namedGraph}`, 1000, [{ accessLevel: Access.private, subject: "s", predicate: "name", object: "v", namedGraph, timestamp: 1000 }]);

const aFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe("the actions bar marks the results behind", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest({ dispatch: A_TYPE });
		serveThePage();
		document.body.innerHTML = "";
	});
	afterEach(() => {
		document.body.innerHTML = "";
		handle.teardown();
	});

	it("where a batch changes a record of the type the index reads, and not for an event that doesn't change a record", async () => {
		viewQuery.set({ label: TYPE }, HASH_WRITE.replacement);
		const bar = document.body.appendChild(new ShuActionsBar());
		await bar.updateComplete;
		let marked = 0;
		document.addEventListener(SHU_EVENT.SYNC_AVAILABLE, () => marked++);
		handle.eventStream.emit({ id: "said", timestamp: 1, kind: "log", level: "info", message: "indexed" });
		await aFrame();
		expect(marked, "a log line").toBe(0);
		handle.eventStream.emit(recorded(TYPE));
		await aFrame();
		expect(marked, "a record of the type").toBe(1);
	});
});
