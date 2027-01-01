// The file a `saves shu to` step names: it is written once more as its feature ends, in the call that named it, where the step wrote it, and by that feature alone.
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { Resolver } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { asExpandedFeatures } from "@haibun/core/lib/test/resolver-features.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { Access, type AccessLevel, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";
import { CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { nestedOf, readerAt, readingAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import MonitorStepper from "./monitor-stepper.js";

const WHERE = "/reports/shu.html";
const CALLER = "did:example:caller";

describe("the file a step saves the report to", () => {
	let monitor: MonitorStepper;
	/** The write of the report, which records the path of each instead of writing it. */
	let writes: Mock<(report: { fixedPath?: string; compressed?: boolean }) => Promise<string>>;
	const written = () => writes.mock.settledResults.filter(({ type }) => type === "fulfilled").map(({ value }) => value);
	/** Runs `line`, which saves the report to `where`. */
	const saves = (where = WHERE, line = `saves shu to "${where}"`) => {
		const { featureSteps } = itemAt(new Resolver([monitor], []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f", content: line }])), 0);
		return monitor.steps.savesShuTo.action({ where }, itemAt(featureSteps, 0));
	};
	const ends = (shouldClose = false) => monitor.cycles.endFeature?.({ shouldClose } as Parameters<NonNullable<typeof monitor.cycles.endFeature>>[0]);

	beforeEach(() => {
		monitor = new MonitorStepper();
		monitor.world = getDefaultWorld();
		writes = vi.fn(async ({ fixedPath }) => String(fixedPath));
		(monitor as unknown as { writeStandaloneReport: typeof writes }).writeStandaloneReport = writes;
	});

	it("is written again as the feature ends, and not by a later feature that doesn't save a report", async () => {
		await saves();
		await ends();
		expect(written(), "by the step, and at the feature's end").toEqual([WHERE, WHERE]);
		await ends();
		expect(written(), "after a later feature").toEqual([WHERE, WHERE]);
	});

	it("is written again in the call that named it last, beside each other file, and beside the instance's own report of a feature that closes", async () => {
		const [mine, theirs] = ["/reports/mine.html", "/reports/theirs.html"];
		const named = (level: Visibility, where: string) => runInCall(readerAt(level), () => saves(where));
		await named(Access.confidential, theirs);
		await named(Access.confidential, mine);
		await named(Access.unrestricted, theirs);
		const read: [string, AccessLevel | undefined][] = [];
		writes.mockImplementation(({ fixedPath }) => {
			read.push([String(fixedPath), readingAt()]);
			return Promise.resolve(String(fixedPath));
		});
		(monitor as unknown as { storage: object }).storage = {};
		await ends(true);
		expect(read).toEqual([
			["undefined", undefined],
			[mine, Access.confidential],
			[theirs, Access.unrestricted],
		]);
	});

	it("stays as its call wrote it where the delegation the call rests on was revoked before the feature ends", async () => {
		const authority = new SessionAuthority(actualityClock());
		const { runtime } = monitor.getWorld();
		runtime.keys = { ...runtime.keys, [AUTHORITY_KEY]: authority };
		const delegated = (id: string, where: string) => {
			const restsOn = { capabilities: [id], controllers: [CALLER], delegators: [], delegation: { label: CAPABILITY_LABEL, id }, holder: HOLDER_KIND.agent };
			return runInCall(nestedOf({ ...readerAt(Access.unrestricted), principal: CALLER, restsOn }), () => saves(where));
		};
		const revokedIn = (ids: readonly string[]) => Promise.resolve(ids.includes("urn:cap:revoked") ? "urn:cap:revoked was revoked" : undefined);
		authority.registerVerifier(stubVerifier({ verify: () => Promise.resolve({ ok: true, allowedAction: [] }), revokedIn }));
		await delegated("urn:cap:revoked", "/reports/revoked.html");
		await delegated("urn:cap:held", WHERE);
		writes.mockClear();
		await ends();
		expect(writes.mock.calls.map(([{ fixedPath }]) => fixedPath)).toEqual([WHERE]);
	});

	it("isn't written again compressed where a later call saved it as plain JSON", async () => {
		await saves();
		await saves(WHERE, `saves shu uncompressed to "${WHERE}"`);
		await ends();
		expect(writes.mock.calls.map(([{ compressed }]) => compressed)).toEqual([true, false]);
	});

	it("is plain JSON where the line states the option, and not where its path holds the option's words", async () => {
		await saves(WHERE, `saves shu uncompressed to "${WHERE}"`);
		await saves("/reports/shu uncompressed to read.html");
		expect(writes.mock.calls.map(([{ compressed }]) => compressed)).toEqual([false, true]);
	});

	it("isn't written as the feature ends where the step's own write failed, as it does for a caller that may not read what the report holds", async () => {
		writes.mockRejectedValueOnce(new Error("the caller may not read records"));
		await expect(saves()).rejects.toThrow("the caller may not read records");
		await ends();
		expect(written()).toEqual([]);
	});
});
