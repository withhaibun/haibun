import { DatabaseSync, type StatementSync } from "node:sqlite";
import * as z from "zod";
import { Access, AccessLevelSchema } from "../../domains/resources.js";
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
	access_level: z.string(),
	timestamp: z.number(),
});
const GraphRowSchema = z.object({ named_graph: z.string() });
const HeldRowSchema = z.object({ held: z.number() });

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
CREATE INDEX IF NOT EXISTS idx_quads_graph_predicate ON quads (named_graph, predicate);
CREATE INDEX IF NOT EXISTS idx_quads_graph_target    ON quads (named_graph, object_type, object_json) WHERE object_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_quads_graph_time      ON quads (named_graph, timestamp);
CREATE TABLE IF NOT EXISTS meta (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
`;

const MEMORY_PATH = ":memory:";

function rowToQuad(raw: unknown): TQuad {
	const row = QuadRowSchema.parse(raw);
	const parsedLevel = AccessLevelSchema.safeParse(row.access_level);
	return {
		namedGraph: row.named_graph,
		subject: row.subject,
		predicate: row.predicate,
		object: z.unknown().parse(JSON.parse(row.object_json)),
		...(row.object_type === null ? {} : { objectType: row.object_type }),
		...(parsedLevel.success ? { accessLevel: parsedLevel.data } : {}),
		timestamp: row.timestamp,
	};
}

/**
 * SQLite-backed implementation of `IQuadLayer` over Node's built-in `node:sqlite`.
 * Supports `:memory:` or file-backed persistence, optional WAL durability, and `readOnly` mode.
 */
export class SqliteQuadLayer implements IQuadLayer {
	readonly #db: DatabaseSync;
	readonly #opts: TSqliteQuadLayerOptions;
	#txDepth = 0;
	#closed = false;
	/** The quads the database holds, counted as it opens and kept as quads are added and deleted. */
	#held: number;

	readonly #insertStmt: StatementSync | undefined;
	readonly #heldStmt: StatementSync;
	readonly #countStmt: StatementSync;
	readonly #deleteStmt: StatementSync | undefined;
	readonly #selectAllStmt: StatementSync;
	readonly #selectGraphsStmt: StatementSync;
	readonly #selectByGraphStmt: StatementSync;
	readonly #selectBySubjectStmt: StatementSync;
	readonly #selectBySubjectAllStmt: StatementSync;
	readonly #selectByPredicateStmt: StatementSync;
	readonly #selectByGraphPredicateStmt: StatementSync;

	constructor(opts: TSqliteQuadLayerOptions) {
		if (!Number.isInteger(opts.bound) || opts.bound < 1) throw new Error(`the store at ${opts.path} states a bound of ${opts.bound} quads; state a whole number above 0`);
		this.#opts = opts;
		this.#db = new DatabaseSync(opts.path, { readOnly: opts.readOnly });
		if (!opts.readOnly) {
			if (opts.wal && opts.path !== MEMORY_PATH) {
				this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
			}
			this.#db.exec(SCHEMA_SQL);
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
		this.#countStmt = this.#db.prepare("SELECT COUNT(*) AS held FROM quads");
		this.#held = this.#count();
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
	}

	/** Returns the number of quads the database holds. */
	#count(): number {
		return HeldRowSchema.parse(this.#countStmt.get()).held;
	}

	/** Human-readable summary of the store's backing path and durability mode. */
	describe(): string {
		const mode = this.#opts.readOnly ? ", read-only" : this.#opts.wal && this.#opts.path !== MEMORY_PATH ? ", WAL" : "";
		return `sqlite ${this.#opts.path}${mode}`;
	}

	private assertWritable(): void {
		if (this.#opts.readOnly) throw new Error(`store (${this.#opts.path}) is opened read-only and refuses writes`);
	}

	*[Symbol.iterator](): IterableIterator<TQuad> {
		for (const row of this.#selectAllStmt.all()) yield rowToQuad(row);
	}

	/** Adds a quad, or replaces the one held under its graph, subject, predicate and object. Throws where the quad is new and the
	 *  database holds its bound. */
	add(quad: TQuad): void {
		this.assertWritable();
		const object = JSON.stringify(quad.object);
		const isNew = this.#heldStmt.get(quad.namedGraph, quad.subject, quad.predicate, object) === undefined;
		if (isNew && this.#held >= this.#opts.bound)
			throw new Error(
				`the store at ${this.#opts.path} holds ${this.#held} quads, its stated bound, so it refuses a write of ${quad.subject}. Remove the store's file to start an empty one, or raise its bound where it is stated`,
			);
		const level = quad.accessLevel === undefined ? Access.private : quad.accessLevel;
		this.#insertStmt?.run(quad.namedGraph, quad.subject, quad.predicate, object, quad.objectType === undefined ? null : quad.objectType, level, quad.timestamp);
		if (isNew) this.#held++;
	}

	delete(quad: TQuad): void {
		this.assertWritable();
		const deleted = this.#deleteStmt?.run(quad.namedGraph, quad.subject, quad.predicate, JSON.stringify(quad.object));
		if (deleted !== undefined) this.#held -= Number(deleted.changes);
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

	candidates(pattern: TQuadPattern): TQuad[] {
		const { namedGraph, subject, predicate } = pattern;
		if (namedGraph !== undefined && subject !== undefined) return this.ofSubject(namedGraph, subject);
		if (namedGraph !== undefined && predicate !== undefined) {
			return this.#selectByGraphPredicateStmt.all(namedGraph, predicate).map(rowToQuad);
		}
		if (namedGraph !== undefined) return this.ofGraph(namedGraph);
		if (subject !== undefined) return this.#selectBySubjectAllStmt.all(subject).map(rowToQuad);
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
		this.#held = 0;
	}

	transact<T>(fn: () => T): T {
		this.assertWritable();
		if (this.#txDepth > 0) return fn();
		this.#txDepth++;
		this.#db.exec("BEGIN IMMEDIATE");
		try {
			const result = fn();
			this.#db.exec("COMMIT");
			return result;
		} catch (err) {
			this.#db.exec("ROLLBACK");
			this.#held = this.#count();
			throw err;
		} finally {
			this.#txDepth--;
		}
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#db.close();
	}
}
