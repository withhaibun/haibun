/** The fields a browser's long animation frame exposes to the page's observers. */
import * as z from "zod";

const LongFrameFieldsSchema = z.object({
	blockingDuration: z.number(),
	renderStart: z.number(),
	scripts: z.array(z.object({ duration: z.number(), invoker: z.string(), sourceFunctionName: z.string(), sourceURL: z.string() })),
});

export type TLongFrame = PerformanceEntry & z.infer<typeof LongFrameFieldsSchema>;
export const isLongFrame = (entry: PerformanceEntry): entry is TLongFrame => LongFrameFieldsSchema.safeParse(entry).success;
