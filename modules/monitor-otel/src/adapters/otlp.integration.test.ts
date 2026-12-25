/** The OTLP exporters send each batch through the exit for their endpoint, so a guarded process exports. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { trace } from "@opentelemetry/api";
import { logs } from "@opentelemetry/api-logs";
import { withinEgressZone } from "@haibun/core/lib/adapters/egress-gate.js";
import { otlpProviders } from "./otlp.js";

describe("the OTLP exporters of a guarded process", () => {
	it("send the spans and the log records to the endpoint", async () => {
		const received: string[] = [];
		const collector = createServer((request, response) => {
			received.push(String(request.url));
			request.resume().on("end", () => response.end("{}"));
		});
		await new Promise<void>((listening) => collector.listen(0, "127.0.0.1", listening));
		try {
			const { port } = collector.address() as AddressInfo;
			await withinEgressZone(async () => {
				const { tracerProvider, loggerProvider } = otlpProviders(`http://127.0.0.1:${port}`, "haibun", "the OTEL_ENDPOINT option");
				trace.getTracer("a test").startSpan("a span").end();
				logs.getLogger("a test").emit({ body: "a log record" });
				await Promise.all([tracerProvider.forceFlush(), loggerProvider.forceFlush()]);
				await Promise.all([tracerProvider.shutdown(), loggerProvider.shutdown()]);
			});
			expect(received.sort()).toEqual(["/v1/logs", "/v1/traces"]);
		} finally {
			await new Promise((closed) => collector.close(closed));
		}
	});
});
