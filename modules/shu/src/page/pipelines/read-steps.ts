/**
 * Reads actuality's steps: the step list, the domains and the concern catalog. The page reads them from the site, caches the
 * response on the device, and reads the device's copy where the site doesn't respond; a site's refusal of the read is
 * returned to the caller, so the page doesn't read from the device what the site refuses. The page reads them again, in the turn of
 * its live reads (`page/adapters/live-reads.ts`), each time actuality signals they changed. A change actuality signals while the stream is closed
 * doesn't reach the page, so each time the stream opens after the first read began, the page reads the version of the list, and the list where that differs.
 */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { STEPS_CHANGED } from "@haibun/core/lib/domains/protocol.js";
import { COUNTING_METHOD, SHOW_STEP_DEFINITIONS_LINE, SHOW_STEP_DEFINITIONS_METHOD, ShownStepDefinitionsSchema, readStepDefinitions } from "@haibun/core/lib/step-discovery.js";
import type { Machine } from "@haibun/core/lib/machines/machine.js";
import { reads } from "../domains/links.js";
import { REGISTRY_EVENT, REGISTRY_STATUS, type TRegistryEvent, type TRegistryRead, type TRegistryState, type TStepList } from "../machines/registry.js";
import type { TClientLog, TConduit, TEventStream, TLiveReads } from "../ports.js";
import type { TDeviceStore } from "../client-cache/ports.js";

/** The source the registry reports under. */
const REGISTRY_SOURCE = "rpc-registry";

/** What the page holds of its reads of actuality's steps, across its bundles: the read under way, and the call that stops following
 *  actuality's signals, undefined until the first read. */
export type TRegistryReads = { pending: Promise<TStepList> | undefined; unfollow: (() => void) | undefined };

/** What reading actuality's steps reads and writes: the registry machine, the reads under way, whether the page may call a step, the conduit, the stream, the page's
 *  live reads, and the device's store, which holds the steps a site served for a page the site doesn't serve. */
export type TReadStepsScope = {
	registry: Machine<TRegistryState, TRegistryEvent>;
	reads: TRegistryReads;
	mayCall: TStepList["mayCall"];
	conduit: () => TConduit;
	stream: () => TEventStream;
	live: () => TLiveReads;
	device: () => TDeviceStore;
	log: TClientLog;
};

/** Returns actuality's steps: what the page holds, or a new read before the page holds them. A read under way is shared. */
export function readSteps(scope: TReadStepsScope): Promise<TStepList> {
	const state = scope.registry.state.get();
	if (state.status === REGISTRY_STATUS.READ) return Promise.resolve(state.read.list);
	return scope.reads.pending === undefined ? read(scope, REGISTRY_EVENT.READ) : scope.reads.pending;
}

/** Reads actuality's steps and moves the registry with `type`. The page holds what it read before until this read returns,
 *  so a step the page looks up during the read is found. */
async function read(scope: TReadStepsScope, type: TRegistryEvent["type"]): Promise<TStepList> {
	if (scope.reads.unfollow === undefined) scope.reads.unfollow = followActuality(scope);
	const discovery = discover(scope).then((registryRead) => {
		scope.registry.dispatch({ type, read: registryRead });
		return registryRead.list;
	});
	scope.reads.pending = discovery;
	try {
		return await discovery;
	} finally {
		scope.reads.pending = undefined;
	}
}

/** Reads actuality's steps from the site, and from the device's copy where the site doesn't respond. */
async function discover({ mayCall, log, ...scope }: TReadStepsScope): Promise<TRegistryRead> {
	const device = scope.device();
	try {
		const shown = await scope.conduit().follow(reads(SHOW_STEP_DEFINITIONS_METHOD), "rpc-registry: discover available steps", ShownStepDefinitionsSchema);
		void device.setRegistry(shown).catch((err) => log.failure(REGISTRY_SOURCE, "the registry was not cached on the device", err));
		return { list: { ...shown, mayCall }, from: "site" };
	} catch (err) {
		if (!isServerUnreachable(err)) throw err;
		const cached = await device.registry();
		if (cached === undefined) throw err;
		log.report(
			"warn",
			REGISTRY_SOURCE,
			`the server did not respond; the registry cached on this device (${new Date(cached.savedAt).toISOString()}) is in use: ${errorDetail(err)}`,
		);
		return { list: { ...readStepDefinitions(cached.response), mayCall }, from: "device", savedAt: cached.savedAt };
	}
}

/** Follows actuality's signals that its steps changed, and its stream's openings after the first read began. A stream open at
 *  the first read is one that read follows, so the stream's call at subscription doesn't add a read. */
function followActuality(scope: TReadStepsScope): () => void {
	const stream = scope.stream();
	const again = (): Promise<void> => readAgain(scope);
	const whereChanged = async (): Promise<void> => {
		if (await listChanged(scope)) await again();
	};
	const stopSignals = stream.subscribe(
		() => scope.live().again(again),
		(event) => event.kind === "control" && event.signal === STEPS_CHANGED,
	);
	let subscribed = false;
	const stopOpenings = stream.opened(() => {
		if (subscribed) scope.live().again(whereChanged);
	});
	subscribed = true;
	return () => {
		stopSignals();
		stopOpenings();
		scope.live().withdraw(again);
		scope.live().withdraw(whereChanged);
	};
}

/** Whether the site's list of steps differs from the one the page holds, by its version, which a count of the list states without its items. A page that holds no list, or a
 *  device's copy of one, reads the list. A failure to read the version is the list's own to report, so the page then reads the list too. */
async function listChanged(scope: TReadStepsScope): Promise<boolean> {
	await Promise.allSettled([scope.reads.pending]);
	const state = scope.registry.state.get();
	if (state.status !== REGISTRY_STATUS.READ || state.read.from !== "site") return true;
	const counted = reads(COUNTING_METHOD, { statement: SHOW_STEP_DEFINITIONS_LINE });
	return await scope
		.conduit()
		.follow(counted, "rpc-registry: whether the steps changed while the stream was closed", ShownStepDefinitionsSchema)
		.then(
			({ version }) => version !== state.read.list.version,
			() => true,
		);
}

/** Reads actuality's steps again once the read under way ends, since that read may have begun before the change, and reports its own failure. A
 *  site that doesn't respond leaves the page on the steps it holds, as every read does, and any other failure is reported. */
export async function readAgain(scope: TReadStepsScope): Promise<void> {
	await Promise.allSettled([scope.reads.pending]);
	try {
		await read(scope, REGISTRY_EVENT.READ_AGAIN);
	} catch (err) {
		if (!isServerUnreachable(err)) scope.log.failure(REGISTRY_SOURCE, "actuality's steps were not read again", err);
	}
}
