/** The group of features that a repository's suite lists to read every surface of one instance as each caller that reads less than all of it. */
import * as z from "zod";
import { Access } from "../domains/access-levels.js";
import { actionList, readAction, readCeilingOf } from "../domains/actions.js";

/** The stepper the group's config loads, and the option that states what its instance allows a caller without a proof. */
export type TReadersGroup = { stepper: string; allowedOption: string };

/** What the rule reads of a config of features. */
export const GroupConfigSchema = z.object({ steppers: z.array(z.string()).default([]), moduleOptions: z.record(z.string(), z.string()).default({}) });
type TGroupConfig = z.infer<typeof GroupConfigSchema>;

/** What a suite without the group is told. */
export const READERS_GROUP_MISSING =
	"list a config in the suite that loads the stepper that reads every surface, whose instance allows a caller without a proof no action, or the read of unrestricted records alone";

/** Whether one of `configs` is of the group: it loads the group's stepper, and its instance allows a caller without a proof nothing but the read of unrestricted records, so the call of every step changes nothing. */
export const listsReadersGroup = (configs: readonly TGroupConfig[], { stepper, allowedOption }: TReadersGroup): boolean =>
	configs.some(({ steppers, moduleOptions }) => {
		const allowed = actionList(moduleOptions[allowedOption]);
		const reads = readCeilingOf(allowed);
		return steppers.includes(stepper) && reads !== Access.confidential && allowed.every((action) => reads !== undefined && action === readAction(reads));
	});
