/** A process reads one copy of core. A second copy, such as the build beside the source a test run reads, declares its own registries, and the two refuse each other's declarations. */
const COPY_KEY = Symbol.for("@haibun/core:copy");
export const SINGLE_COPY_COMMAND = "npx vitest related --run <files> (from haibun's repository root, where each module resolves to its source)";

/** The refusal of a second copy of core, which names the copy the process already reads and the copy that was loaded again. */
export const singleCopyRefusal = (first: string, url: string): string =>
	`@haibun/core is loaded from ${first} and again from ${url}. A process must load only one copy. Run the test as ${SINGLE_COPY_COMMAND}`;

/** Records `url` as the copy of core this process reads, or throws, naming both paths, where another copy is already recorded in `holder`. */
export function assertSingleCopy(url: string, holder: Record<symbol, unknown> = globalThis): void {
	const first = holder[COPY_KEY];
	if (first === undefined) holder[COPY_KEY] = url;
	else if (first !== url) throw new Error(singleCopyRefusal(String(first), url));
}
