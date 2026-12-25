/**
 * The OTLP exporters of a monitor's spans and log records, at an endpoint and named for a service. Spans and log
 * records are exported in batches, and the rest as the monitor shuts down. Each export leaves through the exit for the endpoint. The
 * tracer provider and the logger provider are registered as the process's own.
 */
import { BatchSpanProcessor, NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import { LoggerProvider, BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { logs } from "@opentelemetry/api-logs";
import { egress } from "@haibun/core/lib/adapters/egress-gate.js";
import { endpointAt } from "@haibun/core/lib/domains/egress.js";
import type { TOtelProviders } from "../ports.js";

/** What an exporter of `T` does, as each OTLP exporter of the SDK does it. */
type TExporter<T> = { export(items: T[], done: Parameters<OTLPTraceExporter["export"]>[1]): void; shutdown(): Promise<void>; forceFlush(): Promise<void> };
/** An exporter whose exports leave through the exit for `endpoint`. The SDK sends a batch from a timer of its own, so the exit is around the export. */
const throughExit = <T>(exporter: TExporter<T>, endpoint: string, namedBy: string): TExporter<T> => ({
	export: (items, done) => egress(endpointAt(endpoint, namedBy), () => exporter.export(items, done)),
	shutdown: () => exporter.shutdown(),
	forceFlush: () => exporter.forceFlush(),
});

/** The registered providers that export to `endpoint`, which the option `namedBy` states, as `serviceName`. */
export function otlpProviders(endpoint: string, serviceName: string, namedBy: string): TOtelProviders {
	const resource = resourceFromAttributes({ [ATTR_SERVICE_NAME]: serviceName, [ATTR_SERVICE_VERSION]: "1.0.0" });
	const tracerProvider = new NodeTracerProvider({
		resource,
		spanProcessors: [new BatchSpanProcessor(throughExit(new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }), endpoint, namedBy))],
	});
	tracerProvider.register();
	const loggerProvider = new LoggerProvider({
		resource,
		processors: [new BatchLogRecordProcessor({ exporter: throughExit(new OTLPLogExporter({ url: `${endpoint}/v1/logs` }), endpoint, namedBy) })],
	});
	logs.setGlobalLoggerProvider(loggerProvider);
	return { tracerProvider, loggerProvider };
}
