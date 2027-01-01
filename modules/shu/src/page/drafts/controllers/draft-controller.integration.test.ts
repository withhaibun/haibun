// @vitest-environment jsdom
// A view's session of a text, over the page's own calls, its event stream and its device: what another page sends is shown once the stream announces it.
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { DRAFT_SOURCE } from "@haibun/core/lib/domains/text-draft.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { aControllerHost } from "../../components/controller-host.test-fake.js";
import { movedPageClock, newPage, type TManualClock, type TShuTestHandle } from "../../../test/setup.js";
import { openPageAuthority, pageWriter } from "../../authority/controllers/page-authority-controller.js";
import type { TEvent } from "../../ports.js";
import { draftText } from "../derivations/draft-state.js";
import { DRAFT_STATUS, type TDraftedText } from "../domains/draft-session.js";
import { DraftInstance, typedElsewhere } from "../draft-instance.test-fake.js";
import { otherWriterRefusal, type DraftSession } from "../pipelines/draft-session.js";
import { DraftController, notATextRefusal } from "./draft-controller.js";

const [ADA, BEN] = ["did:example:ada", "did:example:ben"];

describe("a view's session of a text", () => {
	let handle: TShuTestHandle;
	let time: TManualClock;
	let instance: DraftInstance;
	let text: TDraftedText;

	beforeEach(async () => {
		newPage();
		// Each case is a device of its own.
		vi.stubGlobal("indexedDB", new IDBFactory());
		time = movedPageClock();
		instance = new DraftInstance();
		text = await instance.note("The cat sat.", Access.confidential);
		handle = instance.pageOf(ADA);
	});
	afterEach(() => {
		handle.teardown();
		vi.unstubAllGlobals();
	});

	/** Closes the page, and opens one that `person` paired in the same browser. */
	const pageOf = (person: Parameters<DraftInstance["pageOf"]>[0]) => {
		handle.teardown();
		newPage();
		time = movedPageClock();
		handle = instance.pageOf(person);
	};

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
			accessLevel: Access.confidential,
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

	it("shows the words a person typed without the instance where they close the editor and open it again", async () => {
		const draft = new DraftController(aControllerHost());
		const typed = draft.open(text);
		await typed.heard([]);
		instance.offline.add(ADA);
		draftText(typed.document.get()).insert(0, "Offline. ");
		draft.close();
		const again = draft.open(text);
		await vi.waitFor(() => expect(draftText(again.document.get()).toString()).toBe("Offline. The cat sat."));
		draft.close();
	});

	it("neither shows nor sends the words that another person typed in this browser, and gives them to that person", async () => {
		const [draft, shown] = [new DraftController(aControllerHost()), (session: DraftSession) => draftText(session.document.get()).toString()];
		const ada = draft.open(text);
		await ada.heard([]);
		instance.offline.add(ADA);
		draftText(ada.document.get()).insert(0, "Offline. ");
		draft.close();
		await ada.heard([]);
		instance.offline.delete(ADA);
		pageOf(BEN);
		const ben = draft.open(text);
		await ben.heard([]);
		await time.idle();
		expect(shown(ben)).toBe("The cat sat.");
		expect(ben.view.get()).toMatchObject({ unsent: false, othersWait: true });
		expect(await instance.records(TEXT_DRAFT_UPDATE_LABEL)).toEqual([]);
		draft.close();
		pageOf(ADA);
		const again = draft.open(text);
		await vi.waitFor(() => expect(shown(again)).toBe("Offline. The cat sat."));
		expect(again.view.get().othersWait).toBe(false);
		draft.close();
	});

	it("sends no words of a person once another pairs the open page, states it, and sends them once the first pairs it again", async () => {
		pageOf(pageWriter);
		const pairedBy = (person: string) => {
			const id = `urn:uuid:${person}`;
			return openPageAuthority(() => Promise.resolve({ delegations: [{ id }], records: { [id]: { persistedAs: "Capability", accessLevel: Access.confidential, person } } }), []);
		};
		await pairedBy(ADA);
		const draft = new DraftController(aControllerHost());
		const session = draft.open(text);
		await session.heard([]);
		draftText(session.document.get()).insert(0, "Ada's. ");
		await pairedBy(BEN);
		await time.idle();
		const written = () => Promise.all([TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL].map((label) => instance.records(label)));
		expect(await written()).toEqual([[], []]);
		const stopped = { status: DRAFT_STATUS.stopped, held: false, unsent: true, refusal: { error: otherWriterRefusal(ADA, BEN) } };
		expect(session.view.get()).toMatchObject(stopped);
		expect(await session.save(), "a save is a write too").toBe(false);
		expect(session.view.get()).toMatchObject(stopped);
		expect([await written(), await instance.textOf(text)]).toEqual([[[], []], "The cat sat."]);

		const ben = new DraftController(aControllerHost());
		const other = ben.open(text);
		await other.heard([]);
		expect(other.view.get()).toMatchObject({ unsent: false, held: true });
		draft.close();
		ben.close();
		const third = ben.open(text);
		await third.heard([]);
		expect(third.view.get(), "the device keeps the words as their writer's").toMatchObject({ unsent: false, othersWait: true });
		ben.close();

		await pairedBy(ADA);
		const again = draft.open(text);
		await again.heard([]);
		await time.idle();
		expect((await written()).map((records) => records.length)).toEqual([1, 1]);
		expect(draftText(again.document.get()).toString()).toBe("Ada's. The cat sat.");
		expect(again.view.get()).toMatchObject({ status: DRAFT_STATUS.following, unsent: false, writers: [ADA] });
		draft.close();
	});

	it("goes on with an open draft where the person that typed in it pairs the page again", async () => {
		let person = ADA;
		pageOf(() => Promise.resolve(person));
		const draft = new DraftController(aControllerHost());
		const session = draft.open(text);
		await session.heard([]);
		draftText(session.document.get()).insert(0, "Ada's. ");
		person = BEN;
		await time.idle();
		expect(session.view.get().status).toBe(DRAFT_STATUS.stopped);
		person = ADA;
		await session.again();
		expect(session.view.get()).toMatchObject({ status: DRAFT_STATUS.following, held: true, unsent: false, refusal: undefined });
		draft.close();
	});

	it("adds the words a person typed without the instance to the draft of a text that was restricted meanwhile, and none to one that was opened", async () => {
		const [note, draft] = [await instance.note("The dog ran.", Access.unrestricted), new DraftController(aControllerHost())];
		const shown = (session: DraftSession) => draftText(session.document.get()).toString();
		const typed = draft.open(note);
		await typed.heard([]);
		instance.offline.add(ADA);
		draftText(typed.document.get()).insert(0, "Offline. ");
		await instance.write(note, { accessLevel: Access.confidential });
		instance.offline.delete(ADA);
		const restricted = draft.open({ ...note, accessLevel: Access.confidential });
		await vi.waitFor(() => expect(shown(restricted)).toBe("Offline. The dog ran."));
		await time.idle();
		expect((await instance.records(TEXT_DRAFT_UPDATE_LABEL)).map(({ accessLevel }) => accessLevel)).toEqual([Access.confidential]);

		instance.offline.add(ADA);
		draftText(restricted.document.get()).insert(0, "Confidential. ");
		await instance.write(note, { accessLevel: Access.unrestricted });
		instance.offline.delete(ADA);
		const opened = draft.open(note);
		await opened.heard([]);
		await time.idle();
		expect(shown(opened)).toBe("The dog ran.");
		draft.close();
	});

	it("refuses a field that holds no text", () => {
		const field = { ...text, field: "wasAttributedTo" };
		expect(() => new DraftController(aControllerHost()).open(field)).toThrow(notATextRefusal(field));
	});
});
