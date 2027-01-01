/**
 * Tests InstanceStepper's supervision of sibling processes: restarting an instance, and watching a run.
 *
 * An instance serves what its source declares, so a change to that source takes effect when the instance restarts.
 * Restart forks through the same path as start, so a restarted instance is launched as it was first launched.
 *
 * A caller starts a run, reads its output from a cursor while it executes, and stops it. The caller doesn't await a
 * run. RunTail holds a run's output. A read returns the cursor for the next read, so a reader doesn't re-read output.
 * RunTail counts the characters it drops. A read returns the number of requested characters that RunTail dropped.
 * These tests cover RunTail, runEnvironment, a run's recorded outcome, a run to its end, the steps against a held run, and a launch against a child that
 * writes events, which ends where the child stops before it serves. The feature tests fork a real cli.
 */
import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { callerAt, CALLER_KIND, RUN_AUTHORITY, runAsInstance, runAuthorizedWith, runBefore, runInCall, runReadingHostFields } from "@haibun/core/lib/domains/capability-context.js";
import { tmpdir } from "node:os";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { wakeListeners } from "./adapters/spaces.js";
import { createHash } from "node:crypto";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SPACE_STARTING_TITLE } from "./domains/starting-page.js";
import { afterEach, describe, expect, it, vi, onTestFinished } from "vitest";
import type { z } from "zod";
import InstanceStepper, {
	beginWithinRefusal,
	configMissingRefusal,
	instanceExitedRefusal,
	instanceFailedRefusal,
	instanceFeaturesEndedRefusal,
	instanceUnheldRefusal,
	STATEMENTS_OF_CALLER_REFUSAL,
	untrackedPlaceRefusal,
	portInUseRefusal,
	runHeldRefusal,
	SHOW_INSTANCES,
	STARTED_FEATURE_ENDED,
	runUnheldRefusal,
	type TRun,
} from "./instance-stepper.js";
import { SOURCES_PATH } from "@haibun/core/lib/domains/served-paths.js";
import {
	FILTER_PART_NOT_REGEX,
	KEY_ENV,
	RUN_TAIL_CHARS,
	RunTail,
	featureFilterDomainDefinition,
	runEnvironment,
	runReadSchema,
	unreadInherited,
	SUPERVISOR_CAPABILITIES,
} from "./domains/run.js";
import { withoutLimit } from "@haibun/core/lib/steps/derivations/event-wait.js";
import { notHaibunHostSaid } from "@haibun/core/lib/adapters/port-occupant.js";
import { inheritedBaseOptionNames } from "@haibun/core/lib/domains/base-options.js";
import { recordedOutcome } from "./pipelines/run-conditions.js";
import { launchReadOf, OPTIONS_END, runCommandOf, runStartOf, VERIFICATION_HANDOFF } from "./pipelines/run-command.js";
import { RunRecording } from "./pipelines/run-records.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { handedOver } from "./adapters/actualities.js";
import { ownEvidencePorts, supervisorPorts } from "./root.js";
import type { TSupervisedChild } from "./ports.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { execFileSync } from "node:child_process";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import nodeFS from "node:fs";
import path from "node:path";
import { ConfigReader } from "./pipelines/specl.js";
import { processBaseEnvToOptionsAndErrors } from "@haibun/core/lib/domains/base-options.js";
import { CAUSE } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { verificationOf, type TVerification } from "./adapters/actualities.js";
import { asStated, RECORDED_CALL, recordRun, recordRunIn, type TFeatureRun } from "./test/recorded-runs.js";
import { RECORDS_STORE_FILE } from "@haibun/core/lib/records/domains/suite.js";
import { fileSystem } from "./adapters/processes.js";
import { emptyOutcome, lineNotStartedRefusal } from "./pipelines/run-outcome.js";
import { callOfTest, caveatRefusal, freePort, getDefaultWorld, inPrivateTurn, LOOPBACK_CAVEAT, reachingFiles, underCaveat } from "@haibun/core/lib/test/lib.js";
import { addStepperConcerns } from "@haibun/core/phases/Executor.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { activeSitePrincipal, DEFAULT_HOST_ID } from "@haibun/core/lib/domains/host-id.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_SUBJECT_KIND, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { INSTANCE_LABEL, instanceServes } from "./domains/instance.js";
import { boundRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { EXCEEDED_BOUND } from "@haibun/core/lib/domains/refusal.js";
import { REMEDY, type TRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { CAVEAT_TYPE, CAVEATED_ACTION, HOLDER_KIND, type TOpeningCaveat } from "@haibun/core/lib/domains/caveats.js";
import type { AStepper, TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TStepArgs } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import { ACTUALITY_LEVELS, RECORDED_STATUS, STATUS } from "@haibun/core/lib/domains/protocol.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { aChild, endChild, endingChild } from "./test/children.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { PassThrough } from "node:stream";
import { newActualityId, RPC_PROTOCOL, type THandshake } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { createServer } from "node:http";
import { connect } from "node:net";
import { listenOn } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { OWNER_KEYS_ENV, PEER_SPACE_LABEL, QUORUM_ISSUE, SPACE_FIELD, SPACE_STATUS, statedQuorumOf, type TPeerSpaceRequest } from "./domains/peer-space.js";
import { TEMPLATE_UNREAD } from "./pipelines/peer-spaces.js";
import { INSTANCE_INTERFACE_ENV, INSTANCE_ORIGINS_ENV, INSTANCE_PORT_ENV, RUN_STATE, runStateRefusal } from "./domains/run.js";
import { grantFlags, grantsOf } from "./domains/permission.js";
import { causeInfo } from "@haibun/core/lib/records/derivations/suite-runs.js";

/** The feature each group of these tests holds. */
const FEATURE = "/features/a.feature";
/** The code Node's permission model writes when it refuses a write. */
const ACCESS_DENIED = "ERR_ACCESS_DENIED";

/** Writes a run of the group's config `config` whose one feature ended as `status`, against the digests `v` read, as a run records itself:
 *  into `store` where it is given, as a supervisor records the runs it starts, else into the repository's store. Returns the time it ended. */
const recordOutcome = (v: TVerification, config: string, status: TFeatureRun["status"], store?: IQuadStore) =>
	store === undefined ? recordRun(v, config, status, [{ path: FEATURE, status, steps: 1 }]) : recordRunIn(store, v, config, status, [{ path: FEATURE, status, steps: 1 }]);

/** A child process that has exited, each of whose streams has ended. */
const anExitedChild = (): TSupervisedChild => aChild({ stdout: new PassThrough().end(), stderr: new PassThrough().end(), events: new PassThrough().end(), exitCode: 0 });

/** The names of a held run's records: its key and its host. */
const HELD_NAMING = { key: "1700000000000", hostId: 0 };

/** InstanceStepper with a method that holds a run without a process. The products of the listing, reading, waiting and
 *  stopping steps don't depend on a child process. The feature tests start a real one. */
class SupervisorWithHeldRun extends InstanceStepper {
	hold(run: string, said = "", ended: number | null = null, standing = false) {
		// A held run replaces a forked run in these tests. Its EventEmitter child emits `exit` when the held run ends, as a
		// child process does.
		const child: TSupervisedChild = aChild({ kill: () => child.emit("exit", null) });
		const held: TRun = {
			child,
			tail: new RunTail(RUN_TAIL_CHARS),
			outcome: emptyOutcome(),
			ended,
			waiters: [],
			forkedAt: 0,
			standing,
			recording: new RunRecording(
				() => this.getWorld().shared.getStore(),
				() => recordTime(this.getWorld()),
				HELD_NAMING,
				activeSitePrincipal(this.getWorld()),
				{},
				supervisorPorts.runSubject("/held/config.json", TEST_SUBJECT_KIND.config),
			),
		};
		this.runs.set(run, held);
		held.tail.append(said);
		return { say: (text: string) => held.tail.append(text), sends: (events: string) => this.take(held, events), end: (code: number) => this.endHeld(run, code) };
	}

	private endHeld(run: string, code: number) {
		const held = this.runs.get(run);
		if (!held) return;
		held.ended = code;
		held.child.emit("exit", code);
	}
}

type TResult = { ok: boolean; errorMessage?: string; refused?: TRefusalCause; remedy?: TRemedy };
type TRead = { ok: boolean; errorMessage?: string; products?: z.infer<typeof runReadSchema> };

const read = async (stepper: InstanceStepper, run: string, cursor: number) =>
	(await (stepper.steps.readRun.action as (a: { run: string; cursor: number }) => Promise<TRead>)({ run, cursor })) as TRead;
/** A supervisor that starts a group git doesn't track from a directory of `write`. */
const stepper = (write = [tmpdir()]) => {
	const supervisor = new SupervisorWithHeldRun();
	const world = getDefaultWorld();
	world.options = reachingFiles({ write });
	void supervisor.setWorld(world, []);
	// The supervisor's store reads the types its records hold, which its concerns declare, as a run of features registers them.
	addStepperConcerns(world, [supervisor]);
	return supervisor;
};

/** A line a child writes for the lifecycle event `fields` states. */
const event = (fields: Record<string, unknown>) => `${JSON.stringify({ kind: "lifecycle", timestamp: 1700000000000, ...fields })}\n`;
/** An outside caller that proved no key, which holds what the supervisor's steps require and the read of the outcomes it recorded. */
const UNPROVEN = callerAt({ principal: undefined, held: [...Object.values(SUPERVISOR_CAPABILITIES), readAction(Access.confidential)] });
/** The fields of a step's event that name what the step called. */
const STEP = { type: "step", ...RECORDED_CALL };

/** Ends the feature of `supervisor`, as the executor ends one that passed. */
const endFeature = async (supervisor: InstanceStepper) =>
	await supervisor.cycles.endFeature?.({ featurePath: FEATURE, shouldClose: true, isLast: false, okSoFar: true, continueAfterError: false, thisFeatureOK: true });

describe("a run's tail", () => {
	it("returns only the output after the cursor, and returns the cursor where the next read starts", () => {
		const tail = new RunTail(RUN_TAIL_CHARS);
		tail.append("first line\n");
		const one = tail.since(0);
		expect(one.output).toBe("first line\n");
		tail.append("second line\n");
		expect(tail.since(one.cursor).output, "only what was logged since the last read").toBe("second line\n");
	});

	it("counts the output the tail dropped, so a read from before the kept output returns the dropped count", () => {
		const tail = new RunTail(10);
		for (const chunk of ["01234", "56789", "ABCDE"]) tail.append(chunk);
		const read = tail.since(0);
		expect(read.output, "the tail keeps the most recent output").toBe("56789ABCDE");
		expect(read.dropped, "and counts the five dropped characters").toBe(5);
		expect(read.cursor).toBe(15);
	});

	it("keeps only the end of a single chunk longer than the whole tail", () => {
		const tail = new RunTail(10);
		tail.append("0123456789ABCDE");
		expect(tail.since(0).output).toBe("56789ABCDE");
		expect(tail.since(0).dropped).toBe(5);
	});
});

describe("the instances and runs a process started", () => {
	it("lists each run as running or ended", async () => {
		const s = stepper();
		s.hold("a-run");
		s.hold("an-ended-run", "", 0);
		const shown = await s.steps.showInstances.action();
		expect(shown.products).toEqual({
			instances: [],
			runs: [
				{ run: "a-run", status: "running" },
				{ run: "an-ended-run", status: "ended" },
			],
			total: 0,
			saturated: false,
		});
	});
});

describe("watching a run", () => {
	it("returns the output logged since the given cursor", async () => {
		const s = stepper();
		const { say } = s.hold("a-run", "first line\n");
		const one = await read(s, "a-run", 0);
		expect(one.products?.output).toBe("first line\n");
		say("second line\n");
		const two = await read(s, "a-run", one.products?.cursor ?? 0);
		expect(two.products?.output, "only what was logged since the last read").toBe("second line\n");
		expect(two.products?.status).toBe("running");
	});

	it("returns how a run ended, so a watcher stops watching", async () => {
		const s = stepper();
		const { end } = s.hold("a-run", "done\n");
		end(1);
		const result = await read(s, "a-run", 0);
		expect(result.products?.status).toBe("ended");
		expect(result.products?.exitCode).toBe(1);
	});

	it("refuses to start a run under the name of a run this process holds", async () => {
		const s = stepper();
		s.hold("a-run");
		const result = (await s.steps.startRun.action({ where: aGroup().dir, filter: "f", from: "", port: 8296, run: "a-run", hostId: 0 })) as TResult;
		expect(result.ok).toBe(false);
		expect(result).toMatchObject(runHeldRefusal("a-run"));
	});

	it("gives each run a key later than every key before it, so the names of its records exist before its first event and don't collide", async () => {
		const { dir, config } = aGroup();
		vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(anExitedChild);
		const supervisor = stepper();
		const keys: string[] = [];
		for (const label of ["[one]", "[two]"]) {
			await supervisor.runToEnd([config], dir, label, {});
			keys.push(String(forkedKeys().at(-1)));
		}
		expect(Number(keys[1])).toBeGreaterThan(Number(keys[0]));
		function forkedKeys() {
			return vi.mocked(supervisorPorts.processes.forkCli).mock.calls.map(([, { env }]) => env[KEY_ENV]);
		}
	});

	it("refuses to start a run where the runs that haven't ended reach MAX_RUNNING, without counting a run that ended", async () => {
		const dir = testTempDir("running-bound-");
		nodeFS.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		const s = stepper();
		s.getWorld().moduleOptions[getStepperOptionName(s, "MAX_RUNNING")] = "2";
		s.hold("first");
		s.hold("second");
		s.hold("ended-run", "", 0);
		const start = async () =>
			(await (s.steps.startRun.action as (a: { where: string; filter: string; from: string; port: number; run: string }) => Promise<TResult>)({
				where: dir,
				filter: "",
				from: "",
				port: 0,
				run: "third",
			})) as TResult;
		const refused = await start();
		expect(refused).toMatchObject({ ok: false, ...boundRefusal(EXCEEDED_BOUND.runningRuns, 3, 2, SHOW_INSTANCES) });
	});

	it("starts one of two runs requested at once under one name, or past MAX_RUNNING, and takes neither for a start that is refused", async () => {
		const { dir } = aGroup();
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => aChild());
		const s = stepper();
		s.getWorld().moduleOptions[getStepperOptionName(s, "MAX_RUNNING")] = "1";
		const start = (run: string, from = "") =>
			(s.steps.startRun.action as (a: { where: string; filter: string; from: string; port: number; run: string; hostId: number }) => Promise<TResult>)({
				where: dir,
				filter: "",
				from,
				port: 0,
				run,
				hostId: 0,
			});
		expect(await start("one", path.join(dir, "absent")), "a start from a directory that isn't there").toMatchObject({ ok: false });
		const [first, named, past] = await Promise.all([start("one"), start("one"), start("two")]);
		expect(first).toMatchObject({ ok: true });
		expect(named).toMatchObject(runHeldRefusal("one"));
		expect(past).toMatchObject(boundRefusal(EXCEEDED_BOUND.runningRuns, 2, 1, SHOW_INSTANCES));
		expect(forked).toHaveBeenCalledOnce();
		forked.mockRestore();
	});

	it("refuses a port in use before forking a child, and describes the server on that port", async () => {
		// An operator finds this state after a session ends and its children keep running. A server responds on the
		// requested port. An "address in use" error in the exited child's output doesn't name that server or the remedy.
		const { createServer } = await import("node:http");
		const { writeFileSync } = await import("node:fs");
		const path = await import("node:path");
		const server = createServer((_req, res) => {
			res.statusCode = 404;
			res.end("not haibun");
		});
		await new Promise<void>((resolve) => server.listen(0, resolve));
		const port = (server.address() as { port: number }).port;
		const dir = testTempDir("busy-port-");
		writeFileSync(path.join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		const s = stepper();
		const result = (await (s.steps.startRun.action as (a: { where: string; filter: string; from: string; port: number; run: string }) => Promise<TResult>)({
			where: dir,
			filter: "",
			from: "",
			port,
			run: "r-busy",
		})) as TResult;
		server.close();
		expect(result.ok).toBe(false);
		expect(result).toMatchObject(fieldRefusal("port", portInUseRefusal(port, notHaibunHostSaid(404))));
	});

	it("refuses to read or stop a run this process didn't start, and doesn't return a status for a run that doesn't exist", async () => {
		const s = stepper();
		await expect(read(s, "no-such-run", 0)).rejects.toMatchObject(runUnheldRefusal("no-such-run"));
		await expect((s.steps.stopRun.action as (a: { run: string }) => Promise<TResult>)({ run: "no-such-run" })).rejects.toMatchObject(runUnheldRefusal("no-such-run"));
	});
});

describe("restarting an instance", () => {
	it("refuses a port where this process didn't launch an instance, and doesn't start a new one or reach its steps", async () => {
		await expect((stepper().steps.restartInstance.action as (a: { port: number }) => Promise<TResult>)({ port: 8299 })).rejects.toMatchObject(instanceUnheldRefusal(8299));
		await expect((stepper().steps.reachInstance.action as (a: { port: number }) => Promise<TResult>)({ port: 8299 }), "nor reaches its steps").rejects.toMatchObject(
			instanceUnheldRefusal(8299),
		);
	});

	it("refuses to start from a directory without a config, and names the directory", async () => {
		const missing = path.join(testTempDir("haibun-unwritten-"), "absent");
		const starting = (stepper().steps.startInstance.action as (a: { where: string; port: number; hostId: number }) => Promise<TResult>)({ where: missing, port: 8298, hostId: 9 });
		await expect(starting).rejects.toMatchObject(configMissingRefusal(path.join(missing, "config.json")));
	});

	it("refuses a group git doesn't track outside the directories a step may write, for a feature of this process too", async () => {
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli");
		const [written, beside] = [testTempDir("haibun-written-"), testTempDir("haibun-beside-")];
		for (const dir of [written, beside]) nodeFS.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		nodeFS.symlinkSync(beside, path.join(written, "linked"));
		const supervisor = stepper([written]);
		for (const where of [beside, path.join(beside, "missing"), path.join(written, "linked"), path.join(written, "..", path.basename(beside))])
			await expect(
				runAuthorizedWith(RUN_AUTHORITY, () =>
					(supervisor.steps.startInstance.action as (a: { where: string; port: number; hostId: number }) => Promise<TResult>)({ where, port: 8298, hostId: 9 }),
				),
				where,
			).rejects.toMatchObject(fieldRefusal("where", untrackedPlaceRefusal("start instance", where)));
		expect(forked).not.toHaveBeenCalled();
		forked.mockRestore();
	});

	it("refuses a caller other than the instance itself, one that holds every action too, a config, a waypoint library or a template that git doesn't track, before it forks a child", async () => {
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli");
		const [listed, unlisted] = [aGroup(), testTempDir("haibun-unlisted-")];
		execFileSync("git", ["add", "."], { cwd: listed.dir, env: gitEnv() });
		const config = path.join(unlisted, "config.json");
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: [] }));
		const starting = (where: string) =>
			runInCall(callerAt({ principal: "did:key:zCaller", held: RUN_AUTHORITY }), () =>
				(stepper([]).steps.startInstance.action as (a: { where: string; port: number; hostId: number }) => Promise<TResult>)({ where, port: 8298, hostId: 9 }),
			);
		await expect(starting(unlisted)).rejects.toThrow(untrackedPlaceRefusal("start instance", unlisted));
		await expect(starting(`${listed.dir},${unlisted}`)).rejects.toThrow(untrackedPlaceRefusal("start instance", unlisted));
		const missing = path.join(unlisted, "missing", "config.json");
		await expect(starting(missing), "a refused caller doesn't learn that the host has no such file").rejects.toThrow(untrackedPlaceRefusal("start instance", missing));
		for (const address of [`${SOURCES_PATH}node_modules`, `${SOURCES_PATH}absent`, "@haibun/absent", "@haibun/absent/config.json"])
			await expect(starting(address), "nor which file of the host a source address names, nor which packages it has").rejects.toThrow(
				untrackedPlaceRefusal("start instance", address),
			);
		const added = path.join(listed.dir, "features", "added.feature");
		nodeFS.writeFileSync(added, "Feature: added\n");
		await expect(starting(listed.dir), "a feature written beside the ones git tracks").rejects.toThrow(untrackedPlaceRefusal("start instance", listed.dir));
		expect(forked).not.toHaveBeenCalled();
		forked.mockRestore();
	});

	it("refuses a caller other than the instance itself a group that git tracks in a directory a step may write, since a step can have changed its config", async () => {
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli");
		const { dir } = aGroup();
		execFileSync("git", ["add", "."], { cwd: dir, env: gitEnv() });
		const starting = runInCall(callerAt({ principal: "did:key:zCaller", held: RUN_AUTHORITY }), () =>
			(stepper([dir]).steps.startInstance.action as (a: { where: string; port: number; hostId: number }) => Promise<TResult>)({ where: dir, port: 8298, hostId: 9 }),
		);
		await expect(starting).rejects.toThrow(untrackedPlaceRefusal("start instance", dir));
		expect(forked).not.toHaveBeenCalled();
		forked.mockRestore();
	});
});

describe("a run of statements", () => {
	const LINES = ['given greeting as "hello --once"', 'variable greeting is "hello --once"'];
	const stating = (supervisor: InstanceStepper, where: string) =>
		(supervisor.steps.startRunStating.action as (a: { statements: string[]; where: string; run: string }) => Promise<TResult>)({ statements: LINES, where, run: "asked" });

	it("is started for the instance's own work alone, since its statements run with all of the instance's authority", async () => {
		const { dir } = aGroup();
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli");
		const refused = { ok: false, refused: { field: "statements", issue: STATEMENTS_OF_CALLER_REFUSAL } };
		for (const call of [
			callerAt({ principal: "did:key:zCaller", held: RUN_AUTHORITY }),
			{ ...callOfTest(), callerKind: CALLER_KIND.agent, attributedTo: "example:thinker", held: RUN_AUTHORITY },
		])
			expect(await runInCall(call, () => stating(stepper(), dir))).toMatchObject(refused);
		expect(forked).not.toHaveBeenCalled();
		forked.mockRestore();
	});

	it("starts one child from the config's directory, given each statement as one argument, and holds it as a run", async () => {
		const { dir, config } = aGroup();
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => aChild());
		const supervisor = stepper();
		expect(await stating(supervisor, dir)).toMatchObject({ ok: true, products: { run: "asked", where: dir, filter: "" } });
		const [args, { cwd }] = itemAt(forked.mock.calls, 0);
		expect(cwd).toBe(dir);
		expect(runCommandOf(args, cwd, fileSystem).parsed).toMatchObject({ statements: LINES, configLoc: path.dirname(config), once: false });
		forked.mockRestore();
	});
});

/** Creates a group of features in its own git repository, so its state depends only on its own files. The repository ignores
 *  its .env file and its store of records, as a repository that holds a group does. */
const aGroup = () => {
	const dir = testTempDir("haibun-verified-run-");
	execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
	nodeFS.writeFileSync(path.join(dir, ".gitignore"), `.env\n${path.dirname(RECORDS_STORE_FILE)}/\n`);
	const config = path.join(dir, "config.json");
	nodeFS.writeFileSync(config, JSON.stringify({ steppers: [] }));
	nodeFS.mkdirSync(path.join(dir, "features"));
	nodeFS.writeFileSync(path.join(dir, `.${FEATURE}`), "Feature: a\n");
	return { dir, config };
};

describe("whether a run would repeat the outcome of an earlier run", () => {
	/** The outcome a supervisor reads before it starts a run of `config` with `filter` from `dir`, as startRun reads it. */
	const outcomeAt = async (config: string, dir: string, filter: string, env: NodeJS.ProcessEnv) =>
		recordedOutcome(supervisorPorts, (await launchReadOf(runCommandOf(["-c", config, dir, filter], dir, fileSystem), env, supervisorPorts)).verification);

	it("starts features that haven't run against their present state, and refuses features that have, whether they passed or failed", async () => {
		const { dir, config } = aGroup();
		const env = runEnvironment({}, 0, false, undefined, []);
		expect(await outcomeAt(config, dir, "", env)).toBeUndefined();
		// v() computes the verification that the child would record from the same environment.
		const { options, moduleOptions } = processBaseEnvToOptionsAndErrors(env, new ConfigReader(fileSystem).ofBases([dir]));
		const v = async () =>
			(await verificationOf({
				configPath: config,
				specl: new ConfigReader(fileSystem).ofBases([dir]),
				bases: [dir],
				cwd: dir,
				filter: [],
				options,
				moduleOptions,
				environment: {},
				externalDirectories: [],
				settingText: asStated,
			})) as never;
		await recordOutcome(await v(), config, STATUS.failed);
		expect(await outcomeAt(config, dir, "", env), "a run that failed against this state would fail the same way").toBe("failed");
		await recordOutcome(await v(), config, STATUS.completed);
		expect(await outcomeAt(config, dir, "", env), "the supervisor reads the recorded pass for the same features, state and conditions").toBe("passed");
		expect(await outcomeAt(config, dir, "a", env), "a run narrowed to some of the features is a different run").toBeUndefined();
		nodeFS.writeFileSync(path.join(dir, `.${FEATURE}`), "Feature: a, changed\n");
		expect(await outcomeAt(config, dir, "", env), "a changed dependency makes a new state that doesn't have a recorded outcome").toBeUndefined();
	});

	it("reads the .env file in a run's starting directory where its config states dotenv, as the child does", async () => {
		const { dir, config } = aGroup();
		const env = runEnvironment({}, 0, false, undefined, []);
		const passed = async () => {
			const { options, moduleOptions } = processBaseEnvToOptionsAndErrors(env, new ConfigReader(fileSystem).ofBases([dir]));
			await recordOutcome(
				(await verificationOf({
					configPath: config,
					specl: new ConfigReader(fileSystem).ofBases([dir]),
					bases: [dir],
					cwd: dir,
					filter: [],
					options,
					moduleOptions,
					environment: {},
					externalDirectories: [],
					settingText: asStated,
				})) as never,
				config,
				STATUS.completed,
			);
		};
		const dotenv = path.join(dir, ".env");
		await passed();
		nodeFS.writeFileSync(dotenv, "HAIBUN_O_WEBSERVERSTEPPER_PORT=8399\n");
		expect(await outcomeAt(config, dir, "", env), "a config without dotenv doesn't read the file, so its conditions stay the same").toBe("passed");
		nodeFS.rmSync(dotenv);
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: [], dotenv: true }));
		await passed();
		expect(await outcomeAt(config, dir, "", env)).toBe("passed");
		nodeFS.writeFileSync(dotenv, "HAIBUN_O_WEBSERVERSTEPPER_PORT=8399\n");
		expect(await outcomeAt(config, dir, "", env), "the child would read that file, so its conditions differ from the recorded conditions").toBeUndefined();
	});
});

describe("a suite's run of a config to its end", () => {
	afterEach(() => vi.restoreAllMocks());
	const LABEL = "[tests]";
	const [ACTUALITY] = ACTUALITY_LEVELS;

	/** Runs the group's config with `rest` to its end through a supervisor whose child writes each part of `said` to the stream it names, once
	 *  the part before it is read, and exits with `code`, and returns the exit code, the supervisor, what it forked, and what it printed. */
	const runToEnd = async (
		rest: string[],
		code: number,
		said: (readonly ["events" | "stdout" | "stderr", string])[],
		shell: NodeJS.ProcessEnv = {},
		recorded?: TFeatureRun["status"],
	) => {
		const { dir, config } = aGroup();
		if (recorded !== undefined) await recordOutcome((await launchReadOf(runCommandOf([config], dir, fileSystem), {}, supervisorPorts)).verification as never, config, recorded);
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => endingChild(said, code));
		const printed = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
		const supervisor = stepper();
		const ended = await supervisor.runToEnd([config, ...rest], dir, LABEL, shell);
		const lines = printed.mock.calls.map(([text]) => String(text));
		printed.mockRestore();
		return { ended, supervisor, forked, lines, config, dir };
	};
	const ran = event({ id: ACTUALITY, type: ACTUALITY, stage: "start", status: LEVEL_STATUS.running, in: "/tests" });

	it("forks a child whose steppers this process doesn't read, so the child's launcher states the error, and returns the child's exit", async () => {
		const { ended, forked } = await runToEnd(["--with-steppers", "no-such-stepper"], 1, [["stdout", "the steppers weren't read\n"]]);
		expect(forked).toHaveBeenCalledOnce();
		expect(ended).toBe(1);
	});

	/** The records of the levels a supervisor's store holds. */
	const levelsOf = async (supervisor: InstanceStepper) =>
		await readUpTo(supervisor.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);

	it("prints what a child writes to its standard output, and reads no event from it, since a step may write there what a page or a model stated", async () => {
		const { ended, supervisor, lines } = await runToEnd([], 0, [["stdout", ran]]);
		expect(ended).toBe(0);
		expect(lines).toEqual([`${LABEL} ${ran}`]);
		expect(await levelsOf(supervisor)).toEqual([]);
	});

	it("returns 0 from a child that exits 0, prints its output marked with its label and not its events, and holds the records of its levels", async () => {
		const { ended, supervisor, lines } = await runToEnd([], 0, [
			["events", ran],
			["stdout", "all passed\n"],
		]);
		expect(ended).toBe(0);
		expect(lines).toEqual([`${LABEL} all passed\n`]);
		const records = await levelsOf(supervisor);
		expect(
			records.map((r) => r[SEQ_PATH_FIELD.stepText]),
			"the supervisor's store holds the child's actuality",
		).toEqual(["/tests"]);
	});

	it("returns the child's exit, and the records of its levels hold the digest of the dependencies it read", async () => {
		const ended =
			event({ id: "feat-1", type: "feature", stage: "start", status: LEVEL_STATUS.running, featurePath: FEATURE, featureName: "a" }) +
			event({ id: "feat-1", type: "feature", stage: "end", status: LEVEL_STATUS.completed, featurePath: FEATURE, featureName: "a" }) +
			event({ id: ACTUALITY, type: ACTUALITY, stage: "end", status: LEVEL_STATUS.completed });
		const { ended: exit, supervisor } = await runToEnd([], 0, [["events", `${ran}${ended}`]], {}, STATUS.completed);
		expect(exit).toBe(0);
		const records = await levelsOf(supervisor);
		const actuality = records.find((record) => record[SEQ_PATH_FIELD.actualityLevel] === ACTUALITY);
		expect(JSON.parse(String(actuality?.[SEQ_PATH_FIELD.digest]))).toHaveProperty("sources");
	});

	it("reads an event whole where it arrives in two parts, so the step that failed is recorded", async () => {
		const FAILED = "1.1.1.1";
		const step = { id: FAILED, ...STEP, in: "the page shows a total" };
		const feature = { id: "feat-1", type: "feature", featurePath: FEATURE, featureName: "a" };
		const started = `${ran}${event({ ...feature, stage: "start", status: LEVEL_STATUS.running })}${event({ ...step, stage: "start", status: STATUS.running })}`;
		const ended = event({ ...step, stage: "end", status: STATUS.failed, verdict: "refuted", error: "no total" });
		const { ended: exit, supervisor } = await runToEnd([], 1, [
			["events", started.slice(0, -20)],
			["events", `${started.slice(-20)}${ended}`],
		]);
		expect(exit).toBe(1);
		const records = await levelsOf(supervisor);
		expect(records.find((record) => record[SEQ_PATH_FIELD.stepText] === step.in)).toMatchObject({ [SEQ_PATH_FIELD.error]: "no total" });
	});

	it("fails with the reason where the child writes an event that doesn't read, and the supervisor continues", async () => {
		const unstarted = event({ id: "1.1.1.1", ...STEP, in: "the page shows a total", stage: "end", status: STATUS.failed, verdict: "refuted", error: "no total" });
		const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
		expect((await runToEnd([], 0, [["events", `${ran}${unstarted}`]])).ended, "a child that exits 0 with an event that doesn't read").toBe(1);
		expect(said).toHaveBeenCalledWith(expect.stringContaining(lineNotStartedRefusal("1.1.1.1")));
	});

	it("prints a line for the config as it ends, with the time it took", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		await runToEnd([], 0, [["events", ran]]);
		expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[tests\] \S+ \d+ features ran, 0 steps failed, exit 0, its process took \d+\.\d s$/));
	});

	it("returns 1 from a child that exits 1", async () => {
		expect((await runToEnd([], 1, [["stdout", "a feature failed\n"]])).ended).toBe(1);
	});

	it("forks the config named directly, so the child clears what its config clears, with the command's options and the shell's variables", async () => {
		const { forked, config } = await runToEnd(["a-filter", "--with-steppers", "variables-stepper"], 0, [], { HAIBUN_O_ASTEPPER_SHOWN: "yes" });
		const [args, { env }] = itemAt(forked.mock.calls, 0);
		expect(args).toEqual([config, "a-filter", "--with-steppers", "variables-stepper"]);
		expect(env).toMatchObject({ HAIBUN_O_ASTEPPER_SHOWN: "yes" });
	});

	it("hands the child the verification it read, so the child's launcher doesn't read the dependencies again", async () => {
		const { forked, dir, config } = await runToEnd([], 0, []);
		const [, { env }] = itemAt(forked.mock.calls, 0);
		const handoff = env[VERIFICATION_HANDOFF];
		expect(handoff).toBeDefined();
		const handed = handedOver(String(handoff));
		const read = await launchReadOf(runCommandOf([config], dir, fileSystem), {}, supervisorPorts);
		expect(handed.digest).toEqual(read.verification?.digest);
		expect(handed.file).toBe(read.verification?.file);
	});

	it("hashes the roots of a suite's configs once, through one record of hashed roots that its runs share", async () => {
		const read = vi.spyOn(supervisorPorts.actualities, "verificationOf");
		const first = await runToEnd([], 0, []);
		const [{ config }, supervisor] = [first, first.supervisor];
		vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(anExitedChild);
		await supervisor.runToEnd([config], first.dir, LABEL, {});
		const shared = read.mock.calls.map(([, hashed]) => hashed);
		expect(shared.length).toBeGreaterThan(1);
		expect(shared[0], "the roots a run hashes are held for the next").toHaveProperty("roots");
		expect(new Set(shared).size).toBe(1);
	});

	it("doesn't fork a config given --once whose features each hold as they were when they passed, and returns 0, with a record of the skip", async () => {
		const { dir, config } = aGroup();
		const command = runCommandOf([config, "--once"], dir, fileSystem);
		const supervisor = stepper();
		const own = ownEvidencePorts(supervisor.getWorld().shared.getStore());
		const read = await launchReadOf(command, {}, own);
		const age = await recordOutcome(read.verification as never, config, STATUS.completed, own.ownEvidence);
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli");
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		supervisor.beginSuite("e2e.json");
		expect(await supervisor.runToEnd([config, "--once"], dir, LABEL, {})).toBe(0);
		expect(info).toHaveBeenCalledWith(expect.stringMatching(/^e2e\.json: loaded the steppers and hashed \d+ roots in \d+ repositories in \d+\.\d s$/));
		expect(
			info.mock.calls.findIndex(([line]) => String(line).startsWith("e2e.json: loaded")),
			"the setup is stated before the plan",
		).toBeLessThan(info.mock.calls.findIndex(([line]) => String(line).includes("planned:")));
		expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[tests\] planned: 0 stale, \d+ current$/));
		expect(forked).not.toHaveBeenCalled();
		const store = supervisor.getWorld().shared.getStore();
		const subjects = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testSubject }, MAX_PAGE_ROWS);
		expect(
			subjects.find(({ kind }) => kind === TEST_SUBJECT_KIND.config),
			"the config is a test subject",
		).toMatchObject(supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config));
		const results = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS);
		expect(
			results.filter(({ outcome }) => outcome !== EARL_OUTCOME.passed).map(({ outcome, info }) => [outcome, info]),
			"beside the recorded pass, each feature is untested, and states the cause unchanged with the instant of the actuality compared against",
		).toEqual([[EARL_OUTCOME.untested, causeInfo({ kind: CAUSE.unchanged, age })]]);
		const tests = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testCase }, MAX_PAGE_ROWS);
		expect(tests, "the skip states the feature by the name its run recorded, so both are results of one test case").toHaveLength(1);
	});
});

describe("a start the recorded outcome refuses", () => {
	it("doesn't fork a run whose features have a recorded failure against their present dependencies, and records the skip as a fact of the store", async () => {
		const { dir, config } = aGroup();
		execFileSync("git", ["add", "."], { cwd: dir, env: gitEnv() });
		const supervisor = stepper([]);
		const own = ownEvidencePorts(supervisor.getWorld().shared.getStore());
		const read = await launchReadOf(runCommandOf(["-c", config, dir, ""], dir, fileSystem), runEnvironment({}, 0, false, DEFAULT_HOST_ID, []), own);
		await recordOutcome(read.verification as never, config, STATUS.failed, own.ownEvidence);
		expect(nodeFS.existsSync(String(read.verification?.store)), "the outcome is recorded in the supervisor's own store, and the repository's store isn't written").toBe(false);
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => {
			throw new Error("a recorded outcome refuses this start, so no child forks");
		});
		const start = () =>
			(supervisor.steps.startRun.action as (a: { where: string; filter: string; from: string; port: number; run: string; hostId: number }) => Promise<TResult>)({
				where: dir,
				filter: "",
				from: dir,
				port: 0,
				run: "repeated",
				hostId: 0,
			});
		expect((await runInCall(UNPROVEN, start)).ok).toBe(false);
		expect(forked).not.toHaveBeenCalled();
		const store = supervisor.getWorld().shared.getStore();
		const results = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS);
		expect(results.map(({ outcome }) => outcome).sort(), "the recorded failure, and the skip").toEqual([EARL_OUTCOME.failed, EARL_OUTCOME.untested]);
		const actualities = await readUpTo(store, { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		const performers = actualities.filter(({ actualityLevel }) => actualityLevel === "actuality").map((actuality) => String(actuality[SEQ_PATH_EDGE.performedBy]));
		expect(performers.sort(), "this instance performed the recorded run, and the start of a caller that proved no key").toEqual([
			activeSitePrincipal(supervisor.getWorld()),
			activeSitePrincipal(supervisor.getWorld()),
		]);
	});
});

describe("the inherited options a child leaves unread", () => {
	it("are those its supervisor passed, as passed, which its own config doesn't state, so a mistyped option of its own still warns", () => {
		const env = { HAIBUN_O_PASSED_X: "a", HAIBUN_O_STATED_X: "b", HAIBUN_O_CHANGED_X: "c" };
		const held = { HAIBUN_O_PASSED_X: "a", HAIBUN_O_STATED_X: "b", HAIBUN_O_CHANGED_X: "set apart" };
		const inherited = ["HAIBUN_O_PASSED_X", "HAIBUN_O_STATED_X", "HAIBUN_O_CHANGED_X"];
		expect(unreadInherited(inherited, { HAIBUN_O_STATED_X: "b" }, env, held)).toEqual(["HAIBUN_O_PASSED_X"]);
		expect(unreadInherited(undefined, undefined, env, held), "a process without a supervisor").toEqual([]);
	});
});

describe("what a run is started with", () => {
	it("passes the operating system's variables and the options that declare themselves inherited, and keeps every other variable", () => {
		const shell = {
			PATH: "/usr/bin",
			HOME: "/home/a",
			LC_ALL: "en_CA.UTF-8",
			OPENAI_API_KEY: "a secret",
			OWNER_KEYS: "did:key:owner",
			HAIBUN_SITE_KEY: "did:web:127.0.0.1%3A8411",
			HAIBUN_KEY: "kept",
			HAIBUN_ENV: "A=1",
			HAIBUN_RUN_POLICY: "place a:read",
			HAIBUN_STAY: "always",
			HAIBUN_HOST_ID: "1",
			HAIBUN_ONCE: "true",
			HAIBUN_LOG_LEVEL: "debug",
			HAIBUN_O_WEBSERVERSTEPPER_PORT: "8290",
			HAIBUN_O_WEBSERVERSTEPPER_ORIGINS: "https://a.example",
			HAIBUN_O_GRAPHSTEPPER_PERSIST: "/data",
			HAIBUN_O_WEBPLAYWRIGHT_HEADLESS: "true",
		};
		const inherited = ["HAIBUN_LOG_LEVEL", "HAIBUN_O_WEBPLAYWRIGHT_HEADLESS"];
		expect(runEnvironment(shell, 0, false, undefined, inherited), "a run that ends with its features").toEqual({
			PATH: "/usr/bin",
			HOME: "/home/a",
			LC_ALL: "en_CA.UTF-8",
			HAIBUN_LOG_LEVEL: "debug",
			HAIBUN_O_WEBPLAYWRIGHT_HEADLESS: "true",
			HAIBUN_INHERITED_OPTIONS: "HAIBUN_O_WEBPLAYWRIGHT_HEADLESS",
		});
	});

	it("gives the child its own port, host id and stay, whatever the shell states", () => {
		const shell = { HAIBUN_O_WEBSERVERSTEPPER_PORT: "8290", HAIBUN_STAY: "always", HAIBUN_HOST_ID: "1" };
		expect(runEnvironment(shell, 8331, true, 9, []), "a standing run serves on its port, takes its own host id, and stays up").toEqual({
			HAIBUN_O_WEBSERVERSTEPPER_PORT: "8331",
			HAIBUN_HOST_ID: "9",
			HAIBUN_STAY: "always",
		});
		expect(runEnvironment(shell, 0, false, undefined, []), "a run that ends with its features serves on the ports its features declare").toEqual({});
	});

	it("declares the options a child inherits: the log level and a browser's headless mode", () => {
		expect(inheritedBaseOptionNames()).toEqual(["HAIBUN_LOG_LEVEL"]);
	});
});

/** The step that states a run has ended, called as `until` calls it: in a call whose waits end `limit` milliseconds from now. */
const ended = <T>(s: ReturnType<typeof stepper>, run: string, limit: number): Promise<T> =>
	runAuthorizedWith(RUN_AUTHORITY, () =>
		runBefore(s.getWorld().clock.now() + limit, () => (s.steps.runEnded.action as (a: { run: string; cursor: number }) => Promise<T>)({ run, cursor: 0 })),
	);

describe("waiting for a run", () => {
	it("returns as soon as a run ends, without a further read", async () => {
		const s = stepper();
		const { end } = s.hold("a-run", "working\n");
		const waited = ended<TRead>(s, "a-run", 30_000);
		// The process ends a turn of the event loop after the wait starts, so the wait returns at its end and not at once.
		setImmediate(() => end(0));
		const result = await waited;
		expect(result.products?.status, "the wait returned at exit, not at its timeout").toBe("ended");
		expect(result.products?.exitCode).toBe(0);
	});

	it("fails at the limit, stating that its run is still running", async () => {
		const s = stepper();
		s.hold("a-run", "still going\n");
		const result = await ended<TResult>(s, "a-run", 10);
		expect(result).toMatchObject({ ok: false, ...runStateRefusal("a-run", RUN_STATE.running, RUN_STATE.ended, "InstanceStepper-readRun") });
	});

	it("refuses a call that no until states the limit of, before it waits", () => {
		const s = stepper();
		s.hold("a-run", "still going\n");
		expect(() => (s.steps.runEnded.action as (a: { run: string; cursor: number }) => unknown)({ run: "a-run", cursor: 0 })).toThrow(withoutLimit("the call"));
	});

	it("refuses to wait for a run this process didn't start", async () => {
		const s = stepper();
		const waiting = ended<TResult>(s, "no-such", 1000);
		await expect(waiting).rejects.toMatchObject(runUnheldRefusal("no-such"));
	});
});

describe("a run left standing", () => {
	it("is done when its actuality ends, since its process doesn't exit", async () => {
		const s = stepper();
		const { sends } = s.hold("standing-run", "", null, true);
		const waited = ended<TRead>(s, "standing-run", 30_000);
		sends('{"id":"actuality","timestamp":1,"kind":"lifecycle","stage":"start","status":"running","type":"actuality","in":"/tests"}\n');
		setImmediate(() => sends('{"id":"actuality","timestamp":2,"kind":"lifecycle","stage":"end","status":"completed","type":"actuality"}\n'));
		const result = await waited;
		expect(result.products?.actuality, "the child reported its actuality ended, and its process kept serving").toBe("completed");
		expect(result.products?.status, "the process didn't exit, so it is still running").toBe("running");
	});
});

describe("a run that doesn't stay up", () => {
	it("is done when its process exits, after its actuality ends, so its exit code is read", async () => {
		const s = stepper();
		const { sends, end } = s.hold("a-run");
		const waited = ended<TRead>(s, "a-run", 30_000);
		sends('{"id":"actuality","timestamp":1,"kind":"lifecycle","stage":"start","status":"running","type":"actuality","in":"/tests"}\n');
		sends('{"id":"actuality","timestamp":2,"kind":"lifecycle","stage":"end","status":"completed","type":"actuality"}\n');
		setImmediate(() => end(0));
		const result = await waited;
		expect(result.products?.status, "the wait returned at exit, not when the actuality ended").toBe("ended");
		expect(result.products?.exitCode).toBe(0);
	});
});

describe("the records of a run's levels", () => {
	it("are written in this process's store from a run's moves, and a stopped run's levels that hadn't ended state that they stopped", async () => {
		const s = stepper();
		const { sends } = s.hold("a-run");
		sends(event({ id: "actuality", type: "actuality", stage: "start", status: "running", in: "/tests" }));
		sends(event({ id: "feat-1", type: "feature", stage: "start", status: "running", featurePath: "/features/a.feature", featureName: "a" }));
		sends(event({ id: "0.1.0.1", ...STEP, stage: "start", status: "running", in: "a step" }));
		sends(event({ id: "0.1.0.1", ...STEP, stage: "end", status: "failed", verdict: "refuted", in: "a step", error: "it failed" }));
		sends(event({ id: "feat-1", type: "feature", stage: "end", status: "failed", featurePath: "/features/a.feature", featureName: "a" }));
		sends(event({ id: "feat-2", type: "feature", stage: "start", status: "running", featurePath: "/features/b.feature", featureName: "b" }));
		sends(event({ id: "feat-2.scen-1", type: "scenario", stage: "start", status: "running", scenarioName: "first" }));
		await (s.steps.stopRun.action as (a: { run: string }) => Promise<TResult>)({ run: "a-run" });
		const records = (await readUpTo(s.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS)).sort((a, b) =>
			String(a[SEQ_PATH_FIELD.id]).localeCompare(String(b[SEQ_PATH_FIELD.id])),
		);
		const { key } = HELD_NAMING;
		expect(records.map((r) => [r[SEQ_PATH_FIELD.id], r[SEQ_PATH_FIELD.stepText], r[SEQ_PATH_FIELD.actionStatus], r[SEQ_PATH_EDGE.isPartOf], r[SEQ_PATH_FIELD.error]])).toEqual([
			[`${key}-0`, "/tests", RECORDED_STATUS.stopped, undefined, undefined],
			[`${key}-1.0.1.0`, "a", RECORDED_STATUS.failed, `${key}-0`, "0.1.0.1: a step (it failed)"],
			[`${key}-1.0.1.0.1`, "a step", RECORDED_STATUS.failed, `${key}-1.0.1.0`, "it failed"],
			[`${key}-2.0.2.0`, "b", RECORDED_STATUS.stopped, `${key}-0`, undefined],
			[`${key}-2.0.2.1`, "first", RECORDED_STATUS.stopped, `${key}-2.0.2.0`, undefined],
		]);
		const results = await readUpTo(s.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS);
		expect(results.map(({ outcome }) => outcome).sort(), "each feature's end is asserted, a stopped one as cantTell").toEqual([EARL_OUTCOME.cantTell, EARL_OUTCOME.failed]);
	});

	it("state a performer: the key its caller proved, and this instance for its own call and for an outside caller that proved no key", async () => {
		const { dir } = aGroup();
		execFileSync("git", ["add", "."], { cwd: dir, env: gitEnv() });
		const performerOf = async (called: (start: () => Promise<TResult>) => Promise<TResult>) => {
			const child = aChild({});
			const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => child);
			const s = stepper([]);
			const start = () => (s.steps.startRun.action as (a: Record<string, unknown>) => Promise<TResult>)({ where: dir, filter: "", from: "", port: 0, run: "a-run", hostId: 0 });
			expect(await called(start)).toMatchObject({ ok: true });
			forked.mockRestore();
			child.events.emit("data", event({ id: "actuality", type: "actuality", stage: "start", status: "running", in: "/tests" }));
			await read(s, "a-run", 0);
			const [actuality] = await readUpTo(s.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
			return actuality?.[SEQ_PATH_EDGE.performedBy];
		};
		expect(await performerOf(runAsInstance)).toBe(activeSitePrincipal(getDefaultWorld()));
		expect(await performerOf((start) => runInCall({ ...UNPROVEN, principal: "did:key:zCaller" }, start))).toBe("did:key:zCaller");
		expect(await performerOf((start) => runInCall(UNPROVEN, start))).toBe(activeSitePrincipal(getDefaultWorld()));
	});
});

describe("a run whose child writes an event that can't be read", () => {
	const UNSTARTED = event({ id: "0.1.0.9", ...STEP, stage: "end", status: "failed", verdict: "refuted", in: "a step", error: "it failed" });

	it("has its later events read, fails each read with the reason beside the output, and stops as any other run does, which releases its name", async () => {
		const s = stepper();
		const { sends } = s.hold("a-run");
		sends(`${event({ id: "actuality", type: "actuality", stage: "start", status: "running", in: "/tests" })}${UNSTARTED}`);
		sends(event({ id: "feat-1", type: "feature", stage: "start", status: "running", featurePath: FEATURE, featureName: "a" }));
		const reading = await read(s, "a-run", 0);
		expect(reading).toMatchObject({ ok: false, errorMessage: expect.stringContaining(lineNotStartedRefusal("0.1.0.9")), products: { features: 1 } });
		const stop = s.steps.stopRun.action as (a: { run: string }) => Promise<TResult>;
		expect(await stop({ run: "a-run" })).toMatchObject({ ok: true });
		await expect(stop({ run: "a-run" }), "the name is free").rejects.toMatchObject(runUnheldRefusal("a-run"));
		const records = await readUpTo(s.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		expect(records.map((record) => record[SEQ_PATH_FIELD.actionStatus])).toEqual([RECORDED_STATUS.stopped, RECORDED_STATUS.stopped]);
	});

	it("releases its name as it is stopped where the store refuses a record of its levels, and the stop states that refusal", async () => {
		const s = stepper();
		const { sends } = s.hold("a-run");
		vi.spyOn(s.getWorld().shared.getStore(), "writeMany").mockRejectedValue(new Error("the store is closed"));
		sends(event({ id: "actuality", type: "actuality", stage: "start", status: "running", in: "/tests" }));
		const stop = s.steps.stopRun.action as (a: { run: string }) => Promise<TResult>;
		await expect(stop({ run: "a-run" })).rejects.toThrow("the store is closed");
		await expect(stop({ run: "a-run" })).rejects.toMatchObject(runUnheldRefusal("a-run"));
	});
});

describe("a run's feature filter", () => {
	it("accepts patterns of feature paths and an empty filter, and refuses a part that isn't a regular expression", () => {
		const { schema } = featureFilterDomainDefinition;
		expect(schema.safeParse("graph,a.*b").success).toBe(true);
		expect(schema.safeParse("").success, "an empty filter selects every feature").toBe(true);
		expect(schema.safeParse("graph,*").error?.issues[0]?.message).toBe(FILTER_PART_NOT_REGEX);
	});
});

/** The line of a feature that launches an instance, as the step receives it. */
const LAUNCHING_LINE = { seqPath: [0, 1, 1, 1] };
/** Runs `act` in a model's turn that reads at confidential and holds every action, so what refuses it is the turn alone. */
const inHeldTurn = <T>(act: () => T): T => inPrivateTurn(() => runInCall({ ...callOfTest(), capabilityAction: RUN_AUTHORITY, held: RUN_AUTHORITY }, act));

/** An instance that serves, which has served no request and serves none now. */
const SERVES = (hostId: number): THandshake => ({
	protocol: RPC_PROTOCOL,
	hostId,
	site: "did:key:site",
	actualityId: newActualityId(),
	serving: true,
	lastRequestAt: null,
	requestsInFlight: 0,
});

describe("launching an instance", () => {
	afterEach(() => vi.restoreAllMocks());
	const HOST_ID = 9;
	/** The level of actuality as a whole, whose start and end a child's events state. */
	const [ACTUALITY] = ACTUALITY_LEVELS;
	const STARTED = { id: ACTUALITY, type: ACTUALITY, stage: "start", status: LEVEL_STATUS.running, in: "/service" };

	/** Starts an instance of a directory and the waypoint libraries `named` after it, whose child writes what a test sends on its
	 *  output and doesn't exit, and whose handshake `begin` returns. */
	const launching = (begin: () => Promise<THandshake>, named = (_where: string): string[] => []) => launchingBy(stepper(), begin, named);
	/** Starts an instance as `launching` does, through `supervisor`. */
	const launchingBy = (supervisor: SupervisorWithHeldRun, begin: () => Promise<THandshake>, named: (where: string) => string[]) => {
		const events = new PassThrough();
		const child = aChild({ events });
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockReturnValue(child);
		vi.spyOn(supervisorPorts.hosts, "begin").mockImplementation(begin);
		const where = testTempDir("haibun-launch-");
		nodeFS.writeFileSync(path.join(where, "config.json"), JSON.stringify({ steppers: [] }));
		const action = supervisor.steps.startInstance.action as (a: { where: string; port: number; hostId: number }, step: { seqPath: number[] }) => Promise<TResult>;
		const started = action({ where: [where, ...named(where)].join(","), port: 8297, hostId: HOST_ID }, LAUNCHING_LINE);
		return { started, where, forked, sends: (fields: Record<string, unknown>) => events.write(event(fields)), child };
	};
	const notListening = () => Promise.reject(new Error("connect ECONNREFUSED"));

	it("refuses a child whose step fails before it serves, naming the step and its message, without waiting for a deadline", async () => {
		const { started, sends, where } = launching(notListening);
		sends(STARTED);
		sends({ id: "0.1.0.1", ...STEP, stage: "start", status: "running", in: "index the files in t" });
		sends({ id: "0.1.0.1", ...STEP, stage: "end", status: "failed", verdict: "refuted", in: "index the files in t", error: "t doesn't exist" });
		expect((await started).errorMessage).toContain(instanceFailedRefusal(where, "0.1.0.1: index the files in t (t doesn't exist)"));
	});

	it("reads the events after one that can't be read, so an instance's output doesn't end its supervisor", async () => {
		const { started, sends, where } = launching(notListening);
		sends(STARTED);
		expect(() => sends({ id: "0.1.0.9", ...STEP, stage: "end", status: "failed", verdict: "refuted", in: "a step", error: "it failed" })).not.toThrow();
		sends({ id: ACTUALITY, type: ACTUALITY, stage: "end", status: LEVEL_STATUS.completed });
		const { errorMessage } = await started;
		expect(errorMessage).toContain(instanceFeaturesEndedRefusal(where, ""));
		expect(errorMessage, "the reason, beside the child's error output").toContain(lineNotStartedRefusal("0.1.0.9"));
	});

	it("refuses a child that doesn't respond within BEGIN_WITHIN_MS, as the world's clock reads it, and names the option", async () => {
		const supervisor = stepper();
		const world = supervisor.getWorld();
		let at = 0;
		world.clock = { ...world.clock, now: () => at, wait: (ms) => ((at += ms), Promise.resolve()) };
		world.moduleOptions = { ...world.moduleOptions, [getStepperOptionName(supervisor, "BEGIN_WITHIN_MS")]: "900" };
		const { started, sends } = launchingBy(supervisor, notListening, () => []);
		sends(STARTED);
		expect((await started).errorMessage).toContain(beginWithinRefusal(900));
	});

	it("refuses a child a signal ended before it served, naming the signal, without waiting for a deadline", async () => {
		const { started, where, child } = launching(notListening);
		endChild(child, "SIGKILL");
		expect((await started).errorMessage).toContain(instanceExitedRefusal(where, "SIGKILL", ""));
	});

	it("refuses a port where another process responds, before it forks a child, whatever host id that process states", async () => {
		vi.spyOn(supervisorPorts.processes, "occupant").mockResolvedValue("another instance");
		const { started, forked } = launching(() => Promise.resolve(SERVES(HOST_ID)));
		expect(await started).toMatchObject(fieldRefusal("port", portInUseRefusal(8297, "another instance")));
		expect(forked).not.toHaveBeenCalled();
	});

	it("doesn't fork a child for a start still in progress when its feature ends, since only the end of a feature terminates its children", async () => {
		const supervisor = stepper();
		const probed = Promise.withResolvers<string | undefined>();
		const occupant = vi.spyOn(supervisorPorts.processes, "occupant").mockReturnValue(probed.promise);
		const terminated = Promise.withResolvers<void>();
		vi.spyOn(supervisorPorts.processes, "terminate").mockReturnValue(terminated.promise);
		supervisor.hold("a-run");
		const serves = () => Promise.resolve(SERVES(HOST_ID));
		const before = launchingBy(supervisor, serves, () => []);
		const run = (supervisor.steps.startRun.action as (a: Record<string, unknown>) => Promise<TResult>)({
			where: before.where,
			filter: "",
			from: "",
			port: 8298,
			run: "b-run",
			hostId: HOST_ID,
		});
		const ending = endFeature(supervisor);
		const during = launchingBy(supervisor, serves, () => []);
		probed.resolve(undefined);
		const refused = { ok: false, ...fieldRefusal("port", STARTED_FEATURE_ENDED) };
		expect(await before.started, "an instance whose port was probed as the feature ended").toMatchObject(refused);
		expect(await run, "a run").toMatchObject(refused);
		expect(await during.started, "an instance asked for while the feature's children end").toMatchObject(refused);
		terminated.resolve();
		await ending;
		expect(during.forked).not.toHaveBeenCalled();
		occupant.mockResolvedValue(undefined);
		expect(await launchingBy(supervisor, serves, () => []).started, "the next feature's start").toMatchObject({ ok: true });
	});

	it("refuses a child whose features end before it serves", async () => {
		const { started, sends, where } = launching(notListening);
		sends(STARTED);
		sends({ id: ACTUALITY, type: ACTUALITY, stage: "end", status: LEVEL_STATUS.completed });
		expect((await started).errorMessage).toContain(instanceFeaturesEndedRefusal(where, ""));
	});

	describe("the bases a child reads", () => {
		const LIBRARY = "@haibun/launched-library";
		const EXPORT = `${LIBRARY}/waypoints`;
		/** Installs the library in the directory `where`. */
		const installed = (where: string) => {
			const at = path.join(where, "node_modules", LIBRARY);
			nodeFS.mkdirSync(at, { recursive: true });
			nodeFS.writeFileSync(path.join(at, "package.json"), JSON.stringify({ name: LIBRARY, exports: { "./waypoints": "./waypoints" } }));
		};
		const argsOf = (where: string) => {
			const bases = [where, path.join(where, "node_modules", LIBRARY, "waypoints"), path.join(where, "own-waypoints")];
			return ["-c", path.join(where, "config.json"), OPTIONS_END, bases.join(",")];
		};

		it("are its directory and the waypoint libraries named after it, a package's found from that directory", async () => {
			const { started, where, forked } = launching(
				() => Promise.resolve(SERVES(HOST_ID)),
				(at) => {
					installed(at);
					return [EXPORT, path.join(at, "own-waypoints")];
				},
			);
			await started;
			expect(forked.mock.calls[0]?.[0]).toEqual(argsOf(where));
		});

		it("are those its config states where the call names the config alone, as a run of that config from a command line reads them", async () => {
			const { started, where, forked } = launching(
				() => Promise.resolve(SERVES(HOST_ID)),
				(at) => {
					installed(at);
					nodeFS.writeFileSync(path.join(at, "config.json"), JSON.stringify({ steppers: [], bases: [".", EXPORT, "own-waypoints"] }));
					return [];
				},
			);
			await started;
			expect(forked.mock.calls[0]?.[0]).toEqual(argsOf(where));
		});
	});

	it("returns the instance once its handshake states that it serves", async () => {
		const { started } = launching(() => Promise.resolve(SERVES(HOST_ID)));
		expect(await started).toMatchObject({ ok: true, products: { url: "http://localhost:8297", site: "did:key:site", hostId: HOST_ID } });
	});

	const ORIGIN = "http://localhost:8297";
	/** The assertions of the waypoint an instance at `ORIGIN` proves, as the supervisor's store holds them, with the outcome of each result. */
	const assertedServes = async (supervisor: InstanceStepper) => {
		const store = supervisor.getWorld().shared.getStore();
		const tests = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testCase }, MAX_PAGE_ROWS);
		const results = await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS);
		return { tests: tests.map(({ id }) => id), outcomes: results.map(({ outcome }) => outcome) };
	};

	it("writes the verdict of the waypoint an instance proves from its handshake, and the instance's record", async () => {
		const supervisor = stepper();
		const { started } = launchingBy(
			supervisor,
			() => Promise.resolve(SERVES(HOST_ID)),
			() => [],
		);
		expect(await started).toMatchObject({ ok: true });
		expect(await assertedServes(supervisor)).toEqual({ tests: [waypointTestCase(instanceServes(ORIGIN)).id], outcomes: [EARL_OUTCOME.passed] });
		const instances = await readUpTo(supervisor.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: INSTANCE_LABEL }, MAX_PAGE_ROWS);
		expect(instances.map(({ origin, hostId, site }) => ({ origin, hostId, site }))).toEqual([{ origin: ORIGIN, hostId: HOST_ID, site: "did:key:site" }]);
	});

	it("returns a refuted refusal with the field to correct where the handshake states another host id, and writes the failed verdict without an instance record", async () => {
		const supervisor = stepper();
		const { started } = launchingBy(
			supervisor,
			() => Promise.resolve(SERVES(HOST_ID + 1)),
			() => [],
		);
		const result = await started;
		expect(result).toMatchObject({ ok: false, remedy: { do: "edit", field: "port" } });
		expect(await assertedServes(supervisor)).toEqual({ tests: [waypointTestCase(instanceServes(ORIGIN)).id], outcomes: [EARL_OUTCOME.failed] });
		const instances = await readUpTo(supervisor.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: INSTANCE_LABEL }, MAX_PAGE_ROWS);
		expect(instances).toEqual([]);
	});

	it("writes no verdict on the process that serves at a port where it starts no instance", async () => {
		vi.spyOn(supervisorPorts.processes, "occupant").mockResolvedValue("another instance");
		const supervisor = stepper();
		const { started } = launchingBy(
			supervisor,
			() => Promise.resolve(SERVES(HOST_ID)),
			() => [],
		);
		expect(await started).toMatchObject({ ok: false });
		expect(await assertedServes(supervisor)).toEqual({ tests: [], outcomes: [] });
	});

	it("refuses an instance whose handshake states another host id than the one it was given, and names the port to correct", async () => {
		const { started } = launching(() => Promise.resolve(SERVES(HOST_ID + 1)));
		expect(await started).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "port" }, remedy: { do: REMEDY.edit, field: "port" } });
	});

	it("starts instances together, each forked before any serves, and returns each once every one serves", async () => {
		const LAUNCHES = [
			{ port: 8295, hostId: 12 },
			{ port: 8296, hostId: 13 },
		];
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => aChild());
		// An instance serves once each instance is forked, so a start that waited for one before it forked the next wouldn't return.
		vi.spyOn(supervisorPorts.hosts, "begin").mockImplementation((origin) => {
			const launch = LAUNCHES.find(({ port }) => origin === `http://localhost:${port}`);
			if (launch === undefined || forked.mock.calls.length < LAUNCHES.length) return Promise.reject(new Error("connect ECONNREFUSED"));
			return Promise.resolve(SERVES(launch.hostId));
		});
		const where = testTempDir("haibun-launch-together-");
		nodeFS.writeFileSync(path.join(where, "config.json"), JSON.stringify({ steppers: [] }));
		const action = stepper().steps.startInstances.action as (a: { launches: { where: string; port: number; hostId: number }[] }, step: { seqPath: number[] }) => Promise<TResult>;
		const started = await action({ launches: LAUNCHES.map((launch) => ({ where, ...launch })) }, LAUNCHING_LINE);
		expect(started).toMatchObject({ ok: true, products: { instances: LAUNCHES.map(({ port, hostId }) => ({ url: `http://localhost:${port}`, hostId })), total: 2 } });
	});
});

describe("a start under a capability's caveats", () => {
	afterEach(() => vi.restoreAllMocks());
	const PORTS: TOpeningCaveat = { type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 };
	const [INSIDE, OUTSIDE, HOST_ID] = [8050, 8461, 9];
	/** What a refusal states of a start that `caveat` doesn't admit. */
	const refusedBy = (caveat: TOpeningCaveat, stated: string) => caveatRefusal(CAVEATED_ACTION.spawn, caveat, stated);
	/** A supervisor whose children serve once they are forked, the calls of its processes, and a directory whose config states `moduleOptions`. */
	const supervising = (moduleOptions: Record<string, string> = {}) => {
		const supervisor = stepper([]);
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => aChild());
		const probed = vi.spyOn(supervisorPorts.processes, "occupant").mockResolvedValue(undefined);
		const terminated = vi.spyOn(supervisorPorts.processes, "terminate").mockResolvedValue();
		vi.spyOn(supervisorPorts.hosts, "begin").mockResolvedValue(SERVES(HOST_ID));
		vi.spyOn(supervisorPorts, "isTrackedPlace").mockReturnValue(true);
		const where = testTempDir("haibun-caveated-");
		nodeFS.writeFileSync(path.join(where, "config.json"), JSON.stringify({ steppers: [], moduleOptions }));
		return { supervisor, forked, probed, terminated, where };
	};
	/** The line each call is of, since a launch records its verdict by its line. */
	let line = 0;
	/** Runs the step `name` of `supervisor` with `args`, as a call of a capability that allows it under `caveat` where one is stated. */
	const calling = (supervisor: AStepper, name: string, args: TStepArgs, caveat?: TOpeningCaveat): Promise<TResult> => {
		const action = supervisor.steps[name]?.action;
		if (action === undefined) throw new Error(`the supervisor has no step ${name}`);
		const held = [...Object.values(SUPERVISOR_CAPABILITIES), CAVEATED_ACTION.spawn];
		line += 1;
		const run = () => action(args, { seqPath: [0, 1, 1, line] } as TFeatureStep) as Promise<TResult>;
		return caveat === undefined ? runInCall(callerAt({ principal: "did:key:zCaller", held }), run) : underCaveat(caveat, held, run);
	};

	it("is refused for the interface its config states, before its port is probed or a child is forked", async () => {
		const { supervisor, forked, probed, where } = supervising({ [INSTANCE_INTERFACE_ENV]: "0.0.0.0" });
		await expect(calling(supervisor, "startInstance", { where, port: INSIDE, hostId: HOST_ID }, LOOPBACK_CAVEAT)).rejects.toMatchObject(
			refusedBy(LOOPBACK_CAVEAT, `0.0.0.0:${INSIDE}`),
		);
		expect([...forked.mock.calls, ...probed.mock.calls]).toEqual([]);
		const { supervisor: admitting, where: unstated } = supervising();
		expect(await calling(admitting, "startInstance", { where: unstated, port: INSIDE, hostId: HOST_ID }, LOOPBACK_CAVEAT), "a config that states no interface").toMatchObject({
			ok: true,
		});
	});

	it("is refused as a restart before the instance it replaces is terminated", async () => {
		const { supervisor, terminated, where } = supervising();
		expect(await calling(supervisor, "startInstance", { where, port: OUTSIDE, hostId: HOST_ID })).toMatchObject({ ok: true });
		await expect(calling(supervisor, "restartInstance", { port: OUTSIDE }, PORTS)).rejects.toMatchObject(refusedBy(PORTS, `${OUTSIDE}`));
		expect(terminated).not.toHaveBeenCalled();
		expect(await calling(supervisor, "restartInstance", { port: OUTSIDE }), "the instance is still held").toMatchObject({ ok: true });
	});

	it("is refused for one instance of several before any of them starts", async () => {
		const { supervisor, forked, where } = supervising();
		const launches = [INSIDE, OUTSIDE].map((port) => ({ where, port, hostId: HOST_ID }));
		await expect(calling(supervisor, "startInstances", { launches }, PORTS)).rejects.toMatchObject(refusedBy(PORTS, `${OUTSIDE}`));
		expect(forked).not.toHaveBeenCalled();
	});

	it("is refused as a run for the port its config states, where the call leaves the port to the config, and for a port neither states", async () => {
		const asked = { filter: "", from: "", port: 0, hostId: 0 };
		const { supervisor, forked, where } = supervising({ [INSTANCE_PORT_ENV]: `${OUTSIDE}` });
		await expect(calling(supervisor, "startRun", { ...asked, where, run: "stated" }, PORTS)).rejects.toMatchObject(refusedBy(PORTS, `${OUTSIDE}`));
		const { supervisor: another, where: unstated } = supervising();
		await expect(calling(another, "startRun", { ...asked, where: unstated, run: "unstated" }, PORTS), "any free port").rejects.toMatchObject(refusedBy(PORTS, "0"));
		expect(forked).not.toHaveBeenCalled();
	});
});

describe("a start in a model's turn that reads above unrestricted", () => {
	afterEach(() => vi.restoreAllMocks());

	it("is refused for each step that starts a haibun process, before one is forked or ended", async () => {
		const supervisor: AStepper = stepper([]);
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => aChild());
		const terminated = vi.spyOn(supervisorPorts.processes, "terminate").mockResolvedValue();
		vi.spyOn(supervisorPorts.processes, "occupant").mockResolvedValue(undefined);
		vi.spyOn(supervisorPorts.hosts, "begin").mockResolvedValue(SERVES(9));
		vi.spyOn(supervisorPorts, "isTrackedPlace").mockReturnValue(true);
		const where = testTempDir("haibun-turn-start-");
		nodeFS.writeFileSync(path.join(where, "config.json"), JSON.stringify({ steppers: [] }));
		const [port, hostId] = [8051, 9];
		const run = (name: string, args: TStepArgs) => {
			const action = supervisor.steps[name]?.action;
			if (action === undefined) throw new Error(`the supervisor has no step ${name}`);
			return action(args, { seqPath: [0, 1, 1, 1] } as TFeatureStep) as Promise<TResult>;
		};
		expect(await runInCall(callerAt({ principal: undefined, held: RUN_AUTHORITY }), () => run("startInstance", { where, port, hostId }))).toMatchObject({ ok: true });
		forked.mockClear();
		const starts: [string, TStepArgs][] = [
			["startInstance", { where, port: port + 1, hostId }],
			["startInstances", { launches: [{ where, port: port + 1, hostId }] }],
			["restartInstance", { port }],
			["startRun", { where, filter: "", from: "", port: 0, hostId: 0, run: "matching" }],
		];
		for (const [name, args] of starts)
			await expect(
				inHeldTurn(() => run(name, args)),
				name,
			).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.sendsAbove } });
		expect([forked.mock.calls, terminated.mock.calls]).toEqual([[], []]);
	});
});

describe("provisioning a peer space", () => {
	afterEach(() => vi.restoreAllMocks());
	const [KEIKO, TAMPOPO] = ["did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK", "did:key:z6MkfrQREj6ptzHkmGc9ky7Q5EbYsdYdZ3drC6iXk9gjUJxa"];
	const HOST_ID = 21;
	const IDLE_SECONDS = 2;
	/** The request `space` with a quorum of two persons. */
	const ofTwo = (space: TPeerSpaceRequest): TPeerSpaceRequest => ({ ...space, quorum: 2, attesterKinds: [HOLDER_KIND.person] });
	type TProvision = (a: { space: TPeerSpaceRequest; template: string }) => Promise<TResult & { products?: Record<string, unknown>; refused?: Record<string, unknown> }>;
	type TListing = { ok: boolean; products: { instances: { label: string; status: string }[] } };

	/** A supervisor whose SPACES_DIR is a directory of its own, with a template beside it whose config lists no stepper, whose forked
	 *  children each write nothing and don't exit, and whose handshakes `served` states of the space's web server. */
	const supervising = (port: number) => {
		const supervisor = stepper();
		const world = supervisor.getWorld();
		let at = Date.parse("2026-12-06T12:00:00Z");
		world.clock = { ...world.clock, now: () => at };
		const root = testTempDir("haibun-spaces-");
		const [spacesDir, templateDir] = [path.join(root, "spaces"), path.join(root, "template")];
		const template = path.join(templateDir, "space.base.json");
		nodeFS.mkdirSync(templateDir);
		nodeFS.writeFileSync(template, JSON.stringify({ steppers: [] }));
		world.moduleOptions = {
			...world.moduleOptions,
			[getStepperOptionName(supervisor, "SPACES_DIR")]: spacesDir,
			[getStepperOptionName(supervisor, "IDLE_STOP_SECONDS")]: String(IDLE_SECONDS),
		};
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => aChild());
		const terminated = vi.spyOn(supervisorPorts.processes, "terminate").mockResolvedValue();
		// What the space's web server states of itself: no request served yet, and none in flight until a test puts one there.
		const served = { lastRequestAt: null as string | null, requestsInFlight: 0 };
		vi.spyOn(supervisorPorts.hosts, "begin").mockImplementation(async () => ({
			protocol: RPC_PROTOCOL,
			hostId: HOST_ID,
			site: "did:key:site",
			actualityId: newActualityId(),
			serving: true,
			lastRequestAt: served.lastRequestAt,
			requestsInFlight: served.requestsInFlight,
		}));
		const space: TPeerSpaceRequest = {
			name: "dessert-review",
			ownerKeys: [KEIKO, TAMPOPO],
			origins: [`http://localhost:${port}`],
			quorum: 1,
			attesterKinds: [],
			agentKeys: [],
			port,
			hostId: HOST_ID,
		};
		const provision = (request: TPeerSpaceRequest = space) => (supervisor.steps.provisionSpace.action as TProvision)({ space: request, template });
		const listing = async () => (await (supervisor.steps.showInstances.action as () => Promise<TListing>)()).products.instances;
		const recorded = async () => readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: PEER_SPACE_LABEL }, MAX_PAGE_ROWS);
		return { supervisor, world, spacesDir, template, templateDir, space, forked, terminated, provision, listing, recorded, served, pass: (ms: number) => (at += ms) };
	};

	it("starts a child in the space's directory, whose config extends the template's and states its owners, origins and port", async () => {
		const { spacesDir, templateDir, forked, provision, recorded } = supervising(8461);
		const started = await provision();
		expect(started).toMatchObject({ ok: true, products: { url: "http://localhost:8461", site: "did:key:site", hostId: HOST_ID } });
		const dir = path.join(spacesDir, "dessert-review");
		const [args, options] = forked.mock.calls[0] ?? [];
		expect(args).toEqual(["-c", path.join(dir, "config.json"), OPTIONS_END, templateDir]);
		expect(options?.cwd).toBe(dir);
		expect(options?.env.TMPDIR, "the child's scratch is its own").toBe(path.join(dir, "tmp"));
		// The child reads its command line as its launcher does: its owners and origins from its config's environment, and its port.
		const read = await runStartOf(runCommandOf(args ?? [], dir, fileSystem), {}, supervisorPorts);
		expect(read.env[OWNER_KEYS_ENV]).toBe(`${KEIKO},${TAMPOPO}`);
		expect(read.stated.moduleOptions).toMatchObject({ [INSTANCE_ORIGINS_ENV]: "http://localhost:8461", [INSTANCE_PORT_ENV]: "8461" });
		expect(
			(await recorded()).map(({ status, dataDirectory }) => [status, dataDirectory]),
			"a read of the space leaves its directory out",
		).toEqual([[SPACE_STATUS.serving, undefined]]);
		expect((await runReadingHostFields(recorded)).map(({ dataDirectory }) => dataDirectory)).toEqual([dir]);
	});

	it("confines the child's writes to its directory under Node's permission model, so a write beside it is refused", async () => {
		const { spacesDir, provision } = supervising(8462);
		await provision();
		const dir = path.join(spacesDir, "dessert-review");
		const grants = grantsOf({
			configDir: dir,
			clears: [],
			writes: [],
			directories: { read: [], write: [] },
			hosts: [],
			serves: false,
			codeRoots: [],
			scratch: [path.join(dir, "tmp")],
			stores: [],
			declared: [],
		});
		const writes = (file: string) => () =>
			execFileSync(process.execPath, [...grantFlags(grants), "-e", `require("node:fs").writeFileSync(${JSON.stringify(file)}, "x")`], { stdio: "pipe" });
		expect(writes(path.join(dir, "graph")), "a write in its directory").not.toThrow();
		expect(writes(path.join(spacesDir, "another-space")), "a write beside its directory").toThrow(ACCESS_DENIED);
	});

	it("refuses a space without SPACES_DIR, a template that isn't a config file that is there, a quorum its template's steppers don't declare, and a space that serves", async () => {
		const { supervisor, world, space, templateDir, provision } = supervising(8463);
		expect((await provision(ofTwo(space))).refused).toEqual({ cause: REFUSAL_CAUSE.invalid, field: SPACE_FIELD.quorum, issue: QUORUM_ISSUE.undeclared });
		for (const named of [path.join(templateDir, "nowhere.json"), templateDir])
			expect(await (supervisor.steps.provisionSpace.action as TProvision)({ space, template: named }), named).toMatchObject({
				refused: { cause: REFUSAL_CAUSE.invalid, field: SPACE_FIELD.template, issue: TEMPLATE_UNREAD },
			});
		await provision();
		expect((await provision()).refused).toMatchObject({ cause: REFUSAL_CAUSE.lifecycle, state: SPACE_STATUS.serving, requires: [SPACE_STATUS.stopped] });
		world.moduleOptions = Object.fromEntries(Object.entries(world.moduleOptions).filter(([name]) => name !== getStepperOptionName(supervisor, "SPACES_DIR")));
		expect((await provision({ ...space, name: "other" })).refused).toEqual({ cause: REFUSAL_CAUSE.invalid, field: "SPACES_DIR", issue: "unstated" });
	});

	it("refuses a space outside a caveat of its call before it writes the space's directory, so a provision without that caveat starts the space", async () => {
		const { world, spacesDir, forked, provision } = supervising(8466);
		world.options = reachingFiles({ write: [] });
		const held = [...Object.values(SUPERVISOR_CAPABILITIES), CAVEATED_ACTION.spawn];
		vi.spyOn(supervisorPorts, "isTrackedPlace").mockReturnValue(true);
		const ports: TOpeningCaveat = { type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 };
		await expect(underCaveat(ports, held, () => provision())).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.spawn, ports, "8466"));
		expect([nodeFS.existsSync(spacesDir), forked.mock.calls.length]).toEqual([false, 0]);
		expect(await provision()).toMatchObject({ ok: true });
	});

	it("refuses a space in a model's turn that reads above unrestricted, before it writes the space's directory", async () => {
		vi.spyOn(supervisorPorts, "isTrackedPlace").mockReturnValue(true);
		const { world, spacesDir, forked, provision } = supervising(8467);
		world.options = reachingFiles({ write: [] });
		await expect(inHeldTurn(() => provision())).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.sendsAbove } });
		expect([nodeFS.existsSync(spacesDir), forked.mock.calls.length]).toEqual([false, 0]);
	});

	it("writes the option a template's stepper declares for the space's quorum", async () => {
		const { spacesDir, space, provision } = supervising(8464);
		class QuorumStepper extends InstanceStepper {
			options = { ...new InstanceStepper().options, QUORUM: { base: OPTION_CATEGORY.run, desc: "a quorum", default: "1", parse: (input: string) => ({ result: input }) } };
		}
		vi.spyOn(supervisorPorts, "steppers").mockResolvedValue([QuorumStepper]);
		await provision(ofTwo(space));
		const config = JSON.parse(nodeFS.readFileSync(path.join(spacesDir, "dessert-review", "config.json"), "utf-8"));
		expect(config.moduleOptions).toMatchObject({ [getStepperOptionName(new QuorumStepper(), "QUORUM")]: JSON.stringify(statedQuorumOf(ofTwo(space))) });
	});

	it("stops a space idle for IDLE_STOP_SECONDS, responds 503 with Retry-After at its port, and starts it once for concurrent requests", async () => {
		const port = await freePort();
		const { supervisor, space, forked, terminated, provision, listing, recorded, served, pass } = supervising(port);
		await provision();
		await supervisor.tickSpaces();
		expect(await listing(), "a space that just began serving isn't idle").toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.serving }));
		// A request the space's server is still serving spares it, however long past its idle time the tick falls: stopping then cuts a
		// response short, and the page that made the request reads a failure where its record should be.
		pass(IDLE_SECONDS * 1000);
		served.requestsInFlight = 1;
		await supervisor.tickSpaces();
		expect(terminated, "a space serving a request isn't stopped").not.toHaveBeenCalled();
		expect(await listing()).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.serving }));
		served.requestsInFlight = 0;
		await supervisor.tickSpaces();
		expect(terminated).toHaveBeenCalledOnce();
		expect(await listing()).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.stopped }));
		expect((await recorded()).map(({ status }) => status)).toEqual([SPACE_STATUS.stopped]);
		// The first request's wake closes the listener, so a request that reaches the port after it is refused there, and requests again.
		const requested = await Promise.allSettled(Array.from({ length: 5 }, () => fetch(`http://127.0.0.1:${port}/shu`)));
		const responses = requested.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
		expect(responses.length).toBeGreaterThan(0);
		expect(responses.map(({ status, headers }) => [status, headers.get("retry-after")])).toEqual(responses.map(() => [503, "2"]));
		await vi.waitFor(async () => expect(await listing()).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.serving })));
		expect(forked, "the first start and one start for every request while it starts").toHaveBeenCalledTimes(2);
		const probe = createServer();
		await expect(listenOn(probe, "a probe of the space's port", port, LOOPBACK_INTERFACE), "the wake listener closed before the child started").resolves.toBe(port);
		probe.close();
	});

	it("stops a space it provisioned without holding its port for a wake, so a provision naming other owners starts it again, and refuses a space it didn't provision or that isn't serving", async () => {
		const port = await freePort();
		const { supervisor, space, forked, terminated, provision, listing } = supervising(port);
		const held = vi.spyOn(supervisorPorts.wakes, "hold");
		const stop = (name: string) => (supervisor.steps.stopSpace.action as (a: { space: string }) => Promise<TResult & { refused?: Record<string, unknown> }>)({ space: name });
		const unheld = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PEER_SPACE_LABEL, id: space.name } };
		expect((await stop(space.name)).refused, "a space this process didn't provision").toEqual(unheld);
		await provision();
		expect(await stop(space.name)).toMatchObject({ ok: true });
		expect(held, "a space stopped by a step doesn't hold its port for a wake").not.toHaveBeenCalled();
		const probe = createServer();
		await expect(listenOn(probe, "a probe of the stopped space's port", port, LOOPBACK_INTERFACE), "nothing listens at the stopped space's port").resolves.toBe(port);
		probe.close();
		expect(await listing()).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.stopped }));
		expect(terminated).toHaveBeenCalledOnce();
		expect((await stop(space.name)).refused, "a stopped space").toMatchObject({ cause: REFUSAL_CAUSE.lifecycle, state: SPACE_STATUS.stopped, requires: [SPACE_STATUS.serving] });
		expect(await provision({ ...space, ownerKeys: [TAMPOPO] }), "the space with the owners the operator names").toMatchObject({ ok: true });
		expect(forked).toHaveBeenCalledTimes(2);
		expect(await listing()).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.serving }));
	});

	it("stops an idle space, and one the ticker is stopping, so a request to its port doesn't start it", async () => {
		const port = await freePort();
		const { supervisor, space, forked, terminated, provision, listing, pass } = supervising(port);
		const stop = () => (supervisor.steps.stopSpace.action as (a: { space: string }) => Promise<TResult>)({ space: space.name });
		const goesIdle = async () => {
			expect(await provision()).toMatchObject({ ok: true });
			await supervisor.tickSpaces();
			pass(IDLE_SECONDS * 1000);
			return supervisor.tickSpaces();
		};
		const staysStopped = async (when: string) => {
			await expect(fetch(`http://127.0.0.1:${port}/shu`), when).rejects.toThrow();
			expect(await listing(), when).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.stopped }));
		};
		await goesIdle();
		expect(await stop(), "an idle space").toMatchObject({ ok: true });
		await staysStopped("an idle space that was stopped");

		const ending = Promise.withResolvers<void>();
		terminated.mockImplementationOnce(() => ending.promise);
		const ticked = goesIdle();
		await vi.waitFor(async () => expect(terminated).toHaveBeenCalledTimes(2));
		const stopped = stop();
		ending.resolve();
		await ticked;
		expect(await stopped, "a space the ticker is stopping").toMatchObject({ ok: true });
		await staysStopped("a space stopped as it went idle");
		expect(forked, "one start for each provision").toHaveBeenCalledTimes(2);
	});

	it("ends a feature's serving space without holding its port, so the next feature provisions the space again", async () => {
		const port = await freePort();
		const { supervisor, space, forked, terminated, provision, listing } = supervising(port);
		// A terminated child exits, as the adapter's does, which is what the space's exit handler reads.
		terminated.mockImplementation((child) => Promise.resolve(void child.emit("exit", null)));
		const held = vi.spyOn(supervisorPorts.wakes, "hold");
		expect(await provision()).toMatchObject({ ok: true });
		await endFeature(supervisor);
		// The exit handler's writes and its listener resolve over turns of the event loop, so the probe follows one.
		await new Promise((resolve) => setImmediate(resolve));
		expect(held, "an ended feature's space doesn't hold its port for a wake").not.toHaveBeenCalled();
		const probe = createServer();
		await expect(listenOn(probe, "a probe of the space's port", port, LOOPBACK_INTERFACE), "nothing listens at the space's port").resolves.toBe(port);
		probe.close();
		expect(await listing(), "the ended feature's space isn't held").toEqual([]);
		expect(await provision(), "the next feature provisions the space").toMatchObject({ ok: true, products: { url: `http://localhost:${port}`, hostId: space.hostId } });
		expect(forked).toHaveBeenCalledTimes(2);
		expect(await listing()).toContainEqual(expect.objectContaining({ label: space.name, status: SPACE_STATUS.serving }));
	});

	it("doesn't hold or start a space whose feature ended while its directory was written", async () => {
		const { supervisor, forked, provision, listing } = supervising(8466);
		const provisioned = provision();
		await endFeature(supervisor);
		expect(await provisioned).toMatchObject({ ok: false, ...fieldRefusal("port", STARTED_FEATURE_ENDED) });
		expect(forked).not.toHaveBeenCalled();
		expect(await listing()).toEqual([]);
	});

	it("provisions one of two spaces requested at once under one name, and refuses the other", async () => {
		const { forked, provision } = supervising(8465);
		const [first, second] = await Promise.all([provision(), provision()]);
		expect(first).toMatchObject({ ok: true });
		expect(second.refused).toMatchObject({ cause: REFUSAL_CAUSE.lifecycle, requires: [SPACE_STATUS.stopped] });
		expect(forked).toHaveBeenCalledOnce();
	});

	it("ends a feature's starting space with the feature, so nothing starts it or listens on its port afterwards", async () => {
		const port = await freePort();
		const { supervisor, forked, terminated, provision, recorded, pass } = supervising(port);
		terminated.mockImplementation((child) => Promise.resolve(endChild(child as TSupervisedChild, "SIGTERM")));
		await provision();
		pass(IDLE_SECONDS * 1000);
		await supervisor.tickSpaces();
		vi.spyOn(supervisorPorts.hosts, "begin").mockRejectedValue(new Error("connect ECONNREFUSED"));
		await fetch(`http://127.0.0.1:${port}/shu`);
		await vi.waitFor(() => expect(forked, "the start a request makes").toHaveBeenCalledTimes(2));
		const held = vi.spyOn(supervisorPorts.wakes, "hold");
		const starting = await recorded();
		await endFeature(supervisor);
		expect(held, "the space's port").not.toHaveBeenCalled();
		expect(await recorded(), "the space's record, in the store the next feature reads").toEqual(starting);
		await expect(fetch(`http://127.0.0.1:${port}/shu`)).rejects.toThrow();
		expect(forked).toHaveBeenCalledTimes(2);
	});

	it("gives a person who opens a stopped space's address a page that says it is starting, and any other caller an empty response", async () => {
		const port = await freePort();
		const listener = await wakeListeners.hold(port, 2, () => undefined);
		onTestFinished(() => listener.close());
		const address = `http://127.0.0.1:${port}/shu`;
		const [opened, called] = await Promise.all([fetch(address, { headers: { accept: "text/html,*/*" } }), fetch(address, { headers: { accept: MEDIA_TYPE.json } })]);
		expect([opened.status, opened.headers.get("retry-after"), opened.headers.get("cache-control"), opened.headers.get("content-type")]).toEqual([
			503,
			"2",
			"no-store",
			`${MEDIA_TYPE.html}; charset=utf-8`,
		]);
		const page = await opened.text();
		expect(page).toContain(`<title>${SPACE_STARTING_TITLE}</title>`);
		const script = /<script>([\s\S]*)<\/script>/.exec(page)?.[1] ?? "";
		expect(opened.headers.get("content-security-policy"), "the page's own script alone is admitted").toContain(
			`script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'`,
		);
		expect([called.status, await called.text()]).toEqual([503, ""]);
	});

	it("responds 503 to a stopped space's request before it reads the request's body, so neither its body nor its credentials are read", async () => {
		const port = await freePort();
		const { supervisor, provision, forked, pass } = supervising(port);
		await provision();
		pass(IDLE_SECONDS * 1000);
		await supervisor.tickSpaces();
		// The request states a body it doesn't send, so a listener that read the body would wait for it rather than respond.
		const response = await new Promise<string>((resolve, reject) => {
			const socket = connect(port, LOOPBACK_INTERFACE, () =>
				socket.write(`POST /inbox HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer secret\r\nContent-Length: 1000000\r\n\r\n{"partial":`),
			);
			let said = "";
			socket.on("data", (chunk) => (said += chunk.toString()));
			socket.on("close", () => resolve(said));
			socket.on("error", reject);
		});
		expect(response).toMatch(/^HTTP\/1\.1 503 Service Unavailable\r\n/);
		expect(response).toContain("Retry-After: 2");
		await vi.waitFor(() => expect(forked).toHaveBeenCalledTimes(2));
	});
});
