// @vitest-environment jsdom
// A view's session of a text, over the page's own calls, its event stream and its device: what another page sends is shown once the stream announces it.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { DRAFT_SOURCE } from "@haibun/core/lib/domains/text-draft.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { aControllerHost } from "../../components/controller-host.test-fake.js";
import { movedPageClock, newPage, type TManualClock, type TShuTestHandle } from "../../../test/setup.js";
import type { TEvent } from "../../ports.js";
import { draftText } from "../derivations/draft-state.js";
import { DRAFT_STATUS, type TDraftedText } from "../domains/draft-session.js";
import { DraftInstance, typedElsewhere } from "../draft-instance.test-fake.js";
import { DraftController, notATextRefusal } from "./draft-controller.js";

const [ADA, BEN] = ["did:example:ada", "did:example:ben"];

describe("a view's session of a text", () => {
	let handle: TShuTestHandle;
	let time: TManualClock;
	let instance: DraftInstance;
	let text: TDraftedText;

	beforeEach(async () => {
		newPage();
		time = movedPageClock();
		instance = new DraftInstance();
		text = await instance.note("The cat sat.", Access.private);
		handle = instance.pageOf(ADA);
	});
	afterEach(() => handle.teardown());

	it("shows the text, and what another page sends once the stream announces it", async () => {
		const host = aControllerHost();
		const draft = new DraftController(host);
		const session = draft.open(text);
		await session.heard([]);
		const shown = () => draftText(session.document.get()).toString();
		expect(session.view.get()).toMatchObject({ status: DRAFT_STATUS.following, refusal: undefined, held: true });
		expect(shown()).toBe("The cat sat.");
		expect(draft.edits(text)).toBe(true);

		draftText(session.document.get()).insert(4, "black ");
		await time.idle();
		await typedElsewhere(instance, text, BEN, "Look: ");

		const updates = await instance.records(TEXT_DRAFT_UPDATE_LABEL);
		expect(updates).toHaveLength(2);
		const quads = updates.map(({ id }) => ({
			accessLevel: Access.private,
			namedGraph: TEXT_DRAFT_UPDATE_LABEL,
			subject: String(id),
			predicate: DRAFT_SOURCE,
			object: text.body,
			timestamp: 1,
		}));
		handle.emit(quadObservation("0.1", 1, quads) as unknown as TEvent);
		await time.idle();
		expect(shown()).toBe("Look: The black cat sat.");
		expect(session.view.get().writers).toEqual([ADA, BEN]);

		host.disconnect();
		expect(draft.session, "a view that leaves the page ends its session").toBeUndefined();
	});

	it("refuses a field that holds no text", () => {
		const field = { ...text, field: "wasAttributedTo" };
		expect(() => new DraftController(aControllerHost()).open(field)).toThrow(notATextRefusal(field));
	});
});
