/** The updates of the records that wait in a queue, from the shape they had while a refusal stated what a receiver receives, and what a turn reads, as one of the three levels a record is stored at. */
import * as z from "zod";
import { AccessLevelSchema, visibilityOf } from "../../domains/access-levels.js";
import { isRecord } from "../../domains/json-text.js";
import { ReaderLimitSchema } from "../../domains/readable.js";
import { SendsAboveCauseSchema } from "../../domains/refusal.js";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { UNNAMED_STEP_CAUSES } from "./refused-step.js";
import { EarlierRemedySchema } from "./stated-remedies.js";
import { INVALIDATION_DOMAINS } from "../domains/invalidation.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";

/** A limit whose ceiling is a stored level, `opened` among them. */
const LevelLimitSchema = ReaderLimitSchema.extend({ ceiling: AccessLevelSchema });
/** The causes the shape before this one held, from which an earlier update takes its own. */
export const LEVEL_LIMIT_CAUSES = [
	UNNAMED_STEP_CAUSES[0],
	...UNNAMED_STEP_CAUSES.slice(1).map((option) =>
		option === SendsAboveCauseSchema ? SendsAboveCauseSchema.extend({ receives: LevelLimitSchema, turn: LevelLimitSchema }) : option,
	),
] as const;

/** Returns the update of a type that waits in a queue, from its shape where a refusal's cause was `cause`: its topology, its schema, which spreads `QueuedFields`, and the form its declaration
 *  gives that schema. Each record is kept as it is where `next` states nothing else, since what a later cause states is optional. */
export const queuedCauseUpdate =
	(outcome: string, cause: z.ZodType, next: TRecordUpdate["next"] = (record) => record) =>
	(topology: TStoredDeclaration["topology"], queued: z.ZodObject, declared: (schema: z.ZodObject) => z.ZodType = (schema) => schema): TRecordUpdate => ({
		outcome,
		from: { topology, schema: declared(queued.safeExtend({ refused: cause.optional(), remedy: EarlierRemedySchema.optional() })) },
		next,
	});

/** Returns a limit with the visibility of its ceiling: a reader limited to `opened` read what a reader limited to public reads now. */
const visibleLimit = (limit: z.infer<typeof LevelLimitSchema>) => ({ ...limit, ceiling: visibilityOf(limit.ceiling) });

export const limitVisibilityUpdate = queuedCauseUpdate(
	"A queued record's refusal states what a receiver receives, and what a turn reads, as one of the two visibilities",
	z.discriminatedUnion("cause", LEVEL_LIMIT_CAUSES),
	(record) => {
		const { refused } = record;
		if (!isRecord(refused) || refused.cause !== REFUSAL_CAUSE.sendsAbove) return record;
		const { receives, turn } = z.object({ receives: LevelLimitSchema, turn: LevelLimitSchema }).parse(refused);
		return { ...record, refused: { ...refused, receives: visibleLimit(receives), turn: visibleLimit(turn) } };
	},
);

export const updates = INVALIDATION_DOMAINS.map(({ topology, schema }) => limitVisibilityUpdate(topology, z.instanceof(z.ZodObject).parse(schema)));
