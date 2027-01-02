/** The group of features that a repository's suite lists to read every surface of one instance as each caller that reads less than all of it. */
import * as z from "zod";

/** The stepper the group's config loads, and the stepper by which a test lets a caller without a proof do more than read unrestricted records, which it doesn't load. */
export type TReadersGroup = { stepper: string; everyCaller: string };

/** What the rule reads of a config of features. */
export const GroupConfigSchema = z.object({ steppers: z.array(z.string()).default([]) });
type TGroupConfig = z.infer<typeof GroupConfigSchema>;

/** What a suite without the group is told. */
export const READERS_GROUP_MISSING =
	"list a config in the suite that loads the stepper that reads every surface, and doesn't load the stepper that lets a test's callers act without a proof";

/** Whether one of `configs` is of the group: it loads the group's stepper, and its instance lets a caller without a proof do no more than a site lets a visitor, so the call of every step changes nothing. */
export const listsReadersGroup = (configs: readonly TGroupConfig[], { stepper, everyCaller }: TReadersGroup): boolean =>
	configs.some(({ steppers }) => steppers.includes(stepper) && !steppers.includes(everyCaller));
