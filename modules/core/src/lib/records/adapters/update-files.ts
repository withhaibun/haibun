/** Loads the files that state a module's updates, which its stepper's concerns name. A file is loaded where a store needs an update, so no page and no start of a current store loads one. */
import * as z from "zod";
import type { TRecordUpdate } from "../domains/record-updates.js";

/** What a file of updates exports: its updates of records, in the order they were made. */
const UpdateFileSchema = z.object({
	updates: z.array(z.custom<TRecordUpdate>((each) => typeof each === "object" && each !== null && "from" in each && "next" in each && "outcome" in each)),
});

/** Returns the updates the files at `urls` state, in their order. */
export async function updatesIn(urls: readonly string[]): Promise<TRecordUpdate[]> {
	const files = await Promise.all(urls.map(async (url) => UpdateFileSchema.parse(await import(url))));
	return files.flatMap(({ updates }) => updates);
}
