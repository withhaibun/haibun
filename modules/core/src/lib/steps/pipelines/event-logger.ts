/**
 * The events hub. Every event of actuality is emitted through it once: the hub states the event's access level, obscures
 * the secret values it states, delivers it to each subscriber of its kind, and writes its serialized form to the sink.
 */
import { HAIBUN_LOG_LEVELS, LOG_LEVEL, LogEvent } from "../../domains/protocol.js";
import type { THaibunEvent, TArtifactEvent, THaibunLogLevel, TEventKind } from "../../domains/protocol.js";
import type { TFeatureStep } from "../domains/stepper.js";
import { formatSeqPath } from "../../actuality/domains/seq-path.js";
import { failFastOrLog } from "../../domains/dev-mode.js";
import { inCall, inUnprovedRequest, writeBound } from "../../domains/capability-context.js";
import { ellipsize } from "../../domains/util.js";
import { writtenAt } from "../../domains/actions.js";
import { ACCESS_BROADEST_FIRST, Access, type AccessLevel, type TTypeLevels } from "../../domains/resources.js";
import type { IEventLogger, TEventSink, TEventSubscriber, TSecrets, TSubscribeOptions } from "../ports.js";
import { obscuredEvent } from "../derivations/obscured.js";
import { serializedEvent } from "../derivations/serialized-event.js";

/** The narrated kinds. The sink writes them, and a subscribe(cb) without options receives them. A blip isn't narrated.
 *  Only a subscriber that lists the blip kind receives a blip, so the monitor's buffer and SSE receive per-frame blips
 *  only where they list that kind. */
const NARRATED_KINDS: ReadonlySet<TEventKind> = new Set<TEventKind>(["lifecycle", "log", "artifact", "control"]);

/** The levels at which an event is written. An event states the level of what it reveals, which can be any level. An event that
 *  doesn't state one takes the read ceiling of the call that emits it, and an event of actuality's own is confidential, since it
 *  holds actuality's steps, logs and records. */
const EVENT_LEVELS: TTypeLevels = { type: "event", levels: ACCESS_BROADEST_FIRST };

/** The level a log statement keeps whatever the level of the step in flight: a warning or an error. */
const UNCAPPED_LEVEL: THaibunLogLevel = "warn";

/** The most characters of a line that a request logs before it proves a key, since the line can quote text its sender chose. */
export const UNPROVED_LINE_CHARS = 500;

/** The kinds a subscriber receives: the kinds it lists, or the narrated kinds where it doesn't list any. */
const receivedKinds = (kinds: ReadonlySet<TEventKind> | undefined): ReadonlySet<TEventKind> => (kinds === undefined ? NARRATED_KINDS : kinds);

const matchesName = (names: readonly string[], name: string) => names.some((n) => name === n || name.startsWith(`${n}.`));

type THeldSubscriber = { callback: TEventSubscriber; kinds: ReadonlySet<TEventKind> | undefined; names: readonly string[] | undefined };

/** The refusal of a names filter on a subscription that doesn't list the blip kind, which a blip subscriber must list. */
export const NAMES_WITHOUT_BLIP_KIND = 'subscribe: names filters blips, and the subscription doesn\'t list the blip kind; include kinds: ["blip"]';

export class EventLogger implements IEventLogger {
	private subscribers: THeldSubscriber[] = [];
	private kindCounts = new Map<TEventKind, number>();
	public suppressConsole = false;

	/** `secrets` states what an event may hold that the hub obscures. `sink` writes each narrated event. `ndjsonForced` is
	 *  true where a process reads the events the sink writes, a run's supervisor or a reader of its NDJSON output. It requires every event
	 *  while a monitor formats the console, so ndjsonForced takes precedence over the monitor's console suppression. */
	constructor(
		private readonly secrets: TSecrets,
		private readonly sink: TEventSink,
		public readonly ndjsonForced: boolean,
	) {}

	/** Without options, delivers every narrated kind and never a blip. `{ kinds }` delivers those kinds only, and is the
	 *  only way to receive `"blip"`. `{ names }` narrows the blips to a declared name or dotted namespace. */
	subscribe(callback: TEventSubscriber, options?: TSubscribeOptions): void {
		if (options?.names && !options.kinds?.includes("blip")) throw new Error(NAMES_WITHOUT_BLIP_KIND);
		const kinds = options?.kinds ? new Set(options.kinds) : undefined;
		this.subscribers.push({ callback, kinds, names: options?.names });
		for (const kind of receivedKinds(kinds)) this.kindCounts.set(kind, this.countOf(kind) + 1);
	}

	unsubscribe(callback: TEventSubscriber): void {
		for (const held of this.subscribers.filter((s) => s.callback === callback))
			for (const kind of receivedKinds(held.kinds)) {
				const count = this.countOf(kind) - 1;
				if (count > 0) this.kindCounts.set(kind, count);
				else this.kindCounts.delete(kind);
			}
		this.subscribers = this.subscribers.filter((s) => s.callback !== callback);
	}

	/** The count of subscribers that receive events of a kind. */
	private countOf(kind: TEventKind): number {
		const count = this.kindCounts.get(kind);
		return count === undefined ? 0 : count;
	}

	private wouldReceive(sub: THeldSubscriber, kind: TEventKind, name: string | undefined): boolean {
		if (sub.kinds ? !sub.kinds.has(kind) : !NARRATED_KINDS.has(kind)) return false;
		return !sub.names || name === undefined || matchesName(sub.names, name);
	}

	/** Returns whether a subscriber would receive an event of this kind. With a blip's declared name, it also checks that a
	 *  subscriber's filter matches the name. recordBlip calls it first and returns where it is false. */
	hasSubscribers(kind: TEventKind, name?: string): boolean {
		if (!this.kindCounts.has(kind)) return false;
		return name === undefined || this.subscribers.some((s) => this.wouldReceive(s, kind, name));
	}

	emit(event: THaibunEvent): void {
		const narrated = NARRATED_KINDS.has(event.kind);
		if (!narrated && !this.kindCounts.has(event.kind)) return;
		const name = event.kind === "blip" ? event.name : undefined;
		// Every event states the access level of what it reveals, so a follower receives only the events it may read.
		// writtenAt determines an event's level, as it does a record's, over every level. An event that doesn't state a level
		// takes the read ceiling of the call that emits it. Outside a bounded call, such an event is actuality's own and is
		// confidential. An event that states a level more unrestricted than the ceiling throws, unless the call holds that level's write
		// action. The event is obscured once, so every subscriber and the sink receive the same obscured event.
		const stated = obscuredEvent({ ...event, accessLevel: writtenAt(event.accessLevel, EVENT_LEVELS, writeBound()) }, this.secrets.values());
		for (const sub of this.subscribers) {
			if (!this.wouldReceive(sub, event.kind, name)) continue;
			try {
				sub.callback(stated);
			} catch (e) {
				// failFastOrLog logs a subscriber's error in PROD, so delivery to the other subscribers continues, as in
				// StreamListeners.dispatch. In DEV it throws the error again.
				failFastOrLog("an event subscriber threw while it received an event:", e);
			}
		}
		if (narrated && !this.suppressConsole) this.sink.write(serializedEvent(stated));
	}

	log(featureStep: TFeatureStep, level: THaibunLogLevel, message: string, attributes?: Record<string, unknown>): void {
		this.emit(LogEvent.parse({ id: formatSeqPath(featureStep.seqPath), timestamp: Date.now(), kind: "log", level: this.reportedAt(level), message, attributes }));
	}

	at(level: THaibunLogLevel, message: string, attributes?: Record<string, unknown>): void {
		this.emitLog(level, message, attributes);
	}

	info(message: string, attributes?: Record<string, unknown>): void {
		this.emitLog(LOG_LEVEL.info, message, attributes);
	}

	debug(message: string, attributes?: Record<string, unknown>): void {
		this.emitLog(LOG_LEVEL.debug, message, attributes);
	}

	debugPrivate(message: string, attributes?: Record<string, unknown>): void {
		this.emitLog(LOG_LEVEL.debug, message, attributes, Access.confidential);
	}

	warn(message: string, attributes?: Record<string, unknown>): void {
		this.emitLog(LOG_LEVEL.warn, message, attributes);
	}

	error(message: string, attributes?: Record<string, unknown>): void {
		this.emitLog(LOG_LEVEL.error, message, attributes);
	}

	/** Emits a log statement, at `accessLevel` where the caller states it, and at the read ceiling of the call in flight otherwise. */
	private emitLog(level: THaibunLogLevel, stated: string, attributes: Record<string, unknown> | undefined, accessLevel?: AccessLevel): void {
		const message = inUnprovedRequest() ? ellipsize(stated, UNPROVED_LINE_CHARS) : stated;
		const seqPath = inCall()?.step?.seqPath;
		const id = seqPath ? `${seqPath}.log.${Date.now()}` : `log.${Date.now()}`;
		this.emit(LogEvent.parse({ id, timestamp: Date.now(), kind: "log", level: this.reportedAt(level), message, attributes, accessLevel }));
	}

	/** Returns the level of a log statement: its own level, capped at the level of the step in flight. A warning or an
	 *  error keeps its own level, so a view shows a fault during a quieter step. The cap keeps a call made into a running
	 *  instance from putting the caller's narration into actuality's history. */
	private reportedAt(level: THaibunLogLevel): THaibunLogLevel {
		const ceiling = inCall()?.step?.reportsAt;
		if (ceiling === undefined || HAIBUN_LOG_LEVELS.indexOf(level) >= HAIBUN_LOG_LEVELS.indexOf(UNCAPPED_LEVEL)) return level;
		return HAIBUN_LOG_LEVELS.indexOf(level) > HAIBUN_LOG_LEVELS.indexOf(ceiling) ? ceiling : level;
	}

	/** Emits an artifact event, which the caller parses with its Zod schema, such as ImageArtifact, and identifies. An
	 *  artifact keeps the level it carries. Its step's level doesn't cap it, as it caps a log statement, so a person reading
	 *  actuality's steps sees a screenshot on the step that took it, whatever the level of that step. */
	artifact(artifact: TArtifactEvent): void {
		this.emit(artifact);
	}
}
