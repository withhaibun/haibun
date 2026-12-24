// @vitest-environment jsdom
/** A read about what a view follows: made once for each thing the view follows, and holding what the view follows now, whichever read ends last. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactiveControllerHost } from "lit";
import { newPage } from "../../test/setup.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { FollowedReadController } from "./followed-read-controller.js";

const host: ReactiveControllerHost = { addController: () => undefined, removeController: () => undefined, requestUpdate: () => undefined, updateComplete: Promise.resolve(true) };
const T1 = { label: "Task", id: "t1" };
const T2 = { label: "Task", id: "t2" };

describe("a read about what a view follows", () => {
	beforeEach(() => newPage());

	it("reads once for each record it follows, and holds nothing where it follows none", async () => {
		const read: string[] = [];
		const followed = new FollowedReadController(host, async ({ id }: typeof T1) => ({ ok: true, value: read.push(id) }));
		await followed.follow(undefined);
		expect(followed.pending, "a view that follows nothing hasn't read").toBe(true);
		await followed.follow(T1);
		await followed.follow({ ...T1 });
		await followed.follow(T2);
		expect([read, followed.page]).toEqual([["t1", "t2"], 2]);
		await followed.follow(undefined);
		expect([read.length, followed.page]).toEqual([2, undefined]);
	});

	it("reads again, and shows what it holds until that read ends, where what it follows was read again, and not where one read of it is stated twice", async () => {
		let count = 0;
		const followed = new FollowedReadController(host, async (_record: typeof T1) => ({ ok: true, value: ++count }));
		const first = {};
		await followed.follow(T1, first);
		await followed.follow(T1, first);
		expect(followed.page).toBe(1);
		await followed.follow(T1, {});
		expect(followed.page, "what the earlier read returned stays").toBe(1);
		await vi.waitFor(() => expect(followed.page).toBe(2));
		await followed.follow(undefined, {});
		expect([count, followed.page]).toEqual([2, undefined]);
	});

	it("holds what it read about the record it follows now, where the read of the one before ends last", async () => {
		const ends = new Map<string, (outcome: TCallOutcome<string>) => void>();
		const followed = new FollowedReadController(host, ({ id }: typeof T1) => new Promise<TCallOutcome<string>>((resolve) => ends.set(id, resolve)));
		const reads = [followed.follow(T1), followed.follow(T2)];
		expect(followed.page, "nothing is held of either while it reads").toBeUndefined();
		for (const id of ["t2", "t1"]) ends.get(id)?.({ ok: true, value: id });
		await Promise.all(reads);
		expect(followed.page).toBe("t2");
	});
});
