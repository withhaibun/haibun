import { setTimeout } from "node:timers/promises";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import * as z from "zod";
import { AccessLevelSchema } from "../../domains/resources.js";
import type { TQuad, TQuadPattern } from "../../steps/domains/quad-types.js";
import type { IQuadLayer } from "../../steps/ports.js";

/** Configuration for a SQLite-backed quad layer. */
export type TSqliteQuadLayerOptions = {
	/** File path or `":memory:"` for an in-memory SQLite database. */
	path: string;
	/** Enable `PRAGMA journal_mode = WAL` and `PRAGMA synchronous = FULL` for crash-safe file writes. */
	wal: boolean;
	/** Open in read-only mode, refusing all mutations. */
	readOnly: boolean;
	/** The most quads the database holds. A write of a quad it doesn't hold, once it holds this many, is refused. */
	bound: number;
};

const QuadRowSchema = z.object({
	named_graph: z.string(),
	subject: z.string(),
	predicate: z.string(),
	object_json: z.string(),
	object_type: z.string().nullable(),
	access_level: AccessLevelSchema,
	timestamp: z.number(),
});
const GraphRowSchema = z.object({ named_graph: z.string() });
const HeldRowSchema = z.object({ held: z.number() });

/** The key of the row of `meta` that holds the number of quads the file holds. Triggers keep it in the transaction of each insert and
 *  delete, so every connection to the file, in any process, reads one count. */
const HELD_KEY = "held";

/** How long a write waits for another connection's transaction on the file to end before it fails: two runs of one repository write one
 *  store, and a transaction of either is short. */
export const STORE_BUSY_WAIT_MS = 30_000;

/** SQLite's result code of a file another connection holds for writing. */
const SQLITE_BUSY = 5;
/** The result code `node:sqlite` states on an error SQLite returned. */
const SqliteErrorSchema = z.object({ errcode: z.number() });

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS quads (
	named_graph  TEXT NOT NULL,
	subject      TEXT NOT NULL,
	predicate    TEXT NOT NULL,
	object_json  TEXT NOT NULL,
	object_type  TEXT,
	access_level TEXT NOT NULL,
	timestamp    INTEGER NOT NULL,
	PRIMARY KEY (named_graph, subject, predicate, object_json)
);
CREATE INDEX IF NOT EXISTS idx_quads_graph_subject   ON quads (named_graph, subject);
DROP INDEX IF EXISTS idx_quads_graph_predicate;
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

const MEMORY_PATH = ":memory:";

function rowToQuad(raw: unknown): TQuad {
	const row = QuadRowSchema.parse(raw);
	return {
		namedGraph: row.named_graph,
		subject: row.subject,
		predicate: row.predicate,
		object: z.unknown().parse(JSON.parse(row.object_json)),
		...(row.object_type === null ? {} : { objectType: row.object_type }),
		accessLevel: row.access_level,
		timestamp: row.timestamp,
	};
}

/**
 * SQLite-backed implementation of `IQuadLayer` over Node's built-in `node:sqlite`.
 * Supports `:memory:` or file-backed persistence, optional WAL durability, and `readOnly` mode.
 */
/** The statement that a store holds its bound of quads, which a refused write states with the subject it refused. */
export const storeFullStatement = (path: string, held: number): string => `the store at ${path} is full: it has ${held} quads, which is its configured limit`;
/** The refusal of a store whose bound is not a whole number above 0, naming the bound it was configured with. */
export const storeLimitRefusal = (path: string, bound: number): string =>
	`the store at ${path} is configured with a limit of ${bound} quads. The limit must be a whole number above 0.`;
/** The message for a write to a store that was opened read-only. */
export const storeReadOnlyRefusal = (path: string): string => `the store at ${path} was opened read-only, so it can't be written to`;
/** The refusal of a change in a transaction that SQLite ended after an earlier error, such as a full disk. */
export const transactionEndedRefusal = (path: string): string =>
	`an earlier error ended the transaction on the store at ${path}, so none of its changes were kept. Free disk space if the disk is full, then try again.`;

export class SqliteQuadLayer implements IQuadLayer {
	readonly #db: DatabaseSync;
	readonly #opts: TSqliteQuadLayerOptions;
	#txDepth = 0;
	#closed = false;
	/** How long, in ms, the transactions of this layer have held the process. */
	#heldMs = 0;

	readonly #insertStmt: StatementSync | undefined;
	readonly #heldStmt: StatementSync;
	readonly #countStmt: StatementSync | undefined;
	readonly #deleteStmt: StatementSync | undefined;
	readonly #selectAllStmt: StatementSync;
	readonly #selectGraphsStmt: StatementSync;
	readonly #selectByGraphStmt: StatementSync;
	readonly #selectBySubjectStmt: StatementSync;
	readonly #selectBySubjectAllStmt: StatementSync;
	readonly #selectByPredicateStmt: StatementSync;
	readonly #selectByGraphPredicateStmt: StatementSync;
	readonly #selectByGraphPredicateObjectStmt: StatementSync;
	readonly #selectByGraphObjectStmt: StatementSync;

	constructor(opts: TSqliteQuadLayerOptions) {
		if (!Number.isInteger(opts.bound) || opts.bound < 1) throw new Error(storeLimitRefusal(opts.path, opts.bound));
		this.#opts = opts;
		this.#db = new DatabaseSync(opts.path, { readOnly: opts.readOnly, timeout: STORE_BUSY_WAIT_MS });
		if (!opts.readOnly) {
			if (opts.wal && opts.path !== MEMORY_PATH) {
				this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
			}
			// The count is taken and its triggers made in one transaction, so no other connection's insert falls between them.
			this.transact(() => this.#db.exec(SCHEMA_SQL));
			this.#insertStmt = this.#db.prepare(
				`INSERT INTO quads (named_graph, subject, predicate, object_json, object_type, access_level, timestamp)
				 VALUES (?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT (named_graph, subject, predicate, object_json) DO UPDATE SET
				   object_type = excluded.object_type,
				   access_level = excluded.access_level,
				   timestamp = excluded.timestamp`,
			);
			this.#deleteStmt = this.#db.prepare("DELETE FROM quads WHERE named_graph = ? AND subject = ? AND predicate = ? AND object_json = ?");
		}
		this.#heldStmt = this.#db.prepare("SELECT 1 FROM quads WHERE named_graph = ? AND subject = ? AND predicate = ? AND object_json = ?");
		this.#countStmt = opts.readOnly ? undefined : this.#db.prepare(`SELECT CAST(value AS INTEGER) AS held FROM meta WHERE key = '${HELD_KEY}'`);
		this.#selectAllStmt = this.#db.prepare("SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads ORDER BY rowid ASC");
		this.#selectGraphsStmt = this.#db.prepare("SELECT DISTINCT named_graph FROM quads");
		this.#selectByGraphStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE named_graph = ? ORDER BY rowid ASC",
		);
		this.#selectBySubjectStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE named_graph = ? AND subject = ? ORDER BY rowid ASC",
		);
		this.#selectBySubjectAllStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE subject = ? ORDER BY rowid ASC",
		);
		this.#selectByPredicateStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE predicate = ? ORDER BY rowid ASC",
		);
		this.#selectByGraphPredicateStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE named_graph = ? AND predicate = ? ORDER BY rowid ASC",
		);
		this.#selectByGraphPredicateObjectStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE named_graph = ? AND predicate = ? AND object_json = ? ORDER BY rowid ASC",
		);
		this.#selectByGraphObjectStmt = this.#db.prepare(
			"SELECT named_graph, subject, predicate, object_json, object_type, access_level, timestamp FROM quads WHERE named_graph = ? AND object_json = ? ORDER BY rowid ASC",
		);
	}

	/** Returns the number of quads the file holds, as the last committed transaction of any connection to it left it. */
	#count(): number {
		return HeldRowSchema.parse(this.#countStmt?.get()).held;
	}

	/** Human-readable summary of the store's backing path and durability mode. */
	describe(): string {
		const mode = this.#opts.readOnly ? ", read-only" : this.#opts.wal && this.#opts.path !== MEMORY_PATH ? ", WAL" : "";
		return `sqlite ${this.#opts.path}${mode}`;
	}

	private assertWritable(): void {
		if (this.#opts.readOnly) throw new Error(storeReadOnlyRefusal(this.#opts.path));
	}

	*[Symbol.iterator](): IterableIterator<TQuad> {
		for (const row of this.#selectAllStmt.all()) yield rowToQuad(row);
	}

	/** Adds a quad, or replaces the one held under its graph, subject, predicate and object. Throws where the quad is new and the
	 *  database holds its bound. */
	add(quad: TQuad): void {
		this.assertWritable();
		const object = JSON.stringify(quad.object);
		this.#within(() => {
			const isNew = this.#heldStmt.get(quad.namedGraph, quad.subject, quad.predicate, object) === undefined;
			const held = isNew ? this.#count() : 0;
			if (isNew && held >= this.#opts.bound)
				throw new Error(
					`${storeFullStatement(this.#opts.path, held)}, so ${quad.subject} can't be written. Remove the store's file to start an empty one, or raise the store's configured limit.`,
				);
			this.#insertStmt?.run(quad.namedGraph, quad.subject, quad.predicate, object, quad.objectType === undefined ? null : quad.objectType, quad.accessLevel, quad.timestamp);
		});
	}

	delete(quad: TQuad): void {
		this.assertWritable();
		this.#deleteStmt?.run(quad.namedGraph, quad.subject, quad.predicate, JSON.stringify(quad.object));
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

	removeWhere(candidates: Iterable<TQuad>, matches: (quad: TQuad) => boolean): TQuad[] {
		this.assertWritable();
		const removed = [...candidates].filter(matches);
		for (const quad of removed) this.delete(quad);
		return removed;
	}

	clear(): void {
		this.assertWritable();
		this.#db.exec("DELETE FROM quads");
	}

	/** Runs `fn` in the transaction in progress, or in one of its own where none is. */
	#within<T>(fn: () => T): T {
		return this.#txDepth > 0 ? fn() : this.transact(fn);
	}

	/** Runs `fn` in one transaction, or in a savepoint of the transaction in progress, so a failure of `fn` undoes its own changes alone. */
	transact<T>(fn: () => T): T {
		this.assertWritable();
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
