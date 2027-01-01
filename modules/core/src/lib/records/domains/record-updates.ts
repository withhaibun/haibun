/**
 * The updates that bring the records a store holds to the shapes its types declare now. A store states the digest of the shape of each type's records
 * (`storedShapes`), and code reads the declared shape alone, so a store whose records have another shape is updated as it opens, or refused as it is. An
 * update is the one place that names an earlier shape: a module states its updates in its `updates` folder, and its stepper's concerns name the files.
 */
import * as z from "zod";
import { AccessLevelSchema } from "../../domains/access-levels.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import { curieOf, type TNode, type TRecordName } from "./unit.js";

/** What an update reads of a type's declaration: its schema and its topology. */
export type TStoredDeclaration = Pick<TDomainDefinition, "topology" | "schema">;

/** The files an instance keeps beside its records, as an update of the records that name them moves each to another name. */
// C-DECISION: a record names bytes that are there at each point of an update. A file has both names from before the page that updates its record until every record of the type is updated, since
// two records may state one file, and the update's place in the store states the files to remove.
export type TMovedFiles = {
	/** Gives the file at `from` the path `to` as well, below the instance's directory, where the digest of its content is `digest`. Returns the paths to remove once every record is
	 *  updated, none where `from` isn't that file, or undefined where `from` isn't a path that the instance keeps files at. */
	place(from: string, to: string, digest: string): readonly string[] | undefined;
	/** Removes the files at `paths`, as `place` returned them, each of which may be removed already. */
	remove(paths: readonly string[]): void;
};

/** Moves the file at `from` to `to` where the digest of its content is `digest`, and returns whether `from` is a path that the instance keeps files at. */
export type TMoveFile = (from: string, to: string, digest: string) => boolean;

/** Has the store create `node`, such as the collection a record is placed in, before the record is written, where it holds no record of that type and id. */
export type TCreateRecord = (node: TNode) => void;

/** An update of a type's records from the shape `from` declares to the shape the type's next update states as its `from`, or to the shape the type
 *  declares now where no update follows. `outcome` states what holds once it ends, as the record of its activity does. `next` returns what a record becomes: the
 *  node of the same record, with a reference to each record its edges reach. A field it leaves out or states as undefined is no longer held.
 *  It moves a file that the record names by `move`, and has the store create a record that an edge of the node reaches by `create`.
 *  `named` returns the id a record takes where the type names its records in another way than `from` did, from what the record states and the record that owns it, or undefined where none does.
 *  The store then moves every link to the record, and each part that is named from it. */
export type TRecordUpdate = {
	readonly outcome: string;
	readonly from: TStoredDeclaration;
	readonly next: (record: TNode, beside: readonly TNode[], move: TMoveFile, create: TCreateRecord) => TNode;
	/** The label of the type that some of the records are of now. `next` returns the node of that type for each of them, which keeps its id, its level and what wrote it. The store moves each link that
	 *  can reach the type to the record, and every other link keeps the name the record had, which opens the record. */
	readonly retypes?: string;
	/** The edge whose records `next` reads beside each record, as the store holds them, where what a record becomes depends on them. */
	readonly beside?: string;
	readonly named?: (record: TNode, owner: TRecordName | undefined) => string;
};

/** What the record of a rename lists for the instance's operator: the records whose field of the relation `rel` holds one of `values` once the rename ends, and what `said` states of them. */
export type TRenameListing = { readonly rel: string; readonly values: readonly string[]; readonly said: string };

/** A rename of values that the fields of any type's records hold, such as the access levels. `earlier` states the name each value had, by the name it has now. A store finds the fields by the types'
 *  schemas: each field whose schema lists renamed values alone. Every shape that an update leads from states the present names, so a rename precedes each update of a type's shape. */
export type TValueRename = { readonly outcome: string; readonly earlier: Readonly<Record<string, string>>; readonly lists: readonly TRenameListing[] };

/** An update that a module states: of the shape of one type's records, or of the names of values that the records of any type hold. */
export type TStatedUpdate = TRecordUpdate | TValueRename;
export const isValueRename = (update: TStatedUpdate): update is TValueRename => "earlier" in update;

/** The rename of values in the records of one type: the path of each field that holds one, the present name of each value by its earlier one, and the fields that each listing reads. */
export type TRenamedFields = {
	readonly paths: readonly (readonly string[])[];
	readonly names: Readonly<Record<string, string>>;
	readonly lists: readonly { readonly field: string; readonly values: readonly string[]; readonly said: string }[];
};
/** What a store renamed: the count of the records of the type, and the ids of the records that each listing of the rename finds. */
export type TRenamed = { readonly renamed: number; readonly listed: readonly (readonly string[])[] };

/** A record that a store held as a part of several others, by its typed CURIE, with those that owned it. */
const SharedPartSchema = z.strictObject({ part: z.string(), owners: z.array(z.string()).readonly() }).readonly();
export type TSharedPart = z.infer<typeof SharedPartSchema>;

/** What a listing found in the records of a type: how many records, and the ids of the first of them. */
const ListedSchema = z.strictObject({ said: z.string(), count: z.number().int(), ids: z.array(z.string()).readonly() }).readonly();
export type TListed = z.infer<typeof ListedSchema>;
/** The most ids that the record of an update names of each listing. */
export const LISTED_IDS = 20;

/** The update of one type's records that a store has begun and not ended: the shapes it leads from and to, the record of its activity as it started, the
 *  count of the records it updated, the records that it left to none of their owners, the place in the store's order of the last record it reached, or null before the first, the files to remove once it reached
 *  every record, what it lists for the operator, and whether it reached every record. */
export const UpdateRunSchema = z
	.strictObject({
		label: z.string(),
		from: z.string(),
		to: z.string(),
		activity: z.looseObject({ accessLevel: AccessLevelSchema }),
		updated: z.number().int(),
		shared: z.array(SharedPartSchema).readonly(),
		after: z.string().nullable(),
		moved: z.array(z.string()).readonly(),
		listed: z.array(ListedSchema).readonly(),
		ended: z.boolean(),
	})
	.readonly();
export type TUpdateRun = z.infer<typeof UpdateRunSchema>;

/** What a store holds of a type: the digest of its records' shape, or undefined where the store states none, whether it holds a record of the type, and the
 *  update of the type that hasn't ended. */
export type THeldShape = { readonly label: string; readonly digest: string | undefined; readonly holds: boolean; readonly run: TUpdateRun | undefined };

/** An update as it starts, with the rename that the store makes of the type's records in the transaction that first holds the update, so each record is renamed once. */
export type TStartingUpdate = { readonly run: TUpdateRun; readonly renames: TRenamedFields | undefined };

/** Returns the update `run` as the rename it starts with leaves it. An update that only renames ends with the rename, which reached every record. */
export const afterRename = (run: TUpdateRun, { lists }: TRenamedFields, { renamed, listed }: TRenamed): TUpdateRun => ({
	...run,
	updated: run.ended ? renamed : run.updated,
	listed: lists.flatMap(({ said }, at) => {
		const ids = listed[at] ?? [];
		return ids.length === 0 ? [] : [{ said, count: ids.length, ids: ids.slice(0, LISTED_IDS) }];
	}),
});

/** The most records a page of an update reads, whose transaction holds each of them until it ends. */
export const UPDATE_PAGE = 100;

/** Returns the update `run` as the page that read the rows at `places` and made `rewritten` of the records there leaves it: a page of fewer rows than it may read is the last. */
export function afterPage(run: TUpdateRun, places: readonly string[], rewritten: readonly TRewritten[]): TUpdateRun {
	const last = places.at(-1);
	const shared = rewritten.flatMap(({ record, leaves }) => (leaves === undefined ? [] : [{ part: curieOf(record), owners: leaves.owners.map(curieOf) }]));
	return {
		...run,
		updated: run.updated + rewritten.length,
		shared: [...run.shared, ...shared],
		moved: [...new Set([...run.moved, ...rewritten.flatMap(({ moved }) => moved)])],
		after: last === undefined ? run.after : last,
		ended: places.length < UPDATE_PAGE,
	};
}

/** Returns an update that another process ended, as this process reads it. */
export const endedElsewhere = (run: TUpdateRun): TUpdateRun => ({ ...run, ended: true });

/** Returns the update a store holds of the type that `run` would update, given what the store states of it, or undefined where `run` is to begin: the one that hasn't ended, or `run` as
 *  ended where the type's records no longer have the shape it leads from. */
export const heldElsewhere = (run: TUpdateRun, { digest, run: held }: Pick<THeldShape, "digest" | "run">): TUpdateRun | undefined =>
	held ?? (digest === run.from ? undefined : endedElsewhere(run));

/** What a held record becomes: the node of the record under the id it has, the id it takes, the files to remove that its earlier node named, the records to create before it, and, where the store held it as a part of several records, those that no longer own it and the
 *  activity that each of them links. */
export type TRewritten = {
	readonly node: TNode;
	readonly record: TRecordName;
	readonly id: string;
	readonly moved: readonly string[];
	readonly creates: readonly TNode[];
	readonly leaves?: { readonly owners: readonly TRecordName[]; readonly by: TRecordName };
};

/** The records that the edges an update reads reach from a record, by the edge. */
export type TBeside = Readonly<Record<string, readonly TNode[]>>;

/** What an update makes of the records it reads. `readsOwners` states whether it reads the records that own each, `beside` lists the edges whose records it reads beside each, and `of` returns what a record becomes, or undefined where this update made it
 *  so already, or leaves the record as it is: a record that takes another id can come after the place it was read at. */
export type TRewrite = {
	readonly readsOwners: boolean;
	readonly beside: readonly string[];
	readonly of: (record: TNode, owners: readonly TRecordName[], beside: TBeside) => TRewritten | undefined;
};

/** How a refusal ends that leaves the store as it was. */
const UNCHANGED = "Nothing in the store was changed.";

/** The refusal of a store that holds records of `labels` and doesn't state the shape they were written in. */
export const unstatedShapesRefusal = (labels: readonly string[]): string =>
	`the store holds ${labels.join(", ")} records and doesn't state the shape they were written in, so they can't be updated to the shape this version declares. ${UNCHANGED} Start the instance with an empty database, and import the records from their sources`;

/** The refusal of a store that holds records of `labels` in a shape no update leads from. */
export const noUpdateRefusal = (labels: readonly string[]): string =>
	`the store holds ${labels.join(", ")} records of another shape than this version declares, and no update leads from that shape. ${UNCHANGED} Start the version that wrote the store, or a version that has the update`;

/** The refusal of a store whose update of `labels` began under a version that declares another shape. */
export const otherUpdateRefusal = (labels: readonly string[]): string =>
	`an update of the store's ${labels.join(", ")} records began under another version and hasn't ended. ${UNCHANGED} Start the version that began it, which continues it, and then start this one`;

/** The refusal of an update that returns another record than the one it read, or its record at another level or with other writers. */
export const otherRecordRefusal = (field: string, read: unknown, returned: unknown): string =>
	`the update changes ${field} from ${JSON.stringify(read)} to ${JSON.stringify(returned)}. An update keeps the type, the id, the level and the audience of each record, and what it states of the activities that wrote it`;

/** The refusal of an update that gives a record the id `id`, which another record of the type `label` has. */
export const takenNameRefusal = (label: string, id: string): string => `the update names it ${id}, and the store holds another ${label} of that id`;

/** The refusal of an update of a type `label` that doesn't keep the document a key signed. No update can sign it again, and an update that dropped it would leave what the record states without its evidence. */
export const otherDocumentRefusal = (label: string): string =>
	`the update changes the signed document of the ${label} record. An update may change the fields beside the document, and keeps the document as its key signed it, with its media type`;

/** The refusal of an update that leaves out a record that the updated record owns by its edge `rel`, which the store would then hold without an owner. */
export const unlinkedOwnedRefusal = (rel: string): string =>
	`the update leaves out a record that this one owns by ${rel}. An update keeps the link to each record that a record owns, and states a content field again to change its text`;

/** The refusal of an update from a shape whose records are named by the field `read` to one that names them by `declared`. */
// C-DECISION: an update keeps the field that names a type's records, since a store reads, links and indexes each record by it while some records of the type are updated and others aren't.
export const otherIdFieldRefusal = (label: string, read: string, declared: string): string =>
	`the update of ${label} reads records whose id is in the field ${read}, and the type now declares the id field ${declared}. An update keeps the id field of a type. ${UNCHANGED}`;

/** The refusal of the update of one record, which names the record. The page that holds the record is undone, and the updates before it are kept. */
export class RecordNotUpdated extends Error {
	constructor(
		readonly record: TRecordName,
		cause: unknown,
	) {
		super(
			`${record.label} "${record.id}" wasn't updated: ${(cause instanceof Error ? cause.message : String(cause)).replace(/\.$/, "")}. The store keeps this record as it was, and the next start continues the update from its page`,
			{ cause },
		);
	}
}
