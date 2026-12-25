import { afterEach, describe, expect, it } from "vitest";
import { ELSEWHERE_URL, unlistedHostRefusal, withReadsHosts } from "@haibun/core/lib/test/lib.js";
import { dockerContainers } from "./docker-containers.js";

/** Each `docker` command the adapter runs, with the time limit it states, and what the test holds as images. */
const ran: Array<{ args: string[]; timeout: number }> = [];
const held = { image: false };
/** What `docker image inspect` writes where the host doesn't hold the image. */
const MISSING_IMAGE = "Error: No such image: memo:1";
/** Runs `docker` as a host that holds the image where `held` states it, recording each command. */
const containers = dockerContainers((_file, args, { timeout }) => {
	ran.push({ args, timeout });
	if (args[0] === "image" && !held.image) return Promise.reject(Object.assign(new Error(MISSING_IMAGE), { stderr: MISSING_IMAGE }));
	return Promise.resolve({ stdout: "" });
});

describe("the docker adapter's start of a container", () => {
	afterEach(() => void ran.splice(0));
	const spec = { name: "memo", image: "memo:1", environment: {}, ready: "http://localhost:1/" };

	it("pulls an image the host doesn't hold under the pull's own time limit, and then runs the container without a pull", async () => {
		held.image = false;
		await containers.start(spec);
		expect(ran.map(({ args, timeout }) => [args.slice(0, 2).join(" "), timeout])).toEqual([
			["image inspect", 120_000],
			["pull memo:1", 900_000],
			["run --detach", 120_000],
		]);
		expect(ran.at(-1)?.args).toEqual(expect.arrayContaining(["--pull", "never"]));
	});

	it("runs the container from an image the host holds without a pull", async () => {
		held.image = true;
		await containers.start(spec);
		expect(ran.map(({ args }) => args[0])).toEqual(["image", "run"]);
	});
});

describe("the docker adapter's GET of a container's ready address", () => {
	it("doesn't succeed while nothing listens at the address, and is refused at once where the config doesn't name its host", async () => {
		expect(await containers.succeeds("http://127.0.0.1:1/")).toBe(false);
		await expect(withReadsHosts([], () => containers.succeeds(ELSEWHERE_URL))).rejects.toMatchObject(unlistedHostRefusal(ELSEWHERE_URL));
	});
});
