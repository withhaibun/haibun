import { itemAt } from "../../domains/item-at.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PRIVATE_DIRECTORY_MODE } from "../../domains/file-modes.js";
import { setTimeout } from "node:timers/promises";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import * as z from "zod";
import { AccessLevelSchema, LinkRelations } from "../../domains/resources.js";
import type { TQuad, TQuadPattern } from "../../steps/domains/quad-types.js";
import type { IUpdatedLayer } from "../ports.js";
import type { TRecordName } from "../domains/unit.js";
import type { TStoredShapes } from "../domains/stored-shapes.js";
import { UpdateRunSchema, type THeldShape, type TRenamed, type TRenamedFields, type TUpdateRun } from "../domains/record-updates.js";
import { fromJsonText } from "../../domains/json-text.js";

/** Configuration for a SQLite-backed quad layer. */
export type TSqliteQuadLayerOptions = {
	/** File path or `":memory:"` for an in-memory SQLite database. */
	path: string;
	/** Enable `PRAGMA journal_mode = WAL` and `PRAGMA synchronous = FULL` for crash-safe file writes. */
	wal: boolean;
	/** Whether the file holds only what can be made again, such as the evidence of tests a run repeats: opening a file whose quads are laid out
	 *  otherwise, or that holds records of another shape, then empties it. A file that isn't disposable is refused, as it is. */
	disposable: boolean;
	/** The digest of the shape of each type the file's records are written and read as (`storedShapes`), which the file keeps. */
	shapes: TStoredShapes;
	/** The most quads the database holds. A write of a quad it doesn't hold, once it holds this many, is refused. */
	bound: number;
};

const QuadRowSchema = z.object({
	named_graph: z.string(),
	subject: z.string(),
	predicate: z.string(),
	object_json: z.string(),
	object_type: z.string(),
	access_level: AccessLevelSchema,
	timestamp: z.number(),
});
const GraphRowSchema = z.object({ named_graph: z.string() });
const HeldRowSchema = z.object({ held: z.number() });

/** The key of the row of `meta` that holds the number of quads the file holds. Triggers keep it in the transaction of each insert and
 *  delete, so every connection to the file, in any process, reads one count. */
const HELD_KEY = "held";

/** The key of the row of `meta` that holds the digest of the shape of the records of the type `label`. */
const shapeKey = (label: string): string => `shape:${label}`;

/** The key of the row of `meta` that holds the update of the records of the type `label` that hasn't ended. */
const updateKey = (label: string): string => `update:${label}`;
const MetaRowSchema = z.object({ value: z.string() });
const SubjectRowSchema = z.object({ subject: z.string() });

/** States that a file opens so its records can be updated: the file keeps the shapes it states, and `declareShapes` compares them once it is updated. */
const FOR_UPDATE = Symbol("for update");

/** How long a write waits for another connection's transaction on the file to end before it fails: two runs of one repository write one
 *  store, and a transaction of either is short. */
export const STORE_BUSY_WAIT_MS = 30_000;

/** SQLite's result code of a file another connection holds for writing. */
const SQLITE_BUSY = 5;
/** The result code `node:sqlite` states on an error SQLite returned. */
const SqliteErrorSchema = z.object({ errcode: z.number() });

/** The type of the object of a quad that isn't an edge. A literal and an edge under one relation can hold one text, as an edge field holds its
 *  target's id beside the edge, so the object's type is in a quad's key, where SQLite would hold each null apart from every other. */
const LITERAL = "";

/** The records a read of old records names in one page. */
const OLD_RECORDS_PAGE = 500;

const MEMORY_PATH = ":memory:";

/** The columns of the table of quads, and the key that names one. */
const QUADS_COLUMNS = `(
	named_graph  TEXT NOT NULL,
	subject      TEXT NOT NULL,
	predicate    TEXT NOT NULL,
	object_json  TEXT NOT NULL,
	object_type  TEXT NOT NULL DEFAULT '${LITERAL}',
	access_level TEXT NOT NULL,
	timestamp    INTEGER NOT NULL,
	PRIMARY KEY (named_graph, subject, predicate, object_json, object_type)
)`;

/** The columns of the table `quads` of a file, each with its type, whether it refuses null, its default and its place in the key. */
const LAYOUT_SQL = "SELECT name, type, [notnull], dflt_value, pk FROM pragma_table_info('quads')";

/** Returns the layout of the quads `db` holds as text, which is empty where it holds no table of them. */
const layoutOf = (db: DatabaseSync): string =>
	db
		.prepare(LAYOUT_SQL)
		.all()
		.map((column) => Object.values(column).join(" "))
		.join(", ");

/** Returns the layout this layer reads and writes, as SQLite states the one `QUADS_COLUMNS` makes. */
function ownLayout(): string {
	const db = new DatabaseSync(MEMORY_PATH);
	try {
		db.exec(`CREATE TABLE quads ${QUADS_COLUMNS}`);
		return layoutOf(db);
	} finally {
		db.close();
	}
}

// C-DECISION: a file laid out otherwise, or whose records have another shape, is never converted. A disposable one starts again empty, as a file that isn't
// there does, and one that may hold the only copy of its records is refused and left as it is.
/** Removes the tables of a file, whose triggers and indexes go with them. */
const EMPTY_SQL = "DROP TABLE IF EXISTS quads; DROP TABLE IF EXISTS meta;";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS quads ${QUADS_COLUMNS};
CREATE INDEX IF NOT EXISTS idx_quads_graph_subject   ON quads (named_graph, subject);
CREATE INDEX IF NOT EXISTS idx_quads_graph_predicate_object ON quads (named_graph, predicate, object_json);
CREATE INDEX IF NOT EXISTS idx_quads_graph_object    ON quads (named_graph, object_json);
CREATE INDEX IF NOT EXISTS idx_quads_graph_time      ON quads (named_graph, timestamp);
CREATE TABLE IF NOT EXISTS meta (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
INSERT INTO meta (key, value) SELECT '${HELD_KEY}', (SELECT COUNT(*) FROM quads) WHERE NOT EXISTS (SELECT 1 FROM meta WHERE key = '${HELD_KEY}');
CREATE TRIGGER IF NOT EXISTS quads_held_added AFTER INSERT ON quads BEGIN UPDATE meta SET value = value + 1 WHERE key = '${HELD_KEY}'; END;
CREATE TRIGGER IF NOT EXISTS quads_held_removed AFTER DELETE ON quads BEGIN UPDATE meta SET value = value - 1 WHERE key = '${HELD_KEY}'; END;
`;

/** The read of each quad's row, whose conditions follow. */
const SELECT_QUADS = `SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads`;

/** The named graphs of the quads, each found from the one before it by the index of the key, so the read takes as long as there are graphs, however many quads each holds. */
const GRAPHS_SQL = `WITH RECURSIVE held(named_graph) AS (
	SELECT MIN(named_graph) FROM quads
	UNION ALL SELECT (SELECT MIN(named_graph) FROM quads WHERE named_graph > held.named_graph) FROM held WHERE held.named_graph IS NOT NULL
) SELECT named_graph FROM held WHERE named_graph IS NOT NULL`;

/** The type of a quad's object as its row states it. */
const typeOf = ({ objectType }: TQuad): string => (objectType === undefined ? LITERAL : objectType);

function rowToQuad(raw: unknown): TQuad {
	const row = QuadRowSchema.parse(raw);
	return {
		namedGraph: row.named_graph,
		subject: row.subject,
		predicate: row.predicate,
		object: z.unknown().parse(JSON.parse(row.object_json)),
		...(row.object_type === LITERAL ? {} : { objectType: row.object_type }),
		accessLevel: row.access_level,
		timestamp: row.timestamp,
	};
}

/** The statement that a store holds its bound of quads, which a refused write states with the subject it refused. */
export const storeFullStatement = (path: string, held: number): string => `the store at ${path} is full: it has ${held} quads, which is its configured limit`;
/** The refusal of a store whose bound is not a whole number above 0, naming the bound it was configured with. */
export const storeLimitRefusal = (path: string, bound: number): string =>
	`the store at ${path} is configured with a limit of ${bound} quads. The limit must be a whole number above 0.`;
/** The refusal of a file whose quads are laid out otherwise than this layer reads them, where it may hold the only copy of its records. */
export const storeLayoutRefusal = (path: string): string =>
	`the store at ${path} has a different layout from the one this version reads, so it was left unchanged. Name another file for the store.`;
/** The refusal of a file that holds records of another shape than this version declares, where it may hold the only copy of them, naming their types. */
export const storeShapeRefusal = (path: string, labels: readonly string[]): string =>
	`the store at ${path} holds ${labels.join(", ")} records of another shape than this version declares, so it was left unchanged. Name another file for the store.`;
/** The refusal of a change in a transaction that SQLite ended after an earlier error, such as a full disk. */
export const transactionEndedRefusal = (path: string): string =>
	`an earlier error ended the transaction on the store at ${path}, so none of its changes were kept. Free disk space if the disk is full, then try again.`;

/**
 * SQLite-backed implementation of `IUpdatedLayer` over Node's built-in `node:sqlite`.
 * Supports `:memory:` or file-backed persistence, and optional WAL durability.
 */
export class SqliteQuadLayer implements IUpdatedLayer {
	readonly #db: DatabaseSync;
	readonly #opts: TSqliteQuadLayerOptions;
	#txDepth = 0;
	#closed = false;
	/** How long, in ms, the transactions of this layer have held the process. */
	#heldMs = 0;

	readonly #insertStmt: StatementSync;
	readonly #heldStmt: StatementSync;
	readonly #countStmt: StatementSync;
	readonly #deleteStmt: StatementSync;
	readonly #selectAllStmt: StatementSync;
	readonly #selectGraphsStmt: StatementSync;
	readonly #selectByGraphStmt: StatementSync;
	readonly #selectBySubjectStmt: StatementSync;
	readonly #selectBySubjectAllStmt: StatementSync;
	readonly #selectByPredicateStmt: StatementSync;
	readonly #selectByGraphPredicateStmt: StatementSync;
	readonly #selectByGraphPredicateObjectStmt: StatementSync;
	readonly #selectByGraphObjectStmt: StatementSync;
	readonly #writtenBeforeStmt: StatementSync;

	/** Opens a file whose records are updated to the shapes this version declares before anything else reads them. */
	static forUpdate(opts: TSqliteQuadLayerOptions): SqliteQuadLayer {
		return new SqliteQuadLayer(opts, FOR_UPDATE);
	}

	constructor(opts: TSqliteQuadLayerOptions, opening?: typeof FOR_UPDATE) {
		if (!Number.isInteger(opts.bound) || opts.bound < 1) throw new Error(storeLimitRefusal(opts.path, opts.bound));
		this.#opts = opts;
		if (opts.path !== MEMORY_PATH) mkdirSync(dirname(opts.path), { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
		this.#db = new DatabaseSync(opts.path, { timeout: STORE_BUSY_WAIT_MS });
		if (opts.wal && opts.path !== MEMORY_PATH) this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
		// The layout and the shapes are read, the count taken and its triggers made in one transaction, so no other connection's change falls between them.
		this.transact(() => {
			const layout = layoutOf(this.#db);
			if (layout !== "" && layout !== ownLayout()) this.#startAgain(storeLayoutRefusal(opts.path));
			this.#db.exec(SCHEMA_SQL);
			if (opening !== FOR_UPDATE) this.declareShapes();
		});
		this.#insertStmt = this.#db.prepare(
			`INSERT INTO quads (named_graph, subject, predicate, object_json, object_type, access_level, timestamp)
			 VALUES (?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT (named_graph, subject, predicate, object_json, object_type) DO UPDATE SET
			   access_level = excluded.access_level,
			   timestamp = excluded.timestamp`,
		);
		this.#deleteStmt = this.#db.prepare("DELETE FROM quads WHERE named_graph = ? AND subject = ? AND predicate = ? AND object_json = ? AND object_type = ?");
		this.#heldStmt = this.#db.prepare("SELECT 1 FROM quads WHERE named_graph = ? AND subject = ? AND predicate = ? AND object_json = ? AND object_type = ?");
		this.#countStmt = this.#db.prepare(`SELECT CAST(value AS INTEGER) AS held FROM meta WHERE key = '${HELD_KEY}'`);
		this.#selectAllStmt = this.#db.prepare(`${SELECT_QUADS} ORDER BY rowid ASC`);
		this.#selectGraphsStmt = this.#db.prepare(GRAPHS_SQL);
		this.#selectByGraphStmt = this.#db.prepare(`${SELECT_QUADS} WHERE named_graph = ? ORDER BY rowid ASC`);
		this.#selectBySubjectStmt = this.#db.prepare(`${SELECT_QUADS} WHERE named_graph = ? AND subject = ? ORDER BY rowid ASC`);
		this.#selectBySubjectAllStmt = this.#db.prepare(`${SELECT_QUADS} WHERE subject = ? ORDER BY rowid ASC`);
		this.#selectByPredicateStmt = this.#db.prepare(`${SELECT_QUADS} WHERE predicate = ? ORDER BY rowid ASC`);
		this.#selectByGraphPredicateStmt = this.#db.prepare(`${SELECT_QUADS} WHERE named_graph = ? AND predicate = ? ORDER BY rowid ASC`);
		this.#selectByGraphPredicateObjectStmt = this.#db.prepare(`${SELECT_QUADS} WHERE named_graph = ? AND predicate = ? AND object_json = ? ORDER BY rowid ASC`);
		this.#writtenBeforeStmt = this.#db.prepare(
			`SELECT DISTINCT subject FROM quads AS held INDEXED BY idx_quads_graph_time WHERE named_graph = ? AND timestamp < ? AND subject > ?
			 AND NOT EXISTS (SELECT 1 FROM quads WHERE named_graph = held.named_graph AND subject = held.subject AND timestamp >= ?) ORDER BY subject LIMIT ?`,
		);
		this.#selectByGraphObjectStmt = this.#db.prepare(`${SELECT_QUADS} WHERE named_graph = ? AND object_json = ? ORDER BY rowid ASC`);
	}

	/** Empties a disposable file, and refuses any other with `refusal`. */
	#startAgain(refusal: string): void {
		if (!this.#opts.disposable) throw new Error(refusal);
		this.#db.exec(EMPTY_SQL);
	}

	/** States the shape of each type the file's records are written and read as. A file that holds records of another shape is refused, or emptied where it is disposable. */
	declareShapes(): void {
		this.transact(() => {
			const reshaped = this.#reshaped();
			if (reshaped.length > 0) this.#startAgain(storeShapeRefusal(this.#opts.path, reshaped));
			this.#db.exec(SCHEMA_SQL);
			for (const [label, digest] of Object.entries(this.#opts.shapes)) this.#state(shapeKey(label), digest);
		});
	}

	/** Holds `value` in the row `key` of `meta`. */
	#state(key: string, value: string): void {
		this.#db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
	}

	/** Returns the value of the row `key` of `meta`, or undefined where it holds none. */
	#stated(key: string): string | undefined {
		return MetaRowSchema.optional().parse(this.#db.prepare("SELECT value FROM meta WHERE key = ?").get(key))?.value;
	}

	/** Returns the update of the records of the type `label` that hasn't ended, or undefined where the file holds none. */
	updateOf(label: string): TUpdateRun | undefined {
		return fromJsonText(UpdateRunSchema)
			.optional()
			.parse(this.#stated(updateKey(label)));
	}

	/** Returns what the file holds of the type `label`. */
	heldShape(label: string): THeldShape {
		const holds = this.#db.prepare("SELECT 1 FROM quads WHERE named_graph = ? LIMIT 1").get(label) !== undefined;
		return { label, digest: this.#stated(shapeKey(label)), holds, run: this.updateOf(label) };
	}

	/** Renames the values of the fields of every record of the type `label`. Each quad states its record's level in a column of its own, which is renamed in every quad, as a
	 *  read of the edges that reach a record reads the quads of types this process doesn't declare too. */
	renameValues(label: string, { paths, names, lists }: TRenamedFields): TRenamed {
		const renames = Object.entries(names);
		for (const [field = "", ...within] of paths) {
			const at = `$${within.map((key) => `.${JSON.stringify(key)}`).join("")}`;
			const value = this.#db.prepare(
				"UPDATE quads SET object_json = json_set(object_json, ?1, ?2) WHERE named_graph = ?3 AND predicate = ?4 AND object_type = ?5 AND json_extract(object_json, ?1) = ?6",
			);
			for (const [earlier, present] of renames) value.run(at, present, label, field, LITERAL, earlier);
			if (field !== LinkRelations.ACCESS_LEVEL.rel) continue;
			const level = this.#db.prepare("UPDATE quads SET access_level = ? WHERE access_level = ?");
			for (const [earlier, present] of renames) level.run(present, earlier);
		}
		const subjects = this.#db.prepare("SELECT COUNT(DISTINCT subject) AS held FROM quads WHERE named_graph = ?");
		const listing = this.#db.prepare(`SELECT DISTINCT subject FROM quads, json_each(quads.object_json) AS each
			WHERE named_graph = ? AND predicate = ? AND each.value IN (SELECT value FROM json_each(?)) ORDER BY subject`);
		return {
			renamed: HeldRowSchema.parse(subjects.get(label)).held,
			listed: lists.map(({ field, values }) => listing.all(label, field, JSON.stringify(values)).map((row) => SubjectRowSchema.parse(row).subject)),
		};
	}

	/** Holds an update of the records of a type as it stands, during which the file states no shape of them. */
	holdUpdate(run: TUpdateRun): void {
		this.transact(() => {
			this.#drop(shapeKey(run.label));
			this.#state(updateKey(run.label), JSON.stringify(run));
		});
	}

	/** Drops an update that ended, and states the shape its records have. */
	endUpdate({ label, to }: TUpdateRun): void {
		this.transact(() => {
			this.#drop(updateKey(label));
			this.#state(shapeKey(label), to);
		});
	}

	#drop(key: string): void {
		this.#db.prepare("DELETE FROM meta WHERE key = ?").run(key);
	}

	/** Returns the next `limit` subjects of a graph after `after` in the order of their names, or from the first where it is null. */
	subjectsAfter(namedGraph: string, after: string | null, limit: number): string[] {
		const subjects = this.#db.prepare("SELECT DISTINCT subject FROM quads WHERE named_graph = ? AND subject > ? ORDER BY subject LIMIT ?");
		return subjects.all(namedGraph, after === null ? "" : after, limit).map((row) => SubjectRowSchema.parse(row).subject);
	}

	/** Returns the types of the records the file holds whose shape isn't the one it states for them. A type this process doesn't declare isn't compared, since it reads none
	 *  of its records. */
	#reshaped(): string[] {
		const held = Object.entries(this.#opts.shapes).map(([label, declared]) => ({ ...this.heldShape(label), declared }));
		return held.filter(({ holds, digest, declared }) => holds && digest !== declared).map(({ label }) => label);
	}

	/** Returns the number of quads the file holds, as the last committed transaction of any connection to it left it. */
	#count(): number {
		return HeldRowSchema.parse(this.#countStmt.get()).held;
	}

	/** Human-readable summary of the store's backing path and durability mode. */
	describe(): string {
		const mode = this.#opts.wal && this.#opts.path !== MEMORY_PATH ? ", WAL" : "";
		return `sqlite ${this.#opts.path}${mode}`;
	}

	*[Symbol.iterator](): IterableIterator<TQuad> {
		for (const row of this.#selectAllStmt.all()) yield rowToQuad(row);
	}

	/** Adds a quad, or replaces the one held under its graph, subject, predicate, object and object's type. Throws where the quad is new and the
	 *  database holds its bound. */
	add(quad: TQuad): void {
		const [object, type] = [JSON.stringify(quad.object), typeOf(quad)];
		this.#within(() => {
			const isNew = this.#heldStmt.get(quad.namedGraph, quad.subject, quad.predicate, object, type) === undefined;
			const held = isNew ? this.#count() : 0;
			if (isNew && held >= this.#opts.bound)
				throw new Error(
					`${storeFullStatement(this.#opts.path, held)}, so ${quad.subject} can't be written. Remove the store's file to start an empty one, or raise the store's configured limit.`,
				);
			this.#insertStmt.run(quad.namedGraph, quad.subject, quad.predicate, object, type, quad.accessLevel, quad.timestamp);
		});
	}

	delete(quad: TQuad): void {
		this.#deleteStmt.run(quad.namedGraph, quad.subject, quad.predicate, JSON.stringify(quad.object), typeOf(quad));
	}

	graphs(): string[] {
		return this.#selectGraphsStmt.all().map((row) => GraphRowSchema.parse(row).named_graph);
	}

	ofGraph(namedGraph: string): TQuad[] {
		return this.#selectByGraphStmt.all(namedGraph).map(rowToQuad);
	}

	ofSubject(namedGraph: string, subject: string): TQuad[] {
		return this.#selectBySubjectStmt.all(namedGraph, subject).map(rowToQuad);
	}

	/** The quads a pattern can match, from the index of the most fields the pattern names. A pattern of a graph, a predicate and an object
	 *  reads the quads that hold all three, so a read of the records with one value of a field doesn't read the field's every quad. A pattern
	 *  of an object alone reads each graph's quads of the object. */
	candidates(pattern: TQuadPattern): TQuad[] {
		const { namedGraph, subject, predicate, object } = pattern;
		if (namedGraph !== undefined && subject !== undefined) return this.ofSubject(namedGraph, subject);
		if (namedGraph !== undefined && predicate !== undefined) {
			if (object !== undefined) return this.#selectByGraphPredicateObjectStmt.all(namedGraph, predicate, JSON.stringify(object)).map(rowToQuad);
			return this.#selectByGraphPredicateStmt.all(namedGraph, predicate).map(rowToQuad);
		}
		// A read of the edges that reach a record, such as its incoming edges, reads the quads of a graph whose object is that record's id.
		if (namedGraph !== undefined && object !== undefined) return this.#selectByGraphObjectStmt.all(namedGraph, JSON.stringify(object)).map(rowToQuad);
		if (namedGraph !== undefined) return this.ofGraph(namedGraph);
		if (subject !== undefined) return this.#selectBySubjectAllStmt.all(subject).map(rowToQuad);
		if (object !== undefined) return this.graphs().flatMap((graph) => this.#selectByGraphObjectStmt.all(graph, JSON.stringify(object)).map(rowToQuad));
		if (predicate !== undefined) return this.#selectByPredicateStmt.all(predicate).map(rowToQuad);
		return [...this];
	}

	edgesTo({ label, id }: TRecordName): TQuad[] {
		return this.candidates({ object: id }).filter(({ objectType }) => objectType === label);
	}

	/** Reads by the index of time, so a store of many recent records is read for its old ones alone. */
	*writtenBefore(time: number): Generator<TRecordName[]> {
		for (const label of this.graphs())
			for (let after = "", names = this.#oldOf(label, time, after); names.length > 0; names = this.#oldOf(label, time, after)) {
				yield names;
				after = itemAt(names, names.length - 1).id;
			}
	}

	/** The next page of the subjects of a graph after `after`, in the order of their names, that no write has reached since `time`. */
	#oldOf(label: string, time: number, after: string): TRecordName[] {
		return this.#writtenBeforeStmt.all(label, time, after, time, OLD_RECORDS_PAGE).map((row) => ({ label, id: SubjectRowSchema.parse(row).subject }));
	}

	removeWhere(candidates: Iterable<TQuad>, matches: (quad: TQuad) => boolean): TQuad[] {
		const removed = [...candidates].filter(matches);
		for (const quad of removed) this.delete(quad);
		return removed;
	}

	clear(): void {
		this.#db.exec("DELETE FROM quads");
	}

	/** Runs `fn` in the transaction in progress, or in one of its own where none is. */
	#within<T>(fn: () => T): T {
		return this.#txDepth > 0 ? fn() : this.transact(fn);
	}

	/** Runs `fn` in one transaction, or in a savepoint of the transaction in progress, so a failure of `fn` undoes its own changes alone. */
	transact<T>(fn: () => T): T {
		return this.#txDepth > 0 ? this.#inSavepoint(fn) : this.#inTransaction(fn);
	}

	#inTransaction<T>(fn: () => T): T {
		const began = performance.now();
		this.#begin();
		this.#txDepth++;
		try {
			const result = fn();
			this.#db.exec("COMMIT");
			return result;
		} catch (err) {
			// SQLite ends a transaction itself on some errors, such as a full disk, and one it ended holds nothing to roll back.
			if (this.#db.isTransaction) this.#db.exec("ROLLBACK");
			throw err;
		} finally {
			this.#txDepth--;
			this.#heldMs += performance.now() - began;
		}
	}

	/** Refuses a savepoint once SQLite has ended the transaction, since a savepoint outside a transaction commits on its own. */
	#assertInTransaction(): void {
		if (!this.#db.isTransaction) throw new Error(transactionEndedRefusal(this.#opts.path));
	}

	#inSavepoint<T>(fn: () => T): T {
		this.#assertInTransaction();
		const savepoint = `nested_${this.#txDepth}`;
		this.#db.exec(`SAVEPOINT ${savepoint}`);
		this.#txDepth++;
		try {
			const result = fn();
			this.#db.exec(`RELEASE ${savepoint}`);
			return result;
		} catch (err) {
			if (this.#db.isTransaction) this.#db.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
			throw err;
		} finally {
			this.#txDepth--;
		}
	}

	/** Returns the pause of a batch that starts: each call resolves after as long as the transactions since the batch started or last paused
	 *  took, so a batch leaves its process at least half of its time. A request the process serves meanwhile takes many turns of the event
	 *  loop, one for each message to its graph engine, so a pause of one turn would serve it one message for each transaction. */
	pausing(): () => Promise<void> {
		let from = this.#heldMs;
		return async () => {
			const held = this.#heldMs - from;
			from = this.#heldMs;
			await setTimeout(held);
		};
	}

	/** Begins a transaction that holds the file for writing. Throws where another connection held it past `STORE_BUSY_WAIT_MS`. */
	#begin(): void {
		try {
			this.#db.exec("BEGIN IMMEDIATE");
		} catch (err) {
			if (SqliteErrorSchema.safeParse(err).data?.errcode !== SQLITE_BUSY) throw err;
			throw new Error(
				`another process was writing to the store at ${this.#opts.path} for more than ${STORE_BUSY_WAIT_MS} ms, so this write couldn't start. Wait for the other process to finish, or stop it, then try again.`,
				{ cause: err },
			);
		}
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#db.close();
	}
}
