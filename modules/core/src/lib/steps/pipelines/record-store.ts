/**
 * What every store of records does alone, whatever holds its records: the verbs of a write, the unit a node writes, who a write is attributed to, what
 * refuses a write or a removal before the store reads what it holds, and the trace and the ring of its reads. `OwnLayerStore` extends it over quads, and a
 * store over a query engine extends it over its engine. Each writes a unit in its own way, one by one or a batch at once.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { OBSERVED, type TStoreObserver } from "../../actuality/domains/feature-trace.js";
import { AccessLevelSchema } from "../../domains/access-levels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { assumedWriteRefusal, attributedFor, callAssuming, callAttribution, inCall } from "../../domains/capability-context.js";
import { withTheirParts, type TPartDeclaration } from "../../records/derivations/edge-declarations.js";
import { refuseLocalFileIdentity } from "../../records/derivations/outside-identity.js";
import { attributedWrite, writerOf, type TWriter } from "../../records/derivations/recall.js";
import { provenanceBy } from "../../records/derivations/provenance.js";
import { withBodies } from "../../records/derivations/unit-bodies.js";
import { copiedUnit, refuseStated, unitParts, type TStatedUnit, type TStatesProvenance } from "../../records/derivations/unit-parts.js";
import { ACCESS_KIND, ACCESS_RING_CAPACITY, ACCESS_SCOPE } from "../../records/domains/access-ring.js";
import { copiesRecords, refuseEngineWrite, refuseRemoval } from "../../records/domains/engine-writes.js";
import {
	NODE_KEY,
	WRITE_VERB,
	type TMergeNode,
	type TNode,
	type TReadVersion,
	type TRemoval,
	type TUnitWrite,
	type TStoredRecord,
	type TWriteVerb,
	type TWrittenRecord,
} from "../../records/domains/unit.js";
import type { AccessRing } from "../../records/machines/access-ring.js";
import { WINDOW_BY, type TTimeWindow } from "../../records/domains/time-window.js";
import type { TAccessed } from "../../records/derivations/time-window.js";
import { nameCreated, type TReadable } from "../../domains/readable.js";
import type { TWriteBound } from "../../domains/actions.js";
import { answeredRecord } from "../../records/derivations/write-levels.js";
import type { AccessQueryLevel } from "../../domains/resources.js";
import type { TStoreLevels } from "../ports.js";

/** What a store that writes records as their record reads of the call in progress: the activity each version names, and the principal the instance acts as. */
export type TWriting = Pick<TStoreLevels, "currentStep" | "instancePrincipal">;

export abstract class RecordStore {
	/** What a write reads of a type's declaration, or undefined in a store that holds no declaration of its types. */
	protected abstract readonly partDeclaration: (label: string) => TPartDeclaration | undefined;
	/** What a write reads of the call in progress, or undefined in a store that holds a copy of what a site served, as the site attributed it. */
	protected abstract writing(): TWriting | undefined;
	/** The trace of the feature in flight, in which the store records each read and write (L5), where a feature observes it. */
	protected abstract observer(): TStoreObserver | undefined;
	/** The ring of the store's recent reads and writes. */
	protected abstract accesses(): AccessRing;
	/** The records that a read stating the level `stated` returns to its caller. */
	protected abstract readable(stated: AccessQueryLevel): TReadable<unknown, unknown>;
	/** The field that identifies a record of the type `label`. */
	abstract idField(label: string): string;
	/** Writes one unit, and returns the id of its record. Throws the unit's refusal. */
	protected abstract writeOne(write: TUnitWrite): Promise<string>;

	/** Writes a record the store doesn't hold, with what it owns, and returns its id. Refuses a record the store holds. */
	create(node: TNode): Promise<string> {
		return this.writeOne({ verb: WRITE_VERB.create, node });
	}

	/** Writes the node's fields into the record its caller read at `version`, and returns its id. Refuses a record that changed since that read. */
	update(node: TNode, version: TReadVersion): Promise<string> {
		return this.writeOne({ verb: WRITE_VERB.update, node, version });
	}

	/** Writes the node's fields into what the store holds of the record, or writes the record where it doesn't hold it, and returns its id. */
	merge(node: TMergeNode): Promise<string> {
		return this.writeOne({ verb: WRITE_VERB.merge, node });
	}

	/** Throws where the caller may not write a type that `node` states a record of, or states a key that no write states (`refuseStated`). Returns `node` attributed to its writer through each edge whose maker is the writer, before its key derives its id, and an EARL
	 *  assertion with its maker and its mode as the call attributes them (`attributedWrite`). A caller that derives a keyed id from the node reads it
	 *  attributed, since the attribution is part of the key. */
	// U-DECISION: a library waypoint's create leaves its maker to the store, which states it, so a typed create reads the maker
	// before it parses the node against the type's schema.
	attributed(verb: TWriteVerb, node: TMergeNode): TMergeNode {
		refuseStated(node, this.partDeclaration, this.provenance(), (name) => this.refuseUnwritable(name, []));
		const writer = this.writerOfCall();
		return writer === undefined ? node : attributedWrite(node, verb, this.partDeclaration(node[NODE_KEY.type]), writer, callAttribution(inCall()));
	}

	/** What a write states of what wrote each record, or undefined in a store that holds a copy of what a site served. */
	private provenance(): TStatesProvenance {
		const writing = this.writing();
		return writing === undefined ? undefined : provenanceBy(writing.currentStep);
	}

	/** The writer of the call in force, where the instance acting as itself is attributed to the principal it acts as. */
	protected writerOfCall(): TWriter | undefined {
		const writing = this.writing();
		return writing === undefined ? undefined : writerOf(attributedFor(), writing.instancePrincipal);
	}

	/** Throws for a write under `assuming`, since a hypothesis writes no record. */
	private refuseAssumed(label: string, id?: string): void {
		const assumed = callAssuming();
		if (assumed !== undefined) throw assumedWriteRefusal(assumed, label, id);
	}

	/** Throws for a write that no caller makes of a record, or of the records of a type where no id is stated: one under `assuming`, and one of a type, or of a property or an edge of
	 *  those `changed` names, whose engine alone writes it. `removes` states that the write removes the record whole. */
	protected refuseUnwritable({ label, id }: { label: string; id?: string }, changed: readonly string[], removes = false): void {
		this.refuseAssumed(label, id);
		refuseEngineWrite(this.partDeclaration(label), label, id, changed, removes);
	}

	/** Returns the unit a verb writes from a node, with its bodies, attributed to its writer before its key derives its id, and records each part's write in
	 *  the trace. Throws where a part is of a record no caller writes. */
	protected unitOf(write: TUnitWrite): TStatedUnit {
		return this.unitDeclaredBy(write, this.partDeclaration);
	}

	/** Returns the unit that writes a held record whole in another shape. Its record keeps the id its node states: a change of a field that a key reads leaves the id of a held
	 *  record as it is, so no key derives it again. */
	protected rewrittenUnitOf(node: TNode): TStatedUnit {
		const label = node[NODE_KEY.type];
		const declared = this.partDeclaration(label);
		const unkeyed = declared === undefined ? undefined : { ...declared, identity: MADE_HERE };
		return this.unitDeclaredBy({ verb: WRITE_VERB.create, node }, (each) => (each === label ? unkeyed : this.partDeclaration(each)));
	}

	private unitDeclaredBy(write: TUnitWrite, declarationOf: (label: string) => TPartDeclaration | undefined): TStatedUnit {
		const { verb, node } = write;
		const version = write.verb === WRITE_VERB.update ? write.version : undefined;
		const stated = withBodies(unitParts(verb, this.attributed(verb, node), version, declarationOf, this.provenance()), this.partDeclaration);
		const unit = copiesRecords() ? copiedUnit(stated) : stated;
		for (const part of unit.parts) refuseLocalFileIdentity(part);
		this.observer()?.wrote(unit);
		return unit;
	}

	/** Throws where a removal is of a record no caller writes or of a link that no caller removes alone, and records each removal in the trace, with each type whose records are parts of a record it removes whole. */
	protected assertRemovable(removals: readonly TRemoval[]): void {
		for (const removal of removals) {
			// The store that removes a record states what it holds of it, and of each record it removes with it.
			this.refuseUnwritable(removal, removal.edge === undefined ? [] : [removal.edge.rel], removal.edge === undefined);
			refuseRemoval(this.partDeclaration(removal.label), removal);
		}
		const edgesOf = (label: string) => this.partDeclaration(label)?.edges;
		const whole = new Set(removals.flatMap(({ label, edge }) => (edge === undefined ? [label] : [])));
		const owned = [...withTheirParts([...whole], edgesOf)].filter((label) => !whole.has(label)).map((label) => ({ label }));
		this.observer()?.wrote({ verb: OBSERVED.removed, parts: [...removals, ...owned] });
	}

	/** Returns what the writer `bound` states is told of the record `written` of the type `label`, once the write of its unit is held, and names a record that the unit created in a bound that
	 *  names what its caller creates (`namingCreated`). A write that a store refuses or takes back reaches no answer, so it names none. */
	// X-DECISION: a record that a step writes after it read a value its call isn't returned isn't named, since the record can state the value, as a variable set from a step's result does.
	protected answered(written: TStoredRecord, label: string, bound: TWriteBound): TWrittenRecord {
		if (written.created && bound.withholds !== true) nameCreated(bound.records, { label, id: written.id });
		return answeredRecord(written, label, bound);
	}

	/** Records a read of each of `keys` in the trace. */
	protected observeRead(...keys: readonly string[]): void {
		const observer = this.observer();
		for (const key of keys) observer?.read(key);
	}

	/** The records of each type that the accesses of `window` name, among those a read stating the level `stated` returns, or undefined where the window
	 *  isn't one of accesses. */
	protected accessedIn(window: TTimeWindow | undefined, stated: AccessQueryLevel): TAccessed | undefined {
		if (window === undefined || window.by === WINDOW_BY.written) return undefined;
		const [since, until] = [window.from, window.to].map((end) => (end === undefined ? undefined : Date.parse(end)));
		const scope = window.by === WINDOW_BY.read ? ACCESS_SCOPE.reads : ACCESS_SCOPE.both;
		const byType = Map.groupBy(this.accesses().recent({ limit: ACCESS_RING_CAPACITY, since, until, scope, readable: this.readable(stated) }), ({ label }) => label);
		const ids = new Map([...byType].map(([label, entries]) => [label, new Set(entries.map(({ id }) => id))]));
		return (label) => ids.get(label) ?? new Set();
	}

	/** Records in the ring the read of each of `records` at the time `at`. A reference states no level, and isn't a record read. */
	protected recordReads(records: readonly Readonly<Record<string, unknown>>[], at: number): void {
		const ring = this.accesses();
		for (const record of records) {
			const label = String(record[NODE_KEY.type]);
			const id = record[this.idField(label)];
			const level = AccessLevelSchema.safeParse(record[LinkRelations.ACCESS_LEVEL.rel]);
			if ((typeof id === "string" || typeof id === "number") && level.success) ring.record({ kind: ACCESS_KIND.read, label, id: String(id), accessLevel: level.data, at });
		}
	}
}
