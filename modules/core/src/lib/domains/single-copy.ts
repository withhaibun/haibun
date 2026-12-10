/** A process reads one copy of core. A second copy, such as the build beside the source a test run reads, declares its own registries, and the two refuse each other's declarations. */
const COPY_KEY = Symbol.for("@haibun/core:copy");
export const SINGLE_COPY_COMMAND = "npx vitest related --run <files> (from haibun's repository root, where each module resolves to its source)";

/** Records `url` as the copy of core this process reads, or throws, naming both paths, where another copy is already recorded in `holder`. */
export function assertSingleCopy(url: string, holder: Record<symbol, unknown> = globalThis): void {
	const first = holder[COPY_KEY];
	if (first === undefined) holder[COPY_KEY] = url;
	else if (first !== url) throw new Error(`@haibun/core is loaded from ${String(first)} and again from ${url}. A process reads one copy; run the test as ${SINGLE_COPY_COMMAND}`);
}
