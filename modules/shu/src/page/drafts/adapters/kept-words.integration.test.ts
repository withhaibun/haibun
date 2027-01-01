// The words a page keeps until the instance holds them, over IndexedDB and the Web Locks of the process: two sessions are two pages of one origin.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { deviceDatabase, done, type TDatabaseLayout } from "../../client-cache/adapters/device-store.js";
import type { TDeviceDatabase } from "../../client-cache/ports.js";
import type { TKeptWords } from "../ports.js";
import { KEPT_DATABASE, KEPT_LAYOUT, KeptWords, NOT_TAKEN } from "./kept-words.js";

const report = { warn: (message: string) => expect.unreachable(message), failure: (message: string, err: unknown) => expect.unreachable(`${message}: ${String(err)}`) };
const database = deviceDatabase(KEPT_DATABASE, { opened: new Map(), report }, KEPT_LAYOUT);
const [ADA, BEN] = ["did:example:ada", "did:example:ben"];
const sessionOf = (body: string, accessLevel: AccessLevel = Access.confidential, writer = ADA) =>
	new KeptWords({ database, locks: navigator.locks, report }, { body, accessLevel }, Promise.resolve(writer));
const wordsOf = (octet: number): TKeptWords => ({
	base: Uint8Array.of(octet, 0),
	sent: [{ id: `sent-${octet}`, change: Uint8Array.of(octet, 1) }],
	typed: { id: `typed-${octet}`, change: Uint8Array.of(octet, 2) },
});

describe("the words a page keeps on the device", () => {
	it("gives the words of a session that ended to the next of the same text, and to none after it", async () => {
		const closed = sessionOf("taken");
		await closed.takeLeft();
		await closed.keep(wordsOf(1));
		await closed.keep(wordsOf(2));
		closed.end();
		const next = sessionOf("taken");
		expect((await next.takeLeft()).words, "a session keeps its last words alone").toEqual([wordsOf(2)]);
		expect((await sessionOf("taken").takeLeft()).words, "the session that took them is open").toEqual([]);
		next.end();
		expect((await sessionOf("taken").takeLeft()).words, "a session that closed before it sent the words it took leaves them").toEqual([wordsOf(2)]);
	});

	it("leaves the words of an open session, and those of another text", async () => {
		const [open, other] = [sessionOf("shared"), sessionOf("another")];
		await Promise.all([open.takeLeft(), other.takeLeft()]);
		await open.keep(wordsOf(1));
		await other.keep(wordsOf(2));
		other.end();
		expect((await sessionOf("shared").takeLeft()).words).toEqual([]);
	});

	it("gives words kept at a wider level to a session at a narrower one, and none the other way", async () => {
		const [open, shut] = [sessionOf("moved", Access.unrestricted), sessionOf("moved", Access.confidential)];
		await Promise.all([open.takeLeft(), shut.takeLeft()]);
		await open.keep(wordsOf(1));
		await shut.keep(wordsOf(2));
		open.end();
		shut.end();
		expect((await sessionOf("moved", Access.unrestricted).takeLeft()).words).toEqual([wordsOf(1)]);
		expect((await sessionOf("moved", Access.confidential).takeLeft()).words, "the session at the wider level is open").toEqual([wordsOf(2)]);
	});

	it("gives words to a session of the person that typed them, and states to another's that some wait", async () => {
		const ada = sessionOf("shared device");
		await ada.takeLeft();
		await ada.keep(wordsOf(1));
		ada.end();
		const ben = sessionOf("shared device", Access.confidential, BEN);
		expect(await ben.takeLeft()).toEqual({ words: [], othersWait: true });
		await ben.keep(wordsOf(2));
		ben.end();
		expect(await sessionOf("shared device").takeLeft(), "the words stay for the person that typed them").toEqual({ words: [wordsOf(1)], othersWait: true });
		expect(await sessionOf("shared device", Access.confidential, BEN).takeLeft(), "the session that took the others is open").toEqual({ words: [wordsOf(2)], othersWait: false });
	});

	it("stay for a later session where the device can't move them, which the page reports, and the session opens without them", async () => {
		const closed = sessionOf("full");
		await closed.takeLeft();
		await closed.keep(wordsOf(1));
		closed.end();
		const full = new DOMException("the device is full", "QuotaExceededError");
		const failed: unknown[] = [];
		const filled: TDeviceDatabase = { ...database, within: (mode, stores, fn) => (mode === "readwrite" ? Promise.reject(full) : database.within(mode, stores, fn)) };
		const uses = { database: filled, locks: navigator.locks, report: { ...report, failure: (message: string, err: unknown) => void failed.push([message, err]) } };
		const next = new KeptWords(uses, { body: "full", accessLevel: Access.confidential }, Promise.resolve(ADA));
		expect(await next.takeLeft()).toEqual({ words: [], othersWait: false });
		expect(failed).toEqual([[NOT_TAKEN, full]]);
		next.end();
		expect((await sessionOf("full").takeLeft()).words).toEqual([wordsOf(1)]);
	});

	it("keeps nothing once the instance holds the words", async () => {
		const sent = sessionOf("sent");
		await sent.takeLeft();
		await sent.keep(wordsOf(1));
		await sent.keep(undefined);
		sent.end();
		expect((await sessionOf("sent").takeLeft()).words).toEqual([]);
	});

	it("removes the stores of a database that an upgrade's layout doesn't create, with what they hold, and keeps the others", async () => {
		const name = "upgraded";
		const layoutOf = (version: number, ...stores: string[]): TDatabaseLayout => ({
			version,
			create: (store) => stores.forEach((each) => store(each)),
			opened: () => Promise.resolve(),
		});
		const [before, after] = [layoutOf(1, "earlier", "kept"), layoutOf(2, "kept", "added")].map((layout) => deviceDatabase(name, { opened: new Map(), report }, layout));
		await before?.within("readwrite", ["earlier", "kept"], (tx) => ["earlier", "kept"].forEach((store) => tx.objectStore(store).put(1, "row")));
		expect(await after?.within("readonly", ["kept"], (tx) => done(tx.objectStore("kept").get("row")))).toBe(1);
		expect(await after?.within("readonly", ["kept"], (tx) => [...tx.db.objectStoreNames])).toEqual(["added", "kept"]);
	});
});
