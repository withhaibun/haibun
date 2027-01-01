import { afterAll, afterEach, describe, it, expect, vi } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import StorageMem from "./storage-mem-stepper.js";
import { describeStorage } from "@haibun/domain-storage/test/storage-conformance.js";

const cwd = vi.spyOn(process, "cwd").mockReturnValue("/");
afterAll(() => cwd.mockRestore());

// What this storage shares with every other is the specification below; what is here is its own: the base files a test
// hands it, and the steppers that read through it.
describeStorage("memory", () => new StorageMem(), "/");

describe("BASE_FS", () => {
	afterEach(() => {
		StorageMem.BASE_FS = {};
	});
	it("finds BASE_FS file", () => {
		StorageMem.BASE_FS = { hello: "world" };
		const storageMem = new StorageMem();
		expect(storageMem.readFile("hello", "utf-8")).toEqual("world");
	});
	it("finds BASE_FS subdir", () => {
		StorageMem.BASE_FS = { "/hello/world": "eh" };
		const storageMem = new StorageMem();
		expect(storageMem.readFile("/hello/world", "utf-8")).toEqual("eh");
	});
});

describe("AStorage steppers", () => {
	it("readFile returns contents as products", async () => {
		const storageMem = new StorageMem();
		const world = getDefaultWorld();
		await storageMem.setWorld(world, []);
		storageMem.volume.writeFileSync("/test.txt", "hello world");
		const res = await storageMem.steps.readFile.action({ where: "/test.txt" });
		expect(res.ok).toBe(true);
		expect(res.products?.contents).toEqual("hello world");
	});

	it("testContains verifies file content", async () => {
		const storageMem = new StorageMem();
		const world = getDefaultWorld();
		await storageMem.setWorld(world, []);

		storageMem.volume.writeFileSync("/test.txt", "hello world");

		const res = await storageMem.steps.readFile.action({ where: "/test.txt" });
		expect(res).toEqual({ ok: true, products: { contents: "hello world" } });
	});

	it("checks the room of the disk that holds what the instance keeps, and gives what is free where there is less than is required", async () => {
		const storageMem = new StorageMem();
		await storageMem.setWorld(getDefaultWorld(), []);
		expect((await storageMem.steps.hasRoom.action({ gigabytes: 0 })).ok).toBe(true);
		const short = await storageMem.steps.hasRoom.action({ gigabytes: 1e9 });
		expect(short.ok ? undefined : short.errorMessage).toContain("and 1000000000 GB is required");
	});
});
