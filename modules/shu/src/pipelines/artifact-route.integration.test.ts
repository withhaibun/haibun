/**
 * An artifact at its address, read over HTTP from an instance that serves: by a reader whose proof states a confidential read, by one whose proof
 * confines that read to an audience, and without a proof.
 */
import { writeArtifactRecord } from "@haibun/core/lib/test/actuality-records.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dirname, resolve } from "node:path";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import { READS_THE_RUNS_ARTIFACTS } from "@haibun/core/lib/domains/actions.js";
import { artifactPathOf, artifactRootOf } from "@haibun/core/lib/domains/capture-locator.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ARTIFACT_POLICY, artifactAddress } from "@haibun/core/lib/domains/run-artifact.js";
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { findStepper } from "@haibun/core/lib/domains/util.js";
import { FakeInvoker, SIGNING_AS_ITSELF, stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { runSteppers, type TWorld } from "@haibun/core/lib/world.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { NO_ARTIFACT_REFUSAL, saveStepArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import { POLICY_HEADER, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import { servingInstance, type TServingInstance } from "@haibun/web-server-hono/test/serving-instance.js";
import GraphSourceStepper from "../graph-source-stepper.js";
import MonitorStepper from "../monitor-stepper.js";
import ShuStepper from "../shu-stepper.js";
import { READ_FAILED_SAID, READ_LOG } from "./address-reads.js";
import { pastTheEndRefusal } from "./artifact-route.js";
import { CACHED } from "@haibun/web-server-hono/domains/cache-fields.js";

const [READER, MEMBER] = ["reader", "member"];
const PAGE = "<script>document.title = 'ran'</script>";
const [WRITTEN, EARLIER] = ["2026-01-01T00:00:00.000Z", "1-1"];
/** A text that names a file outside the artifact directory, as one segment of an address. */
const OUTSIDE = "..%2F..%2Fpackage.json";

/** Verifies each request as allowing the confidential read, confined to an audience where MEMBER sent it. */
const verifier = stubVerifier({
	verify: (evidence) => {
		const confined = JSON.stringify(evidence).includes(MEMBER) ? { audience: "https://site.example/groups/one" } : {};
		return Promise.resolve({ ok: true, principal: READER, allowedAction: [READS_THE_RUNS_ARTIFACTS], invoked: READS_THE_RUNS_ARTIFACTS, ...confined });
	},
});

describe("an artifact at its address", () => {
	let served: TServingInstance;
	const paths = { own: "", earlier: "", unrecorded: "", gone: "" };
	const at = (path: string) => `${served.origin}${artifactAddress(path)}`;
	const readAs = async (who: string, path: string, headers: Record<string, string> = {}, method = "GET") =>
		fetch(at(path), { method, headers: { ...headers, ...(await new FakeInvoker(who).sign({ method, url: at(path), headers: {} }, READS_THE_RUNS_ARTIFACTS, SIGNING_AS_ITSELF)) } });
	/** What a response states of the bytes it sends. */
	const sent = async (response: Response) => ({
		status: response.status,
		length: response.headers.get("content-length"),
		range: response.headers.get("content-range"),
		accepts: response.headers.get("accept-ranges"),
		text: await response.text(),
	});
	/** Records an artifact of an earlier actuality at `path`. */
	const recordEarlier = (world: TWorld, path: string) =>
		writeArtifactRecord(world.shared.getStore(), `${EARLIER}.${path}`, Date.parse(WRITTEN), { path, artifactType: "html", mediaType: MEDIA_TYPE.html });

	beforeAll(async () => {
		served = await servingInstance({
			steppers: [Haibun, LogicStepper, ShuStepper, MonitorStepper, StorageFS, AuthorityStepper, GraphSourceStepper],
			lines: ['serve shu app at "/app"'],
			holds: async (world) => {
				heldAuthority(world.runtime, "a test's verifier").registerVerifier(verifier);
				const storage = findStepper<StorageFS>(runSteppers(world), "StorageFS");
				const capture = { artifactType: "html", filename: "a page.html", mimetype: MEDIA_TYPE.html } as const;
				paths.own = (await saveStepArtifact(world, storage, [0, 1], { ...capture, contents: PAGE })).path;
				// Each actuality numbers its features from one, so an earlier one saved the file of its first feature at the same path below its directory.
				const earlier = resolve(artifactRootOf(world.options), EARLIER, ...decodeURIComponent(paths.own).split("/").slice(1));
				storage.ensureDirExists(dirname(earlier));
				await storage.writeFile(earlier, "earlier");
				paths.earlier = artifactPathOf(world.options, earlier);
				paths.unrecorded = (await storage.saveArtifact("unrecorded.html", PAGE)).path;
				const gone = await storage.saveArtifact("gone.html", PAGE);
				storage.rm(gone.absolutePath);
				paths.gone = gone.path;
				for (const path of [paths.earlier, paths.gone, OUTSIDE]) await recordEarlier(world, path);
			},
		});
	}, 60_000);
	afterAll(() => served.stop());

	it("serves the file to a reader whose proof states a confidential read, so that no cache keeps it and it runs no script and reaches no other origin", async () => {
		const response = await readAs(READER, paths.own);
		expect([response.status, await response.text()]).toEqual([200, PAGE]);
		expect(["content-type", "cache-control", "x-content-type-options", POLICY_HEADER].map((name) => response.headers.get(name))).toEqual([
			MEDIA_TYPE.html,
			CACHED.unkept,
			"nosniff",
			[ARTIFACT_POLICY, reachPolicy([])].join(", "),
		]);
	});

	it("serves the range of a file's bytes a request asks for, and states the file's size", async () => {
		const [size, whole] = [PAGE.length, { status: 200, length: String(PAGE.length), range: null, accepts: "bytes", text: PAGE }];
		const part = (start: number, end: number) => ({
			status: 206,
			length: String(end + 1 - start),
			range: `bytes ${start}-${end}/${size}`,
			accepts: "bytes",
			text: PAGE.slice(start, end + 1),
		});
		expect(await sent(await readAs(READER, paths.own))).toEqual(whole);
		expect(await sent(await readAs(READER, paths.own, { Range: "bytes=8-20" }))).toEqual(part(8, 20));
		expect(await sent(await readAs(READER, paths.own, { Range: "bytes=-9" }))).toEqual(part(size - 9, size - 1));
		expect(
			await sent(await readAs(READER, paths.own, { Range: "bytes=8-20", "If-Range": '"a validator"' })),
			"the response states no validator that could confirm the range",
		).toEqual(whole);
		expect(await sent(await readAs(READER, paths.own, { Range: "bytes=8-20" }, "HEAD")), "a range is a GET's").toEqual({ ...whole, text: "" });
	});

	it("refuses a range past a file's end with the file's size, and only to a reader of its record", async () => {
		const past = { Range: `bytes=${PAGE.length}-` };
		const refused = await readAs(READER, paths.own, past);
		expect([refused.status, refused.headers.get("content-range"), refused.headers.get("cache-control"), await refused.json()]).toEqual([
			416,
			`bytes */${PAGE.length}`,
			CACHED.unkept,
			pastTheEndRefusal(paths.own, PAGE.length),
		]);
		const unread = await readAs(MEMBER, paths.own, past);
		expect([unread.status, unread.headers.get("content-range"), await unread.json()]).toEqual([404, null, NO_ARTIFACT_REFUSAL]);
	});

	it("serves the file of the actuality whose record names it, where another actuality saved one at the same path below its own directory", async () => {
		expect(paths.earlier.split("/").slice(1)).toEqual(paths.own.split("/").slice(1));
		expect(await (await readAs(READER, paths.earlier)).text()).toBe("earlier");
	});

	it("responds alike to a reader who may not read the record, to a file no record names, to a file that is gone and to a path nothing was saved at", async () => {
		const responses = {
			"no proof": await fetch(at(paths.own)),
			"a confidential read confined to an audience": await readAs(MEMBER, paths.own),
			"no record": await readAs(READER, paths.unrecorded),
			gone: await readAs(READER, paths.gone),
			"never saved": await readAs(READER, `${paths.own}x`),
		};
		for (const [why, response] of Object.entries(responses)) expect([response.status, await response.json()], why).toEqual([404, NO_ARTIFACT_REFUSAL]);
	});

	it("doesn't serve a file outside the artifact directory that a record names", async () => {
		const response = await readAs(READER, OUTSIDE);
		expect([response.status, await response.json()]).toEqual([500, { error: READ_FAILED_SAID, remedy: READ_LOG, verdict: VERDICT.unknown }]);
	});
});
