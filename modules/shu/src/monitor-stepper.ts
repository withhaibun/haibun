/**
 * MonitorStepper: Buffers actuality's events and forwards them via SSE transport.
 * Works with any config that has @haibun/web-server-hono (shared transport).
 * The shu frontend receives events via SSE for live updates and fetches history via RPC.
 * At endFeature, writes a standalone HTML file with embedded events, quads, and concerns.
 */
import { SHU_STEPPER } from "./domains/stepper-names.js";
import { WEB_SERVER_STEPPER } from "@haibun/web-server-hono/domains/web-server.js";
import { CLIENT_LOG_ACTION, RECORD_BLIPS_ACTION, RECORD_BLIPS_READS_AT } from "./page/domains/page-calls.js";
import * as z from "zod";

import { AStepper, type IHasCycles, type IHasOptions, StepperKinds, CycleWhen, type TEndFeature, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { recordBlip } from "@haibun/core/lib/pipelines/record-blip.js";
// The view vocabulary declares itself at import, so an arriving batch finds its names already declared here.
import { PAGE_ADDRESS_BLIP, PageAddressAttributesSchema } from "./domains/blips.js";
import "./domains/graph-blips.js";
import { type TWorld } from "@haibun/core/lib/world.js";
import { OK, type THaibunEvent, EVENT_KIND, HAIBUN_LOG_LEVELS } from "@haibun/core/lib/domains/protocol.js";
import { actionOKWithProducts, stringOrError, intOrError, findStepper, findStepperFromOptionOrKind, getStepperOption, errorDetail } from "@haibun/core/lib/domains/util.js";
import { inUnprovedRequest } from "@haibun/core/lib/domains/capability-context.js";
import { isObserving, observing } from "@haibun/core/lib/domains/observation.js";
import { isStoreClosing } from "@haibun/core/lib/domains/store-closing.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { actualURI } from "@haibun/core/lib/domains/actual-uri.js";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import { TRANSPORT, type ITransport } from "@haibun/web-server-hono/sse-transport.js";
import type WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import type { IWebServer } from "@haibun/web-server-hono/defs.js";
import { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { saveFeatureArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { CLIENT_RING, SHU_TAG } from "./domains/elements.js";
import { serveArtifactRoute } from "./pipelines/artifact-route.js";
import { MONITOR_OPENS_AT, openedAddressOf, reportHtml } from "./pipelines/monitor-report.js";
import { recordProduced, recordSaid } from "./pipelines/run-records.js";
import { reportGzip, reportWriter, servedBundles, taskStatesPorts } from "./root.js";
import { logMessageDomainDefinition } from "@haibun/core/lib/domains/log-message.js";
import { runArtifactDomainDefinition } from "@haibun/core/lib/domains/run-artifact.js";
import type ShuStepper from "./shu-stepper.js";
import { DOMAIN_GRAPH_QUERY } from "@haibun/core/lib/quad-types.js";
import { DOMAIN_FILE_PATH } from "@haibun/core/lib/domains/domains.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

// The monitor holds a window of what actuality sends, never actuality itself: an unbounded buffer exhausts the process's
// heap over months. The store holds the graph and the disk log holds the events.

const DOMAIN_LOG_EVENT = "shu-log-event";

/** Where the monitor serves the shu views of actuality on its own port. */
/** The line a diagnostic is logged as: its message, after the source the page states in brackets when it states one. */
export const logLineOf = (source: string | undefined, message: string): string => `${source ? `[${source}] ` : ""}${message}`;

export const MONITOR_PATH = "/monitor";

/** What the console states once of a store that closed while records were being written: how many it didn't take. */
export const leftAtCloseSaid = (records: number): string => `[monitor] the store closed, and ${records} records of what actuality logged or produced weren't written`;

/**
 * The type a graph query named, read off the step that ran it. The match is the argument's DOMAIN, not the step's name:
 * a deployment serves graph queries through its own step, and every one of them takes an argument of this domain, so this
 * reads the type from whichever step served the query. Undefined for every other event.
 */
function queriedLabelOf(event: THaibunEvent): string | undefined {
	const values = (event as { stepValuesMap?: Record<string, { domain?: string; value?: unknown }> }).stepValuesMap;
	if (values === undefined) return undefined;
	for (const held of Object.values(values)) {
		if (held.domain !== DOMAIN_GRAPH_QUERY) continue;
		const label = (held.value as { label?: unknown } | undefined)?.label;
		if (typeof label === "string" && label) return label;
	}
	return undefined;
}

/** Client-side log event forwarded from the SPA. Validated with Zod at the action boundary. */
const LogEventSchema = z.object({
	level: z.enum(HAIBUN_LOG_LEVELS),
	message: z.string().min(1),
	source: z.string().optional(),
	attributes: z.record(z.string(), z.unknown()).optional(),
});
export type TLogEvent = z.infer<typeof LogEventSchema>;

const DOMAIN_CLIENT_BLIPS = "shu-client-blips";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_LOG_EVENT]: TLogEvent;
		[DOMAIN_CLIENT_BLIPS]: TClientBlips;
	}
	interface DomainInputTypes {
		[DOMAIN_LOG_EVENT]: z.input<typeof LogEventSchema>;
		[DOMAIN_CLIENT_BLIPS]: z.input<typeof ClientBlipsSchema>;
	}
}
/** The domain of a standalone shu report a step wrote: where it was written. */
const DOMAIN_SHU_REPORT = "shu-report";

/** A batch of fine-grained occurrences the SPA recorded and handed over together, since one request each is not
 *  sustainable at the rate they happen. `recorded` is everything the page has recorded, so a batch a full buffer
 *  truncated reports so rather than reading as the whole. */
const ClientBlipsSchema = z.object({
	blips: z.array(z.object({ name: z.string(), value: z.number().optional(), attributes: z.record(z.string(), z.unknown()).optional(), at: z.number() })).max(CLIENT_RING),
	recorded: z.number().optional(),
});
type TClientBlips = z.infer<typeof ClientBlipsSchema>;

/** The wording of a report written with its payload as plain JSON. */
const UNCOMPRESSED = /\bshu uncompressed to\b/i;

export default class MonitorStepper extends AStepper implements IHasCycles, IHasOptions {
	description = "Records what a run logs and produces, and serves the shu views what it holds";
	/** The type a reader is looking at: the last one a graph query named, so a record of this actuality opens where
	 *  actuality left off. Per feature, like everything else a report carries. */
	private queriedLabel: string | undefined = undefined;
	/** The page address a navigation step opened last, at which a standalone report opens where the page didn't report its own. */
	private openedAddress: string | undefined = undefined;
	/** The hash the actuality's page held last, as its address blips state it, at which a standalone report opens. */
	private pageHash: string | undefined = undefined;
	/** Occurrences accepted from the SPA, so a page whose buffer overflowed between batches is distinguished from a quiet one. */
	private clientBlipsReceived = 0;
	private storage!: AStorage;
	/** The path a step of this feature saved a compressed report to, which is written again as the feature ends. */
	private outputPath: string | undefined = undefined;
	// A record write ends before the stepper that owns the store closes it, so what a feature logged is written while the
	// store still accepts writes.
	cyclesWhen = { startFeature: CycleWhen.LAST, endFeature: CycleWhen.LAST - 1 };

	options = {
		[StepperKinds.STORAGE]: { desc: "Storage for standalone HTML output", parse: stringOrError },
		PORT: {
			desc: `The port the monitor serves the shu views of actuality on, at ${MONITOR_PATH}, apart from any server a feature starts. Unset, the monitor doesn't serve them`,
			parse: intOrError,
			port: {},
		},
	};

	private steppers: AStepper[] = [];
	/** The event stream of the monitor's own server, which lasts the whole of actuality, where a feature's lasts the feature. */
	private monitorTransport?: ITransport;

	private get transport(): ITransport | undefined {
		return this.getWorld().runtime[TRANSPORT] as ITransport | undefined;
	}

	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		this.storage = findStepperFromOptionOrKind(steppers, this, world.moduleOptions, StepperKinds.STORAGE);
		// The monitor's server serves RPC calls to actuality's steps where the option names its port.
		this.servesStepCalls = getStepperOption(this, "PORT", world.moduleOptions) !== undefined;
	}

	/** Serve the shu views of actuality on the monitor's own port, on a server of the instance's that lasts the whole of
	 *  actuality: the app and what the steps captured. */
	private async serveMonitor(port: number): Promise<void> {
		const webServer = findStepper<WebServerStepper>(this.steppers, WEB_SERVER_STEPPER);
		const shu = findStepper<ShuStepper>(this.steppers, SHU_STEPPER);
		this.monitorTransport = await webServer.serveForActuality("monitor", port, (server) => {
			shu.serveApp(server, MONITOR_PATH, MONITOR_OPENS_AT);
			this.serveArtifacts(server);
		});
		const origin = webServer.hostname ? `http://${webServer.hostname}:${port}` : localOrigin(port);
		this.getWorld().eventLogger.info(`the monitor shows actuality at ${origin}${MONITOR_PATH}`);
	}

	/** Serves the files of the artifacts whose records this stepper writes, each to the readers of its record. */
	private serveArtifacts(webserver: IWebServer): void {
		serveArtifactRoute({ getWorld: () => this.getWorld(), webserver, storage: this.storage });
	}

	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: { savesShuTo: "saves shu to", showMonitor: "show monitor", showDocument: "show document", logClient: "log client", recordClientBlips: "record client blips" },
			domains: [
				declareDomain({ selectors: [DOMAIN_LOG_EVENT], schema: fromJsonText(LogEventSchema), description: "Client-side log event forwarded from the SPA" }),
				declareDomain({ selectors: [DOMAIN_CLIENT_BLIPS], schema: fromJsonText(ClientBlipsSchema), description: "A batch of fine-grained occurrences recorded in the SPA" }),
				declareDomain({ selectors: [DOMAIN_SHU_REPORT], schema: z.object({ path: z.string() }), description: "Where a standalone shu report was written" }),
				// This stepper writes records of these two types: what actuality logged and what it produced.
				logMessageDomainDefinition,
				runArtifactDomainDefinition,
			],
		}),
		startActuality: async () => {
			const port = getStepperOption(this, "PORT", this.getWorld().moduleOptions);
			if (port) await this.serveMonitor(Number(port));
		},
		startFeature: () => {
			this.serveArtifacts(this.getWorld().runtime[WEBSERVER] as IWebServer);
			this.leftAtClose = undefined;
		},
		onEvent: (event: THaibunEvent) => {
			const queried = queriedLabelOf(event);
			if (queried !== undefined) this.queriedLabel = queried;
			const openedAddress = openedAddressOf(event);
			if (openedAddress !== undefined) this.openedAddress = openedAddress;
			// A quad announced is a quad the store holds, so the graph a view reads is read from the store rather than
			// held again here. The live page still receives the announcement over the stream.
			// What an observing write logs is observation, not actuality's activity, so it isn't recorded, and neither is what a request
			// logs before it proves a key.
			if (event.kind === EVENT_KIND.log && !isObserving() && !inUnprovedRequest())
				this.beganWriting(() => recordSaid(this.getWorld(), event, this.saidCount++), "what actuality logged");
			if (event.kind === "artifact" && !isObserving()) this.beganWriting(() => recordProduced(this.getWorld(), event, this.producedCount++), "what actuality produced");
			this.transport?.sendEvent(event);
			this.monitorTransport?.sendEvent(event);
		},
		endFeature: async ({ shouldClose }: TEndFeature) => {
			// An explicit `saves shu to <path>` step is honored regardless of HAIBUN_STAY (shouldClose=false).
			const writesReport = this.outputPath !== undefined || (shouldClose && !!this.storage);
			if (writesReport) await this.writeStandaloneReport({ fixedPath: this.outputPath, compressed: true });
			// The stepper that owns the store closes it as the feature ends, so a record write begun during the feature
			// finishes here, while the store still accepts writes.
			await this.written();
			if (!writesReport) return;
			// Each feature's report stands alone: the per-feature buffers are cleared so the next feature's report holds
			// only its own, and serialized artifacts resolve from the report's own directory. The stream is unaffected.
			this.saidCount = 0;
			this.producedCount = 0;
			this.outputPath = undefined;
			this.queriedLabel = undefined;
			this.openedAddress = undefined;
			this.pageHash = undefined;
		},
	};

	/**
	 * What a run logged, written as a record under the step it was logged during. A reader receives it over the stream as
	 * actuality logs it; this is the durable copy of that same statement, which a reader requests when they weren't
	 * following the stream. The type declares that writing it is not announced, so logging it once is logging it once.
	 */
	/** How many statements have been recorded, so two logged in one millisecond are two records rather than one written
	 *  over the other. A record's identity cannot rest on a clock a run can outpace. */
	private saidCount = 0;
	/** The same, for what a run produced. */
	private producedCount = 0;

	/** Every record write begun and not finished, as one chain. Recording is started from an event handler, which
	 *  returns before the store has the record, so the chain is what a feature waits on to end with its records
	 *  written. Each write settles the chain, and a failed write adds its error to `unrecorded`. */
	private writing: Promise<unknown> = Promise.resolve();
	/** The errors of the record writes that failed since the feature began. */
	private unrecorded: unknown[] = [];
	/** The records left unwritten because the store is closing, once a write receives its refusal; undefined while the store takes writes, as it does when a feature starts. */
	private leftAtClose: { records: number } | undefined = undefined;

	/** Adds `write` to the chain as an observing write, and doesn't begin it once the store is closing. A failed write is
	 *  reported on the console, which doesn't write a record, so the report doesn't start another record write. A closing
	 *  store's refusals are reported once, with the count of records left unwritten, when the writes begun before it settle. */
	private beganWriting(write: () => Promise<unknown>, what: string): void {
		if (this.leftAtClose !== undefined) {
			this.leftAtClose.records++;
			return;
		}
		const settled = observing(write).then(
			() => undefined,
			(err: unknown) => {
				if (!isStoreClosing(err)) {
					console.error(`[monitor] ${what} wasn't recorded: ${errorDetail(err)}`);
					this.unrecorded.push(err);
					return;
				}
				if (this.leftAtClose !== undefined) return void this.leftAtClose.records++;
				const left = { records: 1 };
				this.leftAtClose = left;
				void this.writing.then(() => console.error(leftAtCloseSaid(left.records)));
			},
		);
		this.writing = this.writing.then(() => settled);
	}

	/** Waits for every record write begun so far, including one begun by writing the report, and throws where a write
	 *  failed. The next feature starts a new chain. */
	private async written(): Promise<void> {
		const writes = this.writing;
		this.writing = Promise.resolve();
		await writes;
		const [first, ...more] = this.unrecorded.splice(0);
		if (first !== undefined)
			throw new Error(`[monitor] ${more.length + 1} records of what actuality logged or produced weren't written. The first write failed: ${errorDetail(first)}`, { cause: first });
	}

	/** Writes the standalone report of actuality at `fixedPath`, or as an artifact of the feature where a path isn't
	 *  given, and returns where it was written. */
	private async writeStandaloneReport({ fixedPath, compressed }: { fixedPath?: string; compressed: boolean }): Promise<string> {
		const viewSteps = Object.entries(this.steps)
			.filter(([, { contract }]) => contract.actionType === OUTSIDE_ACTION.view)
			.map(([name, step]): [string, () => unknown] => [name, step.action as () => unknown]);
		const world = this.getWorld();
		const html = await reportHtml({
			world,
			viewSteps,
			queriedLabel: this.queriedLabel,
			openedAddress: this.openedAddress,
			pageHash: this.pageHash,
			taskStates: taskStatesPorts(world),
			bundles: servedBundles,
			gzip: reportGzip,
			compressed,
		});
		if (fixedPath !== undefined) reportWriter.write(fixedPath, html);
		const written = fixedPath ?? (await saveFeatureArtifact(world, this.storage, { artifactType: "html", filename: "shu.html", contents: html, mimetype: MEDIA_TYPE.html }));
		world.eventLogger.info(`shu standalone report: ${actualURI(world.options, written).href}`);
		return written;
	}

	steps = declareSteps({
		savesShuTo: {
			gwta: `saves shu( uncompressed)? to {where: ${DOMAIN_FILE_PATH}}`,
			description:
				"Write the standalone shu HTML report to the given path. Invokable any time during a feature; endFeature writes once more so the final file always reflects all of actuality. Uncompressed, the report's payload is plain JSON, so the redacted text can be read and audited directly, and the write is a one-off that doesn't become the feature's output.",
			alsoRequires: [WRITE_FILES_ACTION],
			// The report is a file, and the artifact branch's paths the storage derives; the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.create, products: DOMAIN_SHU_REPORT, changes: [] },
			action: async ({ where }, featureStep) => {
				const compressed = !UNCOMPRESSED.test(featureStep.in);
				const written = await this.writeStandaloneReport({ fixedPath: where, compressed });
				// The feature's end writes under actuality's own authority, so it writes only where this call's caller could.
				if (compressed) this.outputPath = where;
				return actionOKWithProducts({ path: written });
			},
		},
		// Singleton view openers. Hypermedia markers (`_type` + `_component` + `_view`
		// + `_summary`) are injected by the dispatcher from each domain's `ui.component`,
		// so every view-opening step shares the same single mechanism.
		showMonitor: {
			gwta: "show monitor",
			description:
				"Opens the monitor column of the shu app, which draws actuality's monitor and event log. The dispatcher injects the markers that mount the view from the domain's declaration.",
			// The view's own domain: the dispatcher mounts it from the declaration, and the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.view, products: SHU_TAG.MONITOR_COLUMN },
			action: () => actionOKWithProducts({}),
		},
		showDocument: {
			gwta: "show document",
			description:
				"Opens the document column of the shu app, the document and artifact viewer. The dispatcher injects the markers that mount the view from the domain's declaration.",
			// The view's own domain: the dispatcher mounts it from the declaration, and the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.view, products: SHU_TAG.DOCUMENT_COLUMN },
			action: () => actionOKWithProducts({}),
		},
		logClient: {
			gwta: `log client {event: ${DOMAIN_LOG_EVENT}}`,
			description:
				"Receive a diagnostic the page states and write it to actuality's event log at the level the page states, its source before its message. A page's report to actuality isn't recorded as a step: observing the running system isn't actuality's own activity. A recorded diagnostic would be a step whose events reach the page and prompt the page to log the step it is logging.",
			contract: { actionType: OUTSIDE_ACTION.inform, changes: [] },
			// A page is delegated the report's own action, which a read of what actuality records would widen.
			capability: CLIENT_LOG_ACTION,
			action: ({ event }) => {
				const { level, message, source, attributes } = event;
				this.getWorld().eventLogger.at(level, logLineOf(source, message), attributes);
				return OK;
			},
		},
		recordClientBlips: {
			gwta: `record client blips {batch: ${DOMAIN_CLIENT_BLIPS}}`,
			description:
				"Receive a batch of fine-grained occurrences the SPA recorded and put each into actuality's blip channel, in the order the browser recorded them. A page's report to actuality: actuality doesn't retain a blip, so it doesn't record a batch's arrival either. A recorded batch would be a step whose events reach the page and repaint a scene that then records what it drew.",
			contract: { actionType: OUTSIDE_ACTION.inform, changes: [] },
			// A blip reaches actuality's telemetry, so a caller holds the report's own action and the read of what actuality records, as its
			// own page does.
			capability: RECORD_BLIPS_ACTION,
			readsAt: RECORD_BLIPS_READS_AT,
			action: ({ batch }) => {
				const world = this.getWorld();
				for (const blip of batch.blips) {
					recordBlip(world, blip.name, blip.value, { ...blip.attributes, at: blip.at });
					if (blip.name === PAGE_ADDRESS_BLIP) this.pageHash = PageAddressAttributesSchema.parse(blip.attributes).hash;
				}
				// A browser buffer that overflowed between batches would otherwise be invisible: actuality holds what it was
				// given, and the page holds the truth about what it saw.
				this.clientBlipsReceived += batch.blips.length;
				// A page that doesn't count what it recorded states only the batch it sent.
				const missed = batch.recorded === undefined ? 0 : batch.recorded - this.clientBlipsReceived;
				if (missed > 0) world.eventLogger.debug(`[shu] ${missed} client occurrence(s) recorded but not delivered; the page's buffer filled between batches`);
				return OK;
			},
		},
	});
}
