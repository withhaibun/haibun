/**
 * A page's session of a text several people edit (collab-crdt.md), over core's store: two pages that type at once hold one text, a page that doesn't
 * reach the instance sends its words later, a save writes the text with its revision and removes the drafts whose words it holds, and a refused page keeps its words.
 */
import { describe, expect, it } from "vitest";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { base64url } from "@haibun/core/lib/domains/base64.js";
import { draftClientOf } from "@haibun/core/lib/domains/draft-change.js";
import { TEXT_DRAFT_UPDATE_CHANGES } from "@haibun/core/lib/domains/text-draft.js";
import { CLASHING_NONCES, statedChange, updateWriting } from "@haibun/core/lib/test/draft-changes.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { manualClock } from "../../../test/setup.js";
import { DraftInstance, KeptInMemory, namesOf } from "../draft-instance.test-fake.js";
import { draftText } from "../derivations/draft-state.js";
import { DRAFT_STATUS, type TDraftedText } from "../domains/draft-session.js";
import { DraftRecords, type TForksText } from "./draft-records.js";
import { DraftSession, MOST_CHANGES, otherWriterRefusal, SENT_CHANGES } from "./draft-session.js";

const [ADA, BEN] = ["did:example:ada", "did:example:ben"];

let pages = 0;
/** A page that edits `text` as `principal`, on a device that keeps its words in `kept`. */
class Page {
	readonly time = manualClock(0);
	readonly session: DraftSession;

	constructor(
		instance: DraftInstance,
		text: TDraftedText,
		principal: string,
		kept = new KeptInMemory(),
		calls = instance.callsOf(principal),
		writer = () => Promise.resolve(principal),
		forks?: TForksText,
	) {
		this.session = new DraftSession({
			records: new DraftRecords(calls, text, forks),
			kept: kept.session(principal),
			writer,
			clock: this.time.clock,
			newName: namesOf(`page${++pages}`),
		});
	}

	get text(): string {
		return draftText(this.session.document.get()).toString();
	}

	get view() {
		return this.session.view.get();
	}

	/** Types `words` after `after`, or at the start of the text. */
	type(words: string, after = ""): void {
		draftText(this.session.document.get()).insert(this.text.indexOf(after) + after.length, words);
	}

	typeAt(place: number, words: string): void {
		draftText(this.session.document.get()).insert(place, words);
	}

	/** Deletes the first `words` of the text. */
	delete(words: string): void {
		draftText(this.session.document.get()).delete(this.text.indexOf(words), words.length);
	}

	/** Types `words`, pauses until the page has sent them, and waits for its calls. */
	async send(words: string, after?: string): Promise<void> {
		this.type(words, after);
		await this.pause();
	}

	async pause(): Promise<void> {
		await this.time.turn();
		await this.session.heard([]);
	}
}

/** An instance that holds one Note with the text `body`, at `accessLevel`. */
const noteOf = async (body: string, accessLevel: AccessLevel = Access.confidential) => {
	const instance = new DraftInstance();
	return { instance, text: await instance.note(body, accessLevel) };
};

/** Two pages that each opened the draft of `text`. */
const pagesOf = async (instance: DraftInstance, text: TDraftedText) => {
	const [ada, ben] = [new Page(instance, text, ADA), new Page(instance, text, BEN)];
	await ada.session.open();
	await ben.session.open();
	return { ada, ben };
};

describe("a page's session of a draft", () => {
	it("holds what two people type at the same time, and names both as its writers", async () => {
		const { instance, text } = await noteOf("The cat sat.");
		const { ada, ben } = await pagesOf(instance, text);
		expect(await instance.records(TEXT_DRAFT_LABEL), "a page that only opens the editor writes nothing").toEqual([]);
		ada.type("black ", "The ");
		ben.type(" down", "sat");
		await ada.pause();
		await ben.pause();
		await ada.session.again();
		await ben.session.again();
		expect([ada.text, ben.text]).toEqual(["The black cat sat down.", "The black cat sat down."]);
		expect(await instance.records(TEXT_DRAFT_LABEL), "each page started a draft before it heard of the other's").toHaveLength(2);
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, writers: [ADA, BEN], unsent: false, unsaved: true });
		expect(await instance.textOf(text), "nobody saved the text").toBe("The cat sat.");
	});

	it("reads an update it heard of alone, and leaves out one of a draft at another level", async () => {
		const { instance, text } = await noteOf("Text", Access.unrestricted);
		const { ada, ben } = await pagesOf(instance, text);
		const apart = new Page(instance, { ...text, accessLevel: Access.confidential }, ADA);
		await apart.session.open();
		await ada.send("A ");
		await ben.session.again();
		await ada.send("more ", "A ");
		await apart.send("Confidential ");
		const ids = (await instance.records(TEXT_DRAFT_UPDATE_LABEL)).map(({ id }) => String(id));
		expect(ids).toHaveLength(3);
		await ben.session.heard(ids);
		expect([ben.text, apart.text]).toEqual(["A more Text", "Confidential Text"]);
	});

	it("saves the merged text once, with its earlier text kept, and removes the draft whose words the text holds", async () => {
		const { instance, text } = await noteOf("The cat sat.");
		const { ada, ben } = await pagesOf(instance, text);
		await ada.send("black ", "The ");
		await ben.send(" down", "sat");
		expect(await ben.session.save()).toBe(true);
		expect(await instance.textOf(text)).toBe("The black cat sat down.");
		expect([await instance.records(TEXT_DRAFT_LABEL), await instance.records(TEXT_DRAFT_UPDATE_LABEL)]).toEqual([[], []]);
		expect((await instance.revisions()).map(({ fields }) => JSON.parse(String(fields)).content).filter((content) => content !== undefined)).toEqual(["The cat sat."]);
		expect(ben.view).toMatchObject({ unsaved: false, unsent: false });
		// Another page still types on the text before the save, and its words are added to the saved text.
		await ada.send("fat ", "black ");
		await ben.session.again();
		expect([ada.text, ben.text]).toEqual(["The black fat cat sat down.", "The black fat cat sat down."]);
	});

	it("forks a text whose record was sent: the new record is made of the draft's words, the record keeps its text, and the draft is removed", async () => {
		const { instance, text } = await noteOf("The cat sat.");
		const forked: string[] = [];
		const ada = new Page(instance, text, ADA, undefined, undefined, undefined, (made) => Promise.resolve(void forked.push(made)));
		await ada.session.open();
		await ada.send("black ", "The ");
		expect(await ada.session.fork()).toBe(true);
		expect(forked).toEqual(["The black cat sat."]);
		expect(await instance.textOf(text), "the record stays as it was sent").toBe("The cat sat.");
		expect([await instance.records(TEXT_DRAFT_LABEL), await instance.records(TEXT_DRAFT_UPDATE_LABEL)]).toEqual([[], []]);
		expect(ada.text, "the editor shows the record's text again").toBe("The cat sat.");
		expect(ada.view).toMatchObject({ unsaved: false, unsent: false });
		await ada.pause();
		await ada.session.again();
		expect([await instance.records(TEXT_DRAFT_LABEL), ada.text], "the page sends none of the forked words again").toEqual([[], "The cat sat."]);
	});

	it("makes no fork of a text whose record is changed in place, and keeps the draft", async () => {
		const { instance, text } = await noteOf("The cat sat.");
		const { ada } = await pagesOf(instance, text);
		await ada.send("black ", "The ");
		expect(await ada.session.fork()).toBe(false);
		expect(ada.view.refusal).toBeDefined();
		expect(await instance.records(TEXT_DRAFT_LABEL)).toHaveLength(1);
	});

	it("adds the words another page sends between a save's read of the draft and its write of the text, and removes no draft that holds them", async () => {
		const { instance, text } = await noteOf("The cat sat.");
		const { ada, ben } = await pagesOf(instance, text);
		await ada.send("black ", "The ");
		await ben.session.again();
		ben.type(" down", "sat");
		instance.beforeWrite = async (label) => {
			if (label !== text.record.label) return;
			instance.beforeWrite = () => Promise.resolve();
			await ben.pause();
		};
		expect(await ada.session.save()).toBe(true);
		expect(await instance.textOf(text)).toBe("The black cat sat.");
		await ben.session.again();
		expect([ada.text, ben.text]).toEqual(["The black cat sat down.", "The black cat sat down."]);
		expect(await instance.records(TEXT_DRAFT_LABEL)).toHaveLength(1);
		expect(await ben.session.save()).toBe(true);
		expect(await instance.textOf(text)).toBe("The black cat sat down.");
		expect([await instance.records(TEXT_DRAFT_LABEL), await instance.records(TEXT_DRAFT_UPDATE_LABEL)]).toEqual([[], []]);
	});

	it("edits one text where two pages each start a draft of it, and where a draft is restricted to the level of another", async () => {
		const { instance, text } = await noteOf("Text", Access.unrestricted);
		const { ada, ben } = await pagesOf(instance, text);
		const apart = new Page(instance, { ...text, accessLevel: Access.confidential }, ADA);
		await apart.session.open();
		instance.beforeWrite = async (label) => {
			if (label !== TEXT_DRAFT_LABEL) return;
			instance.beforeWrite = () => Promise.resolve();
			await ben.send("Ben ");
		};
		await ada.send(" by Ada", "Text");
		await ada.session.again();
		await ben.session.again();
		expect(await instance.records(TEXT_DRAFT_LABEL)).toHaveLength(2);
		expect([ada.text, ben.text]).toEqual(["Ben Text by Ada", "Ben Text by Ada"]);
		await apart.send("confidential ");
		await instance.write(text, { accessLevel: Access.confidential });
		await apart.session.again();
		expect([...apart.text.matchAll(/Ben |confidential |Text by Ada/g)]).toHaveLength(3);
		expect(await apart.session.save()).toBe(true);
		expect(await instance.records(TEXT_DRAFT_LABEL)).toEqual([]);
	});

	it("writes nothing for a save of a text that nobody changed", async () => {
		const { instance, text } = await noteOf("Text");
		const { ada } = await pagesOf(instance, text);
		expect(await ada.session.save()).toBe(true);
		expect([await instance.records(TEXT_DRAFT_LABEL), await instance.revisions()]).toEqual([[], []]);
	});

	it("adds the change of a step's own write to the draft, where it writes between two people's words", async () => {
		const { instance, text } = await noteOf("one two three");
		const { ada, ben } = await pagesOf(instance, text);
		await ada.send("A ");
		await instance.write(text, { body: "one 2 three" });
		await ben.send(" B", "three");
		await ada.session.again();
		expect([ada.text, ben.text]).toEqual(["A one 2 three B", "A one 2 three B"]);
	});

	it("reads the text again and saves, where another write replaces it between the page's read and its save", async () => {
		const { instance, text } = await noteOf("one two three");
		const { ada } = await pagesOf(instance, text);
		await ada.send("A ");
		let writes = 0;
		instance.beforeWrite = async (label) => {
			if (label === text.record.label && writes++ === 0) await instance.write(text, { body: "one 2 three" });
		};
		expect(await ada.session.save()).toBe(true);
		expect(await instance.textOf(text), "neither the step's write nor the person's words are lost").toBe("A one 2 three");
	});

	it("keeps what a person types without the instance, and a page that opens later sends it", async () => {
		const { instance, text } = await noteOf("Text");
		const kept = new KeptInMemory();
		const ada = new Page(instance, text, ADA, kept);
		await ada.session.open();
		await ada.send("sent ");
		instance.offline.add(ADA);
		await ada.send("offline ", "sent ");
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.unreachable, unsent: true });
		kept.fail();
		const reloaded = new Page(instance, text, ADA, kept);
		await reloaded.session.open();
		expect(reloaded.text, "a page that opens without the instance shows the words the device kept").toBe("sent offline Text");
		reloaded.type("more ", "offline ");
		const ben = new Page(instance, text, BEN);
		await ben.session.open();
		await ben.send(" by Ben", "Text");
		instance.offline.delete(ADA);
		await reloaded.session.again();
		await ben.session.again();
		expect([reloaded.text, ben.text]).toEqual(["sent offline more Text by Ben", "sent offline more Text by Ben"]);
		expect(reloaded.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false });
		kept.fail();
		expect((await kept.session(ADA).takeLeft()).words, "the device keeps nothing once the instance holds the words").toEqual([]);
	});

	it("leaves the words of its writer on the device where the page writes as another person once it has read the text", async () => {
		const { instance, text } = await noteOf("Text");
		const kept = new KeptInMemory();
		const ada = new Page(instance, text, ADA, kept);
		await ada.session.open();
		instance.offline.add(ADA);
		ada.type("hers ");
		await ada.pause();
		kept.fail();
		instance.offline.delete(ADA);
		let writer = ADA;
		const calls = instance.callsOf(ADA);
		const record: typeof calls.record = async (name) => {
			writer = BEN;
			return await calls.record(name);
		};
		const paired = new Page(instance, text, ADA, kept, { ...calls, record }, () => Promise.resolve(writer));
		await paired.session.open();
		expect(paired.text).toBe("Text");
		expect(paired.view).toMatchObject({ status: DRAFT_STATUS.stopped, refusal: { error: otherWriterRefusal(ADA, BEN) } });
		expect(await reopened(instance, text, kept), "her next session of the text").toBe("hers Text");
	});

	it("lets a person type only once the words left on the device are in the text", async () => {
		const { instance, text } = await noteOf("Text");
		const page = new Page(instance, text, ADA, new KeptInMemory());
		const states: { read: boolean; held: boolean }[] = [];
		page.session.view.subscribe(() => states.push({ read: page.text === "Text", held: page.view.held }));
		await page.session.open();
		expect(states[0], "the page has read the text, and hasn't taken the words").toEqual({ read: true, held: false });
		expect(page.view.held).toBe(true);
	});

	/** Ada's page of `text`, whose first send of an update reaches the instance and whose reply is lost. */
	const losingAReply = (instance: DraftInstance, text: TDraftedText, kept: KeptInMemory) => {
		const calls = instance.callsOf(ADA);
		let lost = false;
		const write: typeof calls.write = async (link) => {
			const id = await calls.write(link);
			if (lost || link.params?.label !== TEXT_DRAFT_UPDATE_LABEL) return id;
			lost = true;
			throw new ServerUnreachable("/rpc", new TypeError("Failed to fetch"));
		};
		return new Page(instance, text, ADA, kept, { ...calls, write });
	};
	/** What a page of `text` shows that opens on the device of `kept` once its other pages have failed. */
	const reopened = async (instance: DraftInstance, text: TDraftedText, kept: KeptInMemory): Promise<string> => {
		kept.fail();
		const page = new Page(instance, text, ADA, kept);
		await page.session.open();
		return page.text;
	};

	it("keeps no words on the device that the instance holds, where a reply was lost and another person saved the text", async () => {
		const { instance, text } = await noteOf("Text");
		const kept = new KeptInMemory();
		const ada = losingAReply(instance, text, kept);
		await ada.session.open();
		await ada.send("once ");
		expect(ada.view.status).toBe(DRAFT_STATUS.unreachable);
		await ada.pause();
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false });
		const ben = new Page(instance, text, BEN);
		await ben.session.open();
		expect(await ben.session.save()).toBe(true);
		expect(await reopened(instance, text, kept)).toBe("once Text");
	});

	it("keeps words on the device under the id they were sent by, where the page changed them to fit the text or an update", async () => {
		const parts = TEXT_DRAFT_UPDATE_CHANGES + 1;
		const rewritten = await noteOf("one two three");
		const long = await noteOf("a.".repeat(parts));
		const [first, second] = [new KeptInMemory(), new KeptInMemory()];
		const [ada, other] = [losingAReply(rewritten.instance, rewritten.text, first), losingAReply(long.instance, long.text, second)];
		await ada.session.open();
		ada.type("once ");
		await rewritten.instance.write(rewritten.text, { body: "one 2 three" });
		await ada.session.again();
		expect(ada.view.status).toBe(DRAFT_STATUS.unreachable);
		expect(await reopened(rewritten.instance, rewritten.text, first)).toBe("once one 2 three");
		await other.session.open();
		for (let at = parts - 1; at >= 0; at--) other.typeAt(at * 2 + 1, "x");
		await other.pause();
		expect(other.view.status).toBe(DRAFT_STATUS.unreachable);
		expect(await reopened(long.instance, long.text, second)).toBe("ax.".repeat(parts));
	});

	it("carries words typed without the instance into the draft that a restarted text began", async () => {
		const { instance, text } = await noteOf("one two three");
		const kept = new KeptInMemory();
		const ada = new Page(instance, text, ADA, kept);
		await ada.session.open();
		instance.offline.add(ADA);
		await ada.send("offline ");
		kept.fail();
		await instance.write(text, { body: "one 2 three" });
		instance.offline.delete(ADA);
		const reloaded = new Page(instance, text, ADA, kept);
		await reloaded.session.open();
		expect(reloaded.text).toBe("offline one 2 three");
		expect(await reloaded.session.save()).toBe(true);
		expect(await instance.textOf(text)).toBe("offline one 2 three");
	});

	it("calls an instance that didn't respond again, without the person's act", async () => {
		const { instance, text } = await noteOf("Text");
		const { ada } = await pagesOf(instance, text);
		instance.offline.add(ADA);
		await ada.send("words ");
		instance.offline.delete(ADA);
		await ada.pause();
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false });
	});

	it("keeps the words of a page whose delegation is revoked, with the refusal and its remedy, and sends none of them", async () => {
		const { instance, text } = await noteOf("Text");
		const { ada } = await pagesOf(instance, text);
		instance.revoked.add(ADA);
		await ada.send("kept ");
		expect(ada.text).toBe("kept Text");
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.refused, unsent: true, refusal: { refused: { cause: REFUSAL_CAUSE.lacksAction }, remedy: { do: "request" } } });
		expect(await instance.records(TEXT_DRAFT_UPDATE_LABEL)).toEqual([]);
		instance.revoked.delete(ADA);
		await ada.session.again();
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false, refusal: undefined });
	});

	it("starts another draft for a wider reader, who reads none of the words deleted in the confidential one", async () => {
		const { instance, text } = await noteOf("Text");
		const ada = new Page(instance, text, ADA);
		await ada.session.open();
		await ada.send("secret ");
		ada.delete("secret ");
		await ada.pause();
		await instance.write(text, { accessLevel: Access.unrestricted });
		const reader = new Page(instance, { ...text, accessLevel: Access.unrestricted }, BEN);
		await reader.session.open();
		await reader.send("unrestricted ");
		const updates = await instance.records(TEXT_DRAFT_UPDATE_LABEL);
		const octets = updates.filter(({ accessLevel }) => accessLevel === Access.unrestricted).map(({ update }) => Buffer.from(String(update), "base64url").toString("latin1"));
		expect(octets).toHaveLength(1);
		expect(octets.join("")).not.toContain("secret");
		expect(reader.text).toBe("unrestricted Text");
	});

	it("leaves an update out that isn't a change of the text by its own client, and states which", async () => {
		const { instance, text } = await noteOf("Text");
		const { ada } = await pagesOf(instance, text);
		await ada.send("A ");
		const [first] = await instance.records(TEXT_DRAFT_UPDATE_LABEL);
		await ada.send("tall ", "A ");
		const forged = (await instance.records(TEXT_DRAFT_UPDATE_LABEL)).find(({ id }) => id !== first?.id);
		const calls = instance.callsOf(BEN);
		// An instance that holds what its type refuses, as one of another version might.
		const rows: typeof calls.rows = async (query) =>
			(await calls.rows(query)).map((row) => (row.update !== undefined && row.update === forged?.update ? { ...row, update: updateWriting("another", "Ada's place") } : row));
		const ben = new Page(instance, text, BEN, new KeptInMemory(), { ...calls, rows });
		await ben.session.open();
		expect(ben.text).toBe("A Text");
		expect(ben.view.unreadable).toEqual([forged?.id]);
	});

	it("shows every page one text where a writer sends two updates that name one client, and states both", async () => {
		const { instance, text } = await noteOf("Text");
		const { ada, ben } = await pagesOf(instance, text);
		await ada.send("A ");
		await ben.session.again();
		const [draft] = await instance.records(TEXT_DRAFT_LABEL);
		const records = new DraftRecords(instance.callsOf(BEN), text);
		// Each page hears of another of the two first.
		for (const [nonce, page] of [
			[CLASHING_NONCES[0], ada],
			[CLASHING_NONCES[1], ben],
		] as const) {
			await records.send(String(draft?.id), { nonce, sourceDigest: String(draft?.sourceDigest), update: updateWriting(nonce, `${nonce} `) });
			await page.session.heard([nonce]);
		}
		expect([ada.text, ben.text].map((shown) => shown.includes(CLASHING_NONCES[0]))).toEqual([true, false]);
		for (const page of [ada, ben]) {
			await page.session.heard(CLASHING_NONCES);
			expect(page.text).toBe("A Text");
			expect([...page.view.unreadable].sort()).toEqual([...CLASHING_NONCES]);
		}
	});

	it("states why a draft takes no more changes, and a save of the text ends that", async () => {
		const { instance, text } = await noteOf("Text");
		const { ada } = await pagesOf(instance, text);
		await ada.send("A ");
		const [draft] = await instance.records(TEXT_DRAFT_LABEL);
		const records = new DraftRecords(instance.callsOf(BEN), text);
		for (let at = 0; at < SENT_CHANGES / TEXT_DRAFT_UPDATE_CHANGES; at++) {
			const nonce = `many-${at}`;
			const pieces = Array.from({ length: TEXT_DRAFT_UPDATE_CHANGES }, () => ({ text: String(at) }));
			await records.send(String(draft?.id), { nonce, sourceDigest: String(draft?.sourceDigest), update: base64url(statedChange(draftClientOf(nonce), pieces, [], 0)) });
		}
		await ada.session.again();
		await ada.send("more ", "A ");
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.refused, unsent: true, refusal: { error: MOST_CHANGES } });
		expect(await ada.session.save()).toBe(true);
		expect(await instance.textOf(text)).toContain("A more ");
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false });
		await ada.send("and ", "A ");
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false });
	});

	it("sends a change of more parts of the text than an update holds as one part", async () => {
		const { instance, text } = await noteOf("a.".repeat(TEXT_DRAFT_UPDATE_CHANGES + 1));
		const { ada, ben } = await pagesOf(instance, text);
		for (let at = TEXT_DRAFT_UPDATE_CHANGES; at >= 0; at--) ada.typeAt(at * 2 + 1, "x");
		await ada.pause();
		await ben.session.again();
		expect(ada.view).toMatchObject({ status: DRAFT_STATUS.following, unsent: false });
		expect([ada.text, ben.text]).toEqual(Array(2).fill("ax.".repeat(TEXT_DRAFT_UPDATE_CHANGES + 1)));
		await ada.send("End", "ax.");
		await ben.session.again();
		expect(ben.text).toBe(ada.text);
	});
});
