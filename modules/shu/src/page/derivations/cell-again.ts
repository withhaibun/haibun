/**
 * What a stale cell of a thread offers to evaluate it again. A step cell, a Note that holds a statement, is dispatched again by the
 * person who reads it, under the page's own key, since the staleness engine leaves a cell whose step writes flagged. The cell states its author, since a page writes only the cells its own key wrote. A question cell, a Note addressed to a record of a conversation's target type, is sent again to that record, the model its turn
 * named. A record that isn't a Note, a Note that reads as current, or a prose Note offers neither. A step cell that states the assertion
 * set it was proved under is proved again under that set.
 */
import { LinkRelations, NOTE_LABEL, NoteSchema } from "@haibun/core/lib/domains/resources.js";
import { CONVERSATION_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { NOTE_EDGE } from "@haibun/core/lib/domains/note-domain.js";
import { referencedNames } from "@haibun/core/lib/records/domains/unit.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TStaleness } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TStatedStatement } from "@haibun/core/lib/steps/domains/statement-value.js";
import type { TQuestionAgain } from "../../domains/schemas.js";

/** The kinds of cell a control evaluates again. */
export const CELL_KIND = { step: "step", question: "question" } as const;

/** A step cell: the cell, the statement it dispatches, the author of its Note, and the assertion set it is proved
 *  under, each where its Note states one. */
export type TStepCell = { readonly cell: TIndividualAddress; readonly statement: TStatedStatement; readonly author?: string; readonly assuming?: TIndividualAddress };

/** Whether another key than `caller` wrote the cell. */
export const writtenByAnother = ({ author }: TStepCell, caller: string | undefined): boolean => author !== undefined && author !== caller;

/** A stale cell's control: the step cell, or the question cell's turn and the model it is sent to. */
export type TCellAgain = ({ readonly kind: typeof CELL_KIND.step } & TStepCell) | ({ readonly kind: typeof CELL_KIND.question } & TQuestionAgain);

/** A Note's fields a control reads: the statement a step cell holds, and who wrote it. */
const CellFieldsSchema = NoteSchema.pick({ statement: true, author: true }).partial();

/**
 * The control the record `record`, held as `vertex` with the records `addressees` its `addressedTo` edges name, offers where `stale`
 * states it stale: a step cell where it holds a statement, with the assertion set its `assuming` edge names, and else a question cell where it is addressed to a record of one of the
 * conversation target types `targetTypes`, which states the conversation it is in as its context.
 */
export function cellAgainOf(
	record: TIndividualAddress,
	vertex: Readonly<Record<string, unknown>>,
	addressees: readonly TIndividualAddress[],
	stale: TStaleness | undefined,
	targetTypes: readonly string[],
): TCellAgain | undefined {
	if (record.persistedAs !== NOTE_LABEL || stale === undefined || !("invalidation" in stale) || stale.invalidation === null) return undefined;
	const fields = CellFieldsSchema.parse(vertex);
	if (fields.statement !== undefined) {
		const [set] = referencedNames(vertex[NOTE_EDGE.assuming]);
		return {
			kind: CELL_KIND.step,
			cell: record,
			statement: fields.statement,
			...(fields.author === undefined ? {} : { author: fields.author }),
			...(set === undefined ? {} : { assuming: { persistedAs: set.label, id: set.id } }),
		};
	}
	const again = questionAgainOf(record, vertex, addressees, targetTypes);
	return again === undefined ? undefined : { kind: CELL_KIND.question, ...again };
}

/** What sends the question `record` again, held as `vertex` with the records `addressees` it is addressed to: the conversation it states as its context, its turn and the model it was sent to,
 *  where it is in a conversation and is addressed to a record of one of the conversation target types `targetTypes`. */
export function questionAgainOf(
	record: TIndividualAddress,
	vertex: Readonly<Record<string, unknown>>,
	addressees: readonly TIndividualAddress[],
	targetTypes: readonly string[],
): TQuestionAgain | undefined {
	const model = addressees.find(({ persistedAs }) => targetTypes.includes(persistedAs));
	const conversation = referencedNames(vertex[LinkRelations.CONTEXT.rel]).find(({ label }) => label === CONVERSATION_LABEL);
	if (model === undefined || conversation === undefined) return undefined;
	return { session: conversation.id, question: record.id, targetType: model.persistedAs, target: model.id };
}
