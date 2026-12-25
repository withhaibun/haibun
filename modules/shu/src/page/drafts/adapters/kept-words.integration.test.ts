// The words a page keeps until the instance holds them, over IndexedDB and the Web Locks of the process: two sessions are two pages of one origin.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { deviceDatabase } from "../../client-cache/adapters/device-store.js";
import type { TKeptWords } from "../ports.js";
import { KEPT_DATABASE, KEPT_LAYOUT, KeptWords } from "./kept-words.js";

const report = { warn: (message: string) => expect.unreachable(message), failure: (message: string, err: unknown) => expect.unreachable(`${message}: ${String(err)}`) };
const database = deviceDatabase(KEPT_DATABASE, { opened: new Map(), report }, KEPT_LAYOUT);
const sessionOf = (body: string, accessLevel: AccessLevel = Access.private) => new KeptWords({ database, locks: navigator.locks, report }, { body, accessLevel });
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
		expect(await next.takeLeft(), "a session keeps its last words alone").toEqual([wordsOf(2)]);
		expect(await sessionOf("taken").takeLeft(), "the session that took them is open").toEqual([]);
		next.end();
		expect(await sessionOf("taken").takeLeft(), "a session that closed before it sent the words it took leaves them").toEqual([wordsOf(2)]);
	});

	it("leaves the words of an open session, and those of another text", async () => {
		const [open, other] = [sessionOf("shared"), sessionOf("another")];
		await Promise.all([open.takeLeft(), other.takeLeft()]);
		await open.keep(wordsOf(1));
		await other.keep(wordsOf(2));
		other.end();
		expect(await sessionOf("shared").takeLeft()).toEqual([]);
	});

	it("gives words kept at a wider level to a session at a narrower one, and none the other way", async () => {
		const [open, shut] = [sessionOf("moved", Access.public), sessionOf("moved", Access.private)];
		await Promise.all([open.takeLeft(), shut.takeLeft()]);
		await open.keep(wordsOf(1));
		await shut.keep(wordsOf(2));
		open.end();
		shut.end();
		expect(await sessionOf("moved", Access.public).takeLeft()).toEqual([wordsOf(1)]);
		expect(await sessionOf("moved", Access.private).takeLeft(), "the session at the wider level is open").toEqual([wordsOf(2)]);
	});

	it("keeps nothing once the instance holds the words", async () => {
		const sent = sessionOf("sent");
		await sent.takeLeft();
		await sent.keep(wordsOf(1));
		await sent.keep(undefined);
		sent.end();
		expect(await sessionOf("sent").takeLeft()).toEqual([]);
	});
});
