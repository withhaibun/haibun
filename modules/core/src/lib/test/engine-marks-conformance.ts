/**
 * The specification of `writtenByEngine` over every declared type and every write of a store. A type's declaration marks the type, or one of its properties or edges, and a store refuses each
 * way to write or remove what it marks outside the engine's path. The types are the ones the store is over and the writes are the write port's, so a type or a write added later is held to it.
 */
import { describe, expect, it } from "vitest";
import { callerAt, RUN_AUTHORITY } from "../domains/capability-context.js";
import { engineFieldsOf, recordWriterOf, topologyEdges } from "../domains/domain-topology.js";
import { sourceFieldsOf } from "../domains/record-identity.js";
import { ACCESS_BROADEST_FIRST, AccessQuery, edgeRanges, isPersisted, type TRegisteredDomain } from "../domains/resources.js";
import { PROVENANCE_RELS } from "../domains/link-relations.js";
import { ENGINE_WRITE_ISSUE, STEPS_WRITE_ISSUE } from "../records/domains/engine-writes.js";
import { derivedId } from "../records/derivations/record-id.js";
import { NODE_KEY, referenceTo, WRITE_VERB, type TNode, type TWritePort } from "../records/domains/unit.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import type { IQuadStore } from "../steps/ports.js";
import { carriedRefusal } from "../transport/domains/rpc-wire.js";
import { inTestCallOf } from "./declared-types.js";
import { derivesId, keyedFieldsOf, statesEngineWriter, writeEveryType, type TEveryType } from "./every-type.js";
import { EVERY_TYPE_WRITER } from "./every-type-stated.js";

/** The id of a record that a store under the specification doesn't hold. */
const UNHELD = "unheld";

/** The declarations a store is over. */
type TDomains = Readonly<Record<string, TRegisteredDomain>>;

/** What a declaration marks, of a record the store holds: the record, or the value a write states of one of its properties or edges beside the one it holds. */
type TMark = {
	label: string;
	id: string;
	accessLevel: unknown;
	keys?: Readonly<Record<"held" | "unheld", Readonly<Record<string, unknown>>>>;
	/** The faults that a node of a type marked whole states beside the mark: ids that differ, a key its type doesn't declare, and another level. */
	faults?: Readonly<Record<string, unknown>>;
	/** `source` states that the field is the source of the record's name, which goes with a removed record. */
	field?: { name: string; held: unknown; other: unknown; names?: boolean; source?: boolean };
};

/** The writes of the port that change what a declaration marks, each by its method. A record of a type that derives its id from its keys is named by the keys it holds. A field that its id is
 *  derived from `names` it, so another value of a marked one is that of a record the store doesn't hold. */
const writesOf = (store: IQuadStore, { label, id, accessLevel, keys, faults, field }: TMark) => {
	const keyed = field?.names === true;
	const node = (named: string, value: unknown): TNode =>
		({
			[NODE_KEY.type]: label,
			...(keys === undefined ? { [NODE_KEY.id]: named } : named === UNHELD ? keys.unheld : keys.held),
			accessLevel,
			...(field === undefined ? {} : { [field.name]: value }),
			...faults,
		}) as TNode;
	const changed = node(id, field?.held === undefined || keyed ? field?.other : null);
	const held = { label, id };
	const writes = {
		create: () => store.create(node(UNHELD, field?.other)),
		update: async () => store.update(changed, keyed ? null : await store.versionOf(held)),
		merge: () => store.merge(changed),
		writeMany: () => store.writeMany([{ verb: WRITE_VERB.merge, node: changed }]),
	};
	const removals = { remove: () => store.remove(held), removeMany: () => store.removeMany([held]) };
	const every = { ...writes, ...removals } satisfies Record<keyof TWritePort, () => Promise<unknown>>;
	return field?.source === true ? writes : every;
};

/** Writes a record of every type of `domains` to `store`, and returns each mark their declarations state, by name, with the writes of the port that `store` doesn't refuse for it. */
async function unrefusedByMark(store: IQuadStore, domains: TDomains, given: TEveryType): Promise<Record<string, string[]>> {
	const ids = await writeEveryType(store, domains, given);
	const types = new Map(Object.values(domains).flatMap(({ topology }) => (isPersisted(topology) ? [[topology.persistedAs, topology] as const] : [])));
	const marks: TMark[] = [];
	for (const [label, topology] of types) {
		const id = ids.get(label);
		if (id === undefined || !statesEngineWriter(topology)) continue;
		const record = await recordOf(store, label, id, AccessQuery.all);
		const edges = topologyEdges(topology);
		/** The value of a field that the record doesn't hold: a reference to a record that the store doesn't hold, where the field is an edge. */
		const unheldOf = (name: string): unknown =>
			edges[name] === undefined ? UNHELD : referenceTo(edgeRanges(edges[name]).find((each) => types.has(each)) ?? given.anyType, UNHELD);
		// A store states what wrote a record itself, so a write names the record by its other keys.
		const keyed = [...keyedFieldsOf(topology)].filter((name) => !PROVENANCE_RELS.has(name));
		const keysOf = (stated: (name: string) => unknown) => Object.fromEntries(keyed.map((name) => [name, stated(name)]));
		const keys = derivesId(topology) ? { keys: { held: keysOf((name) => record?.[name]), unheld: keysOf(unheldOf) } } : {};
		const mark = { label, id, accessLevel: record?.accessLevel, ...keys };
		// Who writes a type is judged before what a node states of its record, so a node with every fault gets the refusal of its type's writer.
		// A node without a level reaches no store that another instance serves, since a call states one.
		const accessLevel = ACCESS_BROADEST_FIRST.find((level) => level !== record?.accessLevel);
		const faults = { [NODE_KEY.id]: UNHELD, [topology.id]: `${UNHELD}-otherwise`, [UNHELD]: referenceTo(given.anyType, UNHELD), accessLevel };
		if (recordWriterOf(topology) !== undefined) marks.push(mark, { ...mark, faults });
		for (const name of Object.keys(engineFieldsOf(topology) ?? {})) {
			const other = unheldOf(name);
			const names = keys.keys !== undefined && derivedId(label, topology.identity, { ...keys.keys.held, [name]: other }) !== id;
			marks.push({ ...mark, field: { name, held: record?.[name], other, names, source: sourceFieldsOf(topology.identity).includes(name) } });
		}
	}
	const unrefused: Record<string, string[]> = {};
	for (const mark of marks) {
		const written: string[] = [];
		for (const [method, write] of Object.entries(writesOf(store, mark))) {
			// A write or a removal of several states how each ended, and one alone throws its refusal.
			const ended = JSON.stringify(await write().then((made) => ({ made }), carriedRefusal));
			if (![ENGINE_WRITE_ISSUE, STEPS_WRITE_ISSUE].some((issue) => ended.includes(JSON.stringify(issue)))) written.push(`${method}: ${ended}`);
		}
		unrefused[[mark.label, mark.field?.name, mark.faults === undefined ? undefined : "stated with every fault"].filter((each) => each !== undefined).join(".")] = written;
	}
	return unrefused;
}

/** Runs the specification against one store. `make` returns an empty store over `domains`. */
export function describeEngineMarks(
	name: string,
	make: () => IQuadStore | Promise<IQuadStore>,
	domains: TDomains,
	given: TEveryType,
	{ done, run = describe }: { done?: () => Promise<void>; run?: (name: string, suite: () => void) => void } = {},
): void {
	run(`every type, property and edge the engine alone writes (${name})`, () => {
		it("is refused through each write of the port", { timeout: 120_000 }, async () => {
			const store = await make();
			const unrefused = await inTestCallOf(callerAt({ held: RUN_AUTHORITY, principal: EVERY_TYPE_WRITER }), () => unrefusedByMark(store, domains, given));
			await done?.();
			expect(Object.keys(unrefused).length, "the marks the declarations state").toBeGreaterThan(0);
			expect(unrefused, "the writes of each that aren't refused for its mark").toEqual(Object.fromEntries(Object.keys(unrefused).map((mark) => [mark, []])));
		});
	});
}
