/** A type whose records state a bounded actionStatus, which a test reads by a class expression, and the records of it a test writes. */
import { MADE_HERE } from "../domains/record-identity.js";
import * as z from "zod";
import { declareDomain } from "../domains/declared-at.js";
import { Access, LinkRelations, PersistedVertexSchema } from "../domains/resources.js";
import { NODE_KEY } from "../records/domains/unit.js";

export const TASK = "Task";
export const TASK_STATUS = "actionStatus";
export const TASK_DOMAINS = [
	declareDomain({
		selectors: ["task"],
		schema: PersistedVertexSchema.extend({ id: z.string(), [TASK_STATUS]: z.enum(["open", "done"]), generatedAtTime: z.string() }),
		description: "A task.",
		topology: {
			persistedAs: TASK,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel, [TASK_STATUS]: LinkRelations.ACTION_STATUS.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
			edges: {},
		},
	}),
];

/** The node of the task `id` at `status`. */
export const taskNode = (id: string, status: string) => ({
	[NODE_KEY.type]: TASK,
	id,
	[TASK_STATUS]: status,
	generatedAtTime: "2026-12-10T00:00:00.000Z",
	accessLevel: Access.unrestricted,
});
