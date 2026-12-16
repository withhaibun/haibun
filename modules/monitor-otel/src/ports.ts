/** The providers that export a monitor's spans and its log records: each registers itself as it starts, so the monitor flushes
 *  what it holds and shuts it down. */
type TExportingProvider = { forceFlush(): Promise<void>; shutdown(): Promise<void> };

export type TOtelProviders = { tracerProvider: TExportingProvider; loggerProvider: TExportingProvider };
