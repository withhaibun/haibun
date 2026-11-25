import { afterEach, describe, expect, it, vi } from "vitest";

/** Each `docker` command the adapter runs, with the time limit it states, and what the test holds as images. */
const ran: Array<{ args: string[]; timeout: number }> = [];
const held = { image: false };
/** What `docker image inspect` writes where the host doesn't hold the image. */
const MISSING_IMAGE = "Error: No such image: memo:1";
vi.mock("node:child_process", () => ({
	execFile: (_file: string, args: string[], options: { timeout: number }, done: (err: Error | null, out?: { stdout: string }) => void) => {
		ran.push({ args, timeout: options.timeout });
		if (args[0] === "image" && !held.image) done(Object.assign(new Error(MISSING_IMAGE), { stderr: MISSING_IMAGE }));
		else done(null, { stdout: "" });
	},
}));
const { dockerContainers } = await import("./docker-containers.js");

describe("the docker adapter's start of a container", () => {
	afterEach(() => void ran.splice(0));
	const spec = { name: "memo", image: "memo:1", environment: {}, ready: "http://localhost:1/" };

	it("pulls an image the host doesn't hold under the pull's own time limit, and then runs the container without a pull", async () => {
		held.image = false;
		await dockerContainers.start(spec);
		expect(ran.map(({ args, timeout }) => [args.slice(0, 2).join(" "), timeout])).toEqual([
			["image inspect", 120_000],
			["pull memo:1", 900_000],
			["run --detach", 120_000],
		]);
		expect(ran.at(-1)?.args).toEqual(expect.arrayContaining(["--pull", "never"]));
	});

	it("runs the container from an image the host holds without a pull", async () => {
		held.image = true;
		await dockerContainers.start(spec);
		expect(ran.map(({ args }) => args[0])).toEqual(["image", "run"]);
	});
});
