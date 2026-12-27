/**
 * The specification of `identity` over every declared type and store. A record that one source states neither replaces one that another source states nor keeps it out, whichever is written first.
 * The types are the ones the store is over, so a type added later is held to it by its declaration alone. A `key` and a name that is its own source have one meaning whoever states them, so two
 * writes of one of those are of one record.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callerAt, RUN_AUTHORITY, runInCall } from "../domains/capability-context.js";
import { ACCESS_BROADEST_FIRST, AccessQuery, edgeRanges, isPersisted, type TRegisteredDomain, type THypermediaTopology } from "../domains/resources.js";
import { contentAddress } from "../domains/content-address.js";
import { engineFieldsOf, recordWriterOf, topologyEdges } from "../domains/domain-topology.js";
import { derivingForms, fieldsOfForm, identitySaid, ITSELF, readsLevel, type TNamedForm } from "../domains/record-identity.js";
import { errorDetail } from "../domains/util.js";
import { itemAt } from "../domains/item-at.js";
import { levelMovedRefusal, runEngineWrite, UNDERIVED_ID_ISSUE } from "../records/domains/engine-writes.js";
import { STANDING_QUERY_LABEL } from "../records/domains/invalidation.js";
import { identityMissingWriteRefusal, idFromRecord } from "../records/derivations/record-id.js";
import { isReference, NODE_KEY, recordOfCurie, referencedIds, referenceTo, WRITE_VERB, type TNode } from "../records/domains/unit.js";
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

		const sourced = types.flatMap((topology) =>
			sourcedForms(topology).flatMap(({ by }) => by.map((source, at) => [topology.persistedAs, source, topology, by.slice(0, at)] as const)),
		);
		it.each(sourced)("a %s that two sources give one name, each stated by %s, is two records, whichever is written first", async (label, source, topology, earlier) => {
			const { [NODE_KEY.id]: _named, [topology.id]: _id, ...stating } = itemAt([nodes.get(label)], 0) as TNode;
			const node = Object.fromEntries(Object.entries(stating).filter(([field]) => !earlier.includes(field)));
			if (node[source] === undefined) throw new Error(`the ${label} of the suite states no ${source}. State it in \`stated\``);
			/** The record that another source gives the name the record states, with the source's own record where the record can't state it before it is held. */
			const by = async (from: string): Promise<TNode> => {
				const stated = another(node[source], from);
				const edge = topologyEdges(topology)[source];
				const of = edge === undefined || edge.reference === true ? undefined : types.find(({ persistedAs }) => edgeRanges(edge).includes(persistedAs));
				if (of !== undefined) await written(of, { ...itemAt([nodes.get(of.persistedAs)], 0), [of.id]: referencedIds(stated)[0] } as TNode);
				return { ...node, [source]: stated } as TNode;
			};
			// Each order is of two sources that the suite hasn't written, so the one written first is held alone.
			for (const [one, two] of [
				["-first", "-second"],
				["-fourth", "-third"],
			] as const) {
				const [first, second] = [await by(one), await by(two)];
				const id = await written(topology, first);
				const before = await recordOf(held(), label, id, AccessQuery.all);
				const other = await written(topology, second);
				expect(other).not.toBe(id);
				expect(await recordOf(held(), label, id, AccessQuery.all), "the record written first").toEqual(before);
				expect(await recordOf(held(), label, other, AccessQuery.all), "the record written second").toBeDefined();
			}
		});

		it("an id that a store derives isn't taken by a record that doesn't state what gives it", async () => {
			const taken = types.filter(({ identity }) => identity.some((form) => "made" in form) && derivingForms(identity).length > 0);
			expect(taken.length).toBeGreaterThan(0);
			for (const topology of taken) {
				const { persistedAs: label, identity } = topology;
				const read = new Set(derivingForms(identity).flatMap(fieldsOfForm));
				const marked = engineFieldsOf(topology) ?? {};
				const node = Object.entries(nodes.get(label) as TNode).filter(([field]) => !read.has(field) && field !== NODE_KEY.id && marked[field] === undefined);
				const derived = contentAddress(label, ["a name"]);
				const create = asWriter(() => held().create({ ...Object.fromEntries(node), [topology.id]: derived } as TNode));
				await expect(create, label).rejects.toMatchObject({ refused: { issue: recordWriterOf(topology) === undefined ? UNDERIVED_ID_ISSUE : expect.any(String) } });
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

		it("a record whose id states its level isn't moved to another", async () => {
			const levelled = types.filter(({ identity }) => readsLevel(identity));
			expect(levelled.map(({ persistedAs }) => persistedAs)).toContain(STANDING_QUERY_LABEL);
			for (const topology of levelled) {
				const { persistedAs: label } = topology;
				const id = await asWriter(() => runEngineWrite(() => held().merge(itemAt([nodes.get(label)], 0) as TNode)));
				const before = await recordOf(held(), label, id, AccessQuery.all);
				for (const accessLevel of ACCESS_BROADEST_FIRST.filter((level) => level !== before?.accessLevel)) {
					const moved = asWriter(() => runEngineWrite(() => held().merge({ [NODE_KEY.type]: label, [topology.id]: id, accessLevel })));
					// A record that states the fields its id is made of is refused by the id the other level gives.
					const said = await moved.then(String, errorDetail);
					expect([errorDetail(levelMovedRefusal(label, id, accessLevel)), identityMissingWriteRefusal(label, identitySaid(topology.identity), WRITE_VERB.merge)], label).toContain(
						said,
					);
				}
				expect(await recordOf(held(), label, id, AccessQuery.all), label).toEqual(before);
			}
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
