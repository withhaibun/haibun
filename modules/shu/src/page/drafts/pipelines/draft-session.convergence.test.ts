/**
 * The property the drafts are built for (collab-crdt.md): whatever three pages type, send, save, and miss while they are offline, with other
 * writes of the text between, each page ends with one text that holds every word nobody deleted. Each case is one seed, so a failure is run again by its seed.
 */
import { describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { manualClock } from "../../../test/setup.js";
import { DraftInstance, KeptInMemory, namesOf } from "../draft-instance.test-fake.js";
import { draftText } from "../derivations/draft-state.js";
import type { TDraftedText } from "../domains/draft-session.js";
import { DraftRecords } from "./draft-records.js";
import { DraftSession } from "./draft-session.js";

const [SEEDS, ACTS] = [30, 25];
const PEOPLE = ["ada", "ben", "cyd"];
const START = "The cat sat on a mat and saw a bird.";
/** The first of the characters the pages type, each once, so a word that is lost or doubled is found. */
const FIRST_MARK = 0x4e00;

/** Returns the numbers from 0 to 1 that `seed` names, in one order. */
const randomOf = (seed: number) => {
	let at = seed;
	return () => {
		at = (at * 1664525 + 1013904223) >>> 0;
		return at / 2 ** 32;
	};
};

/** A person's page, which closes and opens again on the same device. */
class Page {
	#time = manualClock(0);
	readonly #kept = new KeptInMemory();
	readonly #principal: string;
	readonly #newName: () => string;
	session: DraftSession;

	constructor(
		private readonly instance: DraftInstance,
		private readonly text: TDraftedText,
		name: string,
	) {
		this.#principal = `did:example:${name}`;
		this.#newName = namesOf(name);
		this.session = this.#opened();
	}

	#opened(): DraftSession {
		return new DraftSession({
			records: new DraftRecords(this.instance.callsOf(this.#principal), this.text),
			kept: this.#kept.session(this.#principal),
			writer: () => Promise.resolve(this.#principal),
			clock: this.#time.clock,
			newName: this.#newName,
		});
	}

	get holds(): string {
		return draftText(this.session.document.get()).toString();
	}

	/** Inserts `mark`, or deletes up to three characters, at the place `random` names. A page that has read no text shows no editor to type in. */
	type(mark: string, random: () => number): void {
		if (!this.session.view.get().held) return;
		const text = draftText(this.session.document.get());
		const at = Math.floor(random() * (text.length + 1));
		if (random() < 0.7) text.insert(at, mark);
		else text.delete(at, Math.min(3, text.length - at));
	}

	/** Lets what the page waits for happen, and waits for its calls. */
	async pause(): Promise<void> {
		await this.#time.turn();
		await this.session.heard([]);
	}

	async reach(reached: boolean): Promise<void> {
		if (reached) this.instance.offline.delete(this.#principal);
		else this.instance.offline.add(this.#principal);
		if (reached) await this.session.again();
	}

	/** Fails, and opens again on the words the device kept. */
	async reopen(): Promise<void> {
		this.#kept.fail();
		// Nothing that the failed page waited for happens.
		this.#time = manualClock(0);
		this.session = this.#opened();
		await this.session.open();
	}
}

const marksIn = (text: string): string[] => [...text].filter((char) => char.charCodeAt(0) >= FIRST_MARK);

describe("the text that several pages edit", () => {
	it.each(Array.from({ length: SEEDS }, (_, at) => at + 1))("is one text with every word, for seed %i", async (seed) => {
		const random = randomOf(seed);
		const instance = new DraftInstance();
		const text = await instance.note(START, Access.confidential);
		const pages = PEOPLE.map((name) => new Page(instance, text, name));
		for (const page of pages) await page.session.open();
		const [typed, deleted] = [new Set<string>(), new Set<string>()];
		/** Notes the marks a change adds and those it deletes. */
		const noted = async (read: () => Promise<string> | string, change: () => Promise<unknown> | void) => {
			const before = marksIn(await read());
			await change();
			const after = new Set(marksIn(await read()));
			for (const mark of before) if (!after.has(mark)) deleted.add(mark);
			for (const mark of after) typed.add(mark);
		};
		for (let act = 0; act < ACTS; act++) {
			const page = itemAt(pages, Math.floor(random() * pages.length));
			const [mark, chosen] = [String.fromCodePoint(FIRST_MARK + act), random()];
			if (chosen < 0.5) {
				await noted(
					() => page.holds,
					() => page.type(mark, random),
				);
				if (random() < 0.6) await page.pause();
			} else if (chosen < 0.65) await page.reach(random() < 0.6);
			else if (chosen < 0.75) await page.session.again();
			else if (chosen < 0.85) await page.session.save();
			else if (chosen < 0.92) await page.reopen();
			else
				await noted(
					() => instance.textOf(text),
					async () => {
						const held = await instance.textOf(text);
						const at = Math.floor(random() * held.length);
						await instance.write(text, { [text.field]: `${held.slice(0, at)}${mark}${held.slice(at + 2)}` });
					},
				);
		}
		for (const page of pages) await page.reach(true);
		for (const page of pages) await page.session.again();
		const texts = pages.map(({ holds }) => holds);
		expect(new Set(texts).size, `the pages hold ${JSON.stringify(texts)}`).toBe(1);
		const held = marksIn(itemAt(texts, 0));
		expect(
			[...typed].filter((mark) => !deleted.has(mark) && !held.includes(mark)),
			"no word is lost",
		).toEqual([]);
	});
});
