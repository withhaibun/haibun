/**
 * OpenTelemetry Monitor Stepper for Haibun
 *
 * Exports Haibun events as OpenTelemetry traces and logs to OTLP-compatible backends.
 * Reads events as core's THaibunEvent and separates a nested call's failure from a line's by core's rule.
 *
 * The backend is a party outside the instance, so the monitor exports only the events that a reader of the level its `EXPORTED_LEVEL`
 * option states may read, by core's rule of what a reader reads.
 */

import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { AStepper, IHasCycles, IHasOptions, StepperKinds, IStepperCycles } from "@haibun/core/lib/astepper.js";
import { isNestedEvent, STATUS, type TBlipEvent, THaibunEvent, EVENT_KIND, EVENT_TYPE, LIFECYCLE_STAGE } from "@haibun/core/lib/domains/protocol.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { errorDetail, stringOrError, getStepperOption } from "@haibun/core/lib/domains/util.js";
import { Access, accessLevelOrError, AccessLevelSchema, AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { isReadable, readableBy, type TReadableUnposted } from "@haibun/core/lib/domains/readable.js";
import { actualityMachine, runningFeature, type TActualityMove } from "@haibun/core/lib/actuality/machines/actuality.js";

import { trace, type Tracer, type Span, SpanStatusCode, context } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import type { TOtelProviders } from "./ports.js";
import { otelProviders } from "./root.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

/** The OTLP endpoint and the service name the stepper reports to where its options don't state them, as the options document. */
const OTLP_ENDPOINT = "http://localhost:4318";
const SERVICE_NAME = "haibun";
/** The option that states the endpoint, which the exit for it names. */
const OTEL_ENDPOINT = "OTEL_ENDPOINT";
/** The option that states the broadest access level of the events the monitor exports. */
export const EXPORTED_LEVEL = "EXPORTED_LEVEL";

/** The statement that a provider's flush of `what` failed, with the detail of the failure. */
export const flushFailedSaid = (what: string, detail: string): string => `flushing ${what} failed: ${detail}`;

/** Flushes a provider and shuts it down, and returns why the flush failed, or undefined where it exported. */
async function flushFailure(provider: { forceFlush(): Promise<void>; shutdown(): Promise<void> }, what: string): Promise<string | undefined> {
	const failure = await provider.forceFlush().then(
		() => undefined,
		(e: unknown) => flushFailedSaid(what, errorDetail(e)),
	);
	await provider.shutdown();
	return failure;
}

export default class MonitorOtelStepper extends AStepper implements IHasCycles, IHasOptions {
	description = "Exports actuality's features, steps and artifacts as OpenTelemetry spans and its logs as log records.";
	kind = StepperKinds.MONITOR;

	private tracerProvider: TOtelProviders["tracerProvider"] | undefined;
	private loggerProvider: TOtelProviders["loggerProvider"] | undefined;
	private tracer: Tracer | undefined;
	/** The events the monitor exports, by their access level: those a reader of the exported level reads. It exports none before it starts. */
	private exported: TReadableUnposted | undefined;
	private featureSpan: Span | undefined;
	private stepSpans: Map<string, Span> = new Map();
	private detachBlips: (() => void) | undefined;
	/** Actuality's levels, moved by the lifecycle events this stepper receives: a feature's span starts where the
	 *  machine starts the feature, and ends where the machine ends it. */
	private readonly actuality = actualityMachine();
	/** The providers that export to an endpoint as a service: the composition root's OTLP providers, which a subclass replaces. */
	protected providers: typeof otelProviders = otelProviders;

	options = {
		[OTEL_ENDPOINT]: { base: OPTION_CATEGORY.endpoints, desc: "OpenTelemetry OTLP endpoint", default: OTLP_ENDPOINT, parse: stringOrError },
		SERVICE_NAME: { base: OPTION_CATEGORY.endpoints, desc: "Service name for traces and logs", default: SERVICE_NAME, parse: stringOrError },
		[EXPORTED_LEVEL]: {
			base: OPTION_CATEGORY.endpoints,
			desc: `The broadest access level of the events sent to the endpoint: ${Access.private} for every event, which a feature's own events are, ${Access.opened} for opened and public events, or ${Access.public} for public events alone`,
			required: true,
			parse: accessLevelOrError,
		},
	} as const;

	private initializeIfNeeded() {
		if (this.tracerProvider) return;

		const world = this.getWorld();
		const endpoint = getStepperOption(this, OTEL_ENDPOINT, world);
		const serviceName = getStepperOption(this, "SERVICE_NAME", world);

		this.initializeOtel(endpoint, serviceName, AccessLevelSchema.parse(getStepperOption(this, EXPORTED_LEVEL, world)));
	}

	private initializeOtel(endpoint: string, serviceName: string, ceiling: AccessLevel) {
		this.exported = readableBy({ ceiling }, AccessQuery.all);
		({ tracerProvider: this.tracerProvider, loggerProvider: this.loggerProvider } = this.providers(endpoint, serviceName, `the ${OTEL_ENDPOINT} option`));
		this.tracer = trace.getTracer("haibun-monitor-otel", "1.0.0");
		this.getWorld().eventLogger.info(`[monitor-otel] Exports events up to ${ceiling} to ${endpoint}, as the service ${serviceName}`);
	}

	cycles: IStepperCycles = {
		startActuality: async () => {
			await Promise.resolve();
			this.initializeIfNeeded();
			// Actuality doesn't retain a blip. recordBlip adds each blip as a span event on its step span. A trace backend can
			// then query the blips in order and by step. Only a subscription that lists the blip kind receives blips. The
			// onEvent cycle doesn't receive blips.
			if (!this.detachBlips) {
				const { eventLogger } = this.getWorld();
				const onBlip = (event: THaibunEvent) => event.kind === "blip" && this.recordBlip(event);
				eventLogger.subscribe(onBlip, { kinds: ["blip"] });
				this.detachBlips = () => eventLogger.unsubscribe(onBlip);
			}
		},
		// Exports feature, step and artifact events as spans and log events as log records. The Executor delivers each event
		// through this cycle once.
		onEvent: async (event: THaibunEvent) => {
			await Promise.resolve();
			this.processEvent(event);
		},
		endActuality: async () => {
			await Promise.resolve();
			this.detachBlips?.();
			this.detachBlips = undefined;
			await this.shutdown();
		},
	};

	/** Whether the monitor exports what an event states. Each event states the access level of what it reveals. */
	private isExported(event: THaibunEvent): boolean {
		return this.exported !== undefined && isReadable(this.exported, { level: event.accessLevel });
	}

	/** Moves the machine with a level's event, and starts or ends the feature's span where the move starts or ends a feature. An event that
	 *  isn't `exported` moves the machine and ends the span, which then states nothing of the event. */
	private moveFeature(tracer: Tracer | undefined, move: TActualityMove, exported: boolean): void {
		const before = runningFeature(this.actuality.state.get());
		const after = runningFeature(this.actuality.dispatch(move));
		if (before !== undefined && after?.id !== before.id && this.featureSpan) {
			const ended = this.actuality.state.get().features.find((feature) => feature.id === before.id);
			if (exported && ended?.status === LEVEL_STATUS.failed) this.featureSpan.setStatus({ code: SpanStatusCode.ERROR, message: `${before.id} failed` });
			this.featureSpan.end();
			this.featureSpan = undefined;
			this.stepSpans.clear();
		}
		// The feature span is the root span of the feature's spans.
		if (exported && tracer !== undefined && after !== undefined && after.id !== before?.id)
			this.featureSpan = tracer.startSpan(`feature: ${after.path ?? after.id}`, { attributes: { "haibun.event.type": "feature", "haibun.event.id": after.id } });
	}

	/** Ends the span that stands for a feature where a step ran outside one, such as a call to an instance that stays up, with the last of its steps. */
	private endUnstartedFeature(): void {
		this.featureSpan?.end();
		this.featureSpan = undefined;
	}

	private processEvent(event: THaibunEvent) {
		const tracer = this.tracer;
		const exported = this.isExported(event);
		// The machine takes every move, so it holds the levels whether or not the tracer has started and whether or not the event is exported.
		if (event.kind === EVENT_KIND.lifecycle) this.moveFeature(tracer, event, exported);
		if (!tracer) return;

		const logger = logs.getLogger("haibun-monitor-otel");

		if (event.kind === EVENT_KIND.lifecycle) {
			if (event.type === EVENT_TYPE.step) {
				if (event.stage === LIFECYCLE_STAGE.start) {
					if (!exported) return;
					// Starts a feature span when this stepper didn't receive a feature start event.
					if (!this.featureSpan) {
						this.featureSpan = tracer.startSpan("feature: haibun-actuality", { attributes: { "haibun.event.type": "feature", "haibun.auto.created": true } });
					}

					// Each step span is a child of the feature span.
					const parentContext = trace.setSpan(context.active(), this.featureSpan);

					const stepSpan = tracer.startSpan(
						`step: ${event.in || event.id}`,
						{
							attributes: {
								"haibun.event.type": "step",
								"haibun.event.id": event.id,
								"haibun.stepper": event.stepperName ? event.stepperName : "unknown",
								"haibun.action": event.actionName ? event.actionName : "unknown",
							},
						},
						parentContext,
					);

					this.stepSpans.set(event.id, stepSpan);
				} else {
					const stepSpan = this.stepSpans.get(event.id);
					if (stepSpan) {
						if (exported && event.status === STATUS.failed) {
							// A nested call's failure is part of its line's proof, so it doesn't mark the span as an error.
							if (!isNestedEvent(event)) stepSpan.setStatus({ code: SpanStatusCode.ERROR, message: event.error });
							stepSpan.setAttribute("haibun.error", event.error ? event.error : "unknown error");
						}
						stepSpan.end();
						this.stepSpans.delete(event.id);
						if (this.stepSpans.size === 0 && runningFeature(this.actuality.state.get()) === undefined) this.endUnstartedFeature();
					}
				}
			}
		} else if (!exported) {
			return;
		} else if (event.kind === EVENT_KIND.log) {
			const severityMap: Record<string, SeverityNumber> = {
				debug: SeverityNumber.DEBUG,
				trace: SeverityNumber.TRACE,
				info: SeverityNumber.INFO,
				warn: SeverityNumber.WARN,
				error: SeverityNumber.ERROR,
			};

			// Copies event.attributes unchanged into the log record attributes. Emitters write OTel-aligned keys: haibun.* for
			// haibun data and exception.* for error data.
			logger.emit({
				severityNumber: severityMap[event.level] === undefined ? SeverityNumber.INFO : severityMap[event.level],
				severityText: event.level.toUpperCase(),
				body: event.message,
				attributes: { "haibun.event.id": event.id, "haibun.event.kind": "log", ...event.attributes },
			});
		} else if (event.kind === "artifact") {
			// The artifact span's parent is its step span or the feature span.
			const parentSpan = this.getParentSpanForId(event.id) || this.featureSpan;
			const parentContext = parentSpan ? trace.setSpan(context.active(), parentSpan) : context.active();

			const artifactPath = "path" in event ? event.path : undefined;
			const artifactMimetype = "mimetype" in event ? event.mimetype : undefined;
			const artifactSpan = tracer.startSpan(
				`artifact: ${event.artifactType}`,
				{
					attributes: {
						"haibun.event.type": "artifact",
						"haibun.event.id": event.id,
						"haibun.artifact.type": event.artifactType,
						...(artifactMimetype && { "haibun.artifact.mimetype": artifactMimetype }),
						...(artifactPath && { "haibun.artifact.path": artifactPath }),
					},
				},
				parentContext,
			);

			// An artifact is a point-in-time event. Its span ends immediately.
			artifactSpan.end();
		}
	}

	/** Adds a blip as a span event on the open step span for its seqPath or the nearest open ancestor step span. The blip's
	 *  seqPath is the trace context. The site that emits a blip doesn't pass a span. recordBlip adds the event to the
	 *  feature span when the blip doesn't carry a seqPath or a matching step span isn't open. It drops the blip when the
	 *  feature span isn't open either. */
	private recordBlip(blip: TBlipEvent): void {
		if (!this.isExported(blip)) return;
		const span = (blip.seqPath ? this.getParentSpanForId(`${blip.seqPath}.`) : undefined) ?? this.featureSpan;
		if (!span) return;
		span.addEvent(
			blip.name,
			{
				...(blip.value !== undefined ? { "haibun.blip.value": blip.value } : {}),
				...(blip.attributes === undefined ? {} : (blip.attributes as Record<string, string | number | boolean>)),
			},
			blip.timestamp,
		);
	}

	private getParentSpanForId(id: string): Span | undefined {
		// Drops the trailing dotted segments of id one at a time and returns the first open step span that matches.
		// For the artifact id "1.2.3.artifact", it returns the span of step "1.2.3".
		const parts = id.split(".");
		for (let i = parts.length - 1; i >= 0; i--) {
			const possibleStepId = parts.slice(0, i).join(".");
			const stepSpan = this.stepSpans.get(possibleStepId);
			if (stepSpan) return stepSpan;
		}
		return undefined;
	}

	/** Exports pending spans and log records, then shuts each provider down. Throws where an export fails, stating each failure. */
	private async shutdown() {
		const closing = [
			{ provider: this.tracerProvider, what: "traces" },
			{ provider: this.loggerProvider, what: "logs" },
		];
		this.tracerProvider = undefined;
		this.loggerProvider = undefined;
		const failed = await Promise.all(closing.map(({ provider, what }) => (provider === undefined ? undefined : flushFailure(provider, what))));
		const stated = failed.filter((failure) => failure !== undefined);
		if (stated.length > 0) throw new Error(`[monitor-otel] ${stated.join("; ")}; check the ${OTEL_ENDPOINT} option`);
		this.getWorld().eventLogger.info("[monitor-otel] Shutdown complete");
	}

	steps = declareSteps({});
}
