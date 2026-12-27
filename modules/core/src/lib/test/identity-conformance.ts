/**
 * The specification of `identity` over every declared type and store. A record that one source states neither replaces one that another source states nor keeps it out, whichever is written first.
 * The types are the ones the store is over, so a type added later is held to it by its declaration alone. A `key` and a name that is its own source have one meaning whoever states them, so two
 * writes of one of those are of one record.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callerAt, RUN_AUTHORITY, runInCall } from "../domains/capability-context.js";
import { AccessQuery, edgeRanges, isPersisted, type TRegisteredDomain, type THypermediaTopology } from "../domains/resources.js";
import { topologyEdges } from "../domains/domain-topology.js";
import { ITSELF, type TNamedForm } from "../domains/record-identity.js";
import { itemAt } from "../domains/item-at.js";
import { runEngineWrite } from "../records/domains/engine-writes.js";
import { idFromRecord } from "../records/derivations/record-id.js";
import { isReference, NODE_KEY, recordOfCurie, referenceTo, type TNode } from "../records/domains/unit.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import type { IQuadStore } from "../steps/ports.js";
import { EVERY_TYPE_WRITER } from "./every-type-stated.js";
import { asItsSigners, statesEngineWriter, writeEveryType, type TEveryType } from "./every-type.js";

/** A name with the fields that state its source, apart from one that is its own source. */
type TSourcedForm = TNamedForm & { by: readonly string[] };
const sourcedForms = ({ identity }: THypermediaTopology): TSourcedForm[] => identity.flatMap((form) => ("named" in form && form.by !== ITSELF ? [{ ...form, by: form.by }] : []));

/** Runs `within` in the call of the party that a record of every type names as its writer. */
const asWriter = <T>(within: () => T): T => runInCall(callerAt({ held: RUN_AUTHORITY, principal: EVERY_TYPE_WRITER }), within);

/** Returns another value of the kind `value` is: a reference to another record of its type, or another text. */
const another = (value: unknown, apart: string): unknown => {
	if (Array.isArray(value)) return value.map((each) => another(each, apart));
	const name = isReference(value) ? recordOfCurie(value[NODE_KEY.id]) : undefined;
	return name === undefined ? `${String(value)}${apart}` : referenceTo(name.label, `${name.id}${apart}`);
};

/** Runs the cases over the store `opened` returns, which holds the types of `domains`. */
export function describeIdentities(
	name: string,
	opened: () => Promise<{ store: IQuadStore; close(): Promise<void> }>,
	domains: Readonly<Record<string, TRegisteredDomain>>,
	given: TEveryType,
): void {
	const types = [
		...new Map(
			Object.values(domains).flatMap(({ topology }) => (isPersisted(topology) && topology.heldBy === undefined ? [[topology.persistedAs, topology] as const] : [])),
		).values(),
	];

	describe(`${name}: what identifies a record of each type`, () => {
		let [store, close]: [IQuadStore | undefined, () => Promise<void>] = [undefined, () => Promise.resolve()];
		/** The node each type's record was first written from. */
		const nodes = new Map<string, TNode>();
		const held = () => store as IQuadStore;
		const written = (topology: THypermediaTopology, node: TNode): Promise<string> => {
			const create = () => held().create(node);
			return asWriter(() => (statesEngineWriter(topology) ? asItsSigners(topology, node, () => runEngineWrite(create)) : create()));
		};
		beforeAll(async () => {
			const open = await opened();
			[store, close] = [open.store, open.close];
			const recording = {
				merge: (node: TNode) => {
					if (!nodes.has(node[NODE_KEY.type])) nodes.set(node[NODE_KEY.type], node);
					return open.store.merge(node);
				},
			};
			await asWriter(() => writeEveryType(recording, domains, given));
		}, 120_000);
		afterAll(() => close());

		const sourced = types.flatMap((topology) => sourcedForms(topology).map((form) => [topology.persistedAs, topology, form] as const));
		it.each(sourced)("a %s that two sources give one name is two records, whichever is written first", async (label, topology, form) => {
			const { [NODE_KEY.id]: _named, [topology.id]: _id, ...node } = itemAt([nodes.get(label)], 0) as TNode;
			const source = form.by.find((field) => node[field] !== undefined);
			if (source === undefined) throw new Error(`the ${label} of the suite states no source of its name. State ${form.by.join(" or ")} in \`stated\``);
			/** The record that a source gives the name `named`. */
			const by = (from: string, named: string): TNode => ({ ...node, [form.named]: another(node[form.named], named), [source]: another(node[source], from) }) as TNode;
			for (const [first, second] of [
				[by("", "-first"), by("-other", "-first")],
				[by("-other", "-second"), by("", "-second")],
			] as const) {
				const id = await written(topology, first);
				const before = await recordOf(held(), label, id, AccessQuery.all);
				const other = await written(topology, second);
				expect(other).not.toBe(id);
				expect(await recordOf(held(), label, id, AccessQuery.all), "the record written first").toEqual(before);
				expect(await recordOf(held(), label, other, AccessQuery.all), "the record written second").toBeDefined();
			}
		});

		it("a record whose id this instance makes is another record each time one is created", async () => {
			const kept: string[] = [];
			for (const topology of types.filter(({ identity, writtenByEngine }) => identity.every((form) => "made" in form) && writtenByEngine === undefined)) {
				const { [NODE_KEY.id]: _named, [topology.id]: _id, ...node } = itemAt([nodes.get(topology.persistedAs)], 0) as TNode;
				const ids = [await written(topology, node as TNode), await written(topology, node as TNode)];
				if (new Set(ids).size !== ids.length) kept.push(topology.persistedAs);
			}
			expect(kept).toEqual([]);
		});

		it("a part's id states the type of its owner, so the parts of two records that share an id are two records", () => {
			const parts = types.filter(({ identity }) => identity.some((form) => "part" in form)).map(({ persistedAs }) => persistedAs);
			const owners = (part: string) => types.filter((topology) => Object.values(topologyEdges(topology)).some((edge) => edge.owns === true && edgeRanges(edge).includes(part)));
			for (const part of parts) {
				const ids = owners(part).map(({ persistedAs }) => idFromRecord(part, { label: persistedAs, id: "one" }));
				expect(new Set(ids).size, part).toBe(ids.length);
			}
		});
	});
}
