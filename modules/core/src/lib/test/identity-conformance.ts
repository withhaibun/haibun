/**
 * The specification of `identity` over every declared type and store. A record that one source states neither replaces one that another source states nor keeps it out, whichever is written first.
 * The types are the ones the store is over, so a type added later is held to it by its declaration alone. A `key` and a name that is its own source have one meaning whoever states them, so two
 * writes of one of those are of one record. A party a record names is stated by its writer, by the signer of the document it came from or by its source, as `maker` declares of its field.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callerAt, RUN_AUTHORITY, runInCall } from "../domains/capability-context.js";
import { ACCESS_BROADEST_FIRST, AccessQuery, edgeRanges, isPersisted, type TRegisteredDomain, type THypermediaTopology } from "../domains/resources.js";
import { contentAddress } from "../domains/content-address.js";
import { engineFieldsOf, MAKER, makersOf, recordWriterOf, topologyEdges, type TMaker } from "../domains/domain-topology.js";
import { derivingForms, fieldsOfForm, identitySaid, ITSELF, readsLevel, type TNamedForm } from "../domains/record-identity.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { LinkRelations } from "../domains/link-relations.js";
import { OUTSIDE_ACTIVITY_LABEL, PRINCIPAL_LABEL, SEQ_PATH_LABEL } from "../domains/record-labels.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { errorDetail } from "../domains/util.js";
import { itemAt } from "../domains/item-at.js";
import { levelMovedRefusal, runEngineCopy, runEngineWrite, runImporting, UNDERIVED_ID_ISSUE } from "../records/domains/engine-writes.js";
import { STANDING_QUERY_LABEL } from "../records/domains/invalidation.js";
import { HELD_OTHERWISE_ISSUE } from "../records/derivations/record-edits.js";
import { notOpenedRefused } from "../records/derivations/write-levels.js";
import { derivedIdMismatchRefusal, identifiedBy, identityMissingWriteRefusal, idFromRecord } from "../records/derivations/record-id.js";
import { isReference, NODE_KEY, recordOfCurie, referencedIds, referenceTo, WRITE_VERB, type TNode } from "../records/domains/unit.js";
import { leveledNode } from "../records/derivations/unit-parts.js";
import { readUpTo, recordOf } from "../records/pipelines/record-reads.js";
import { pageBound, recordFieldsOf } from "../steps/domains/quad-types.js";
import { newStoreChain, QuadStore } from "../steps/pipelines/quad-store.js";
import type { IQuadStore } from "../steps/ports.js";
import { EVERY_TYPE_WRITER } from "./every-type-stated.js";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import { OPEN_TEST_LEVELS } from "./declared-types.js";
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

	describe(`${name}: what identifies a record of each type, and who states each party it names`, () => {
		let [store, close]: [IQuadStore | undefined, () => Promise<void>] = [undefined, () => Promise.resolve()];
		/** The node each type's record was first written from. */
		const nodes = new Map<string, TNode>();
		const held = () => store as IQuadStore;
		const written = (topology: THypermediaTopology, node: TNode, verb: "create" | "merge" = WRITE_VERB.create): Promise<string> => {
			const write = () => held()[verb](node);
			return asWriter(() => (statesEngineWriter(topology) ? asItsSigners(topology, node, () => runEngineWrite(write)) : write()));
		};
		/** Returns `node` as one that names another record in `field`, held where the record can't state it before it is held. */
		const statingAnother = async (topology: THypermediaTopology, node: Partial<TNode>, field: string, apart: string): Promise<TNode> => {
			const stated = another(node[field], apart);
			const edge = topologyEdges(topology)[field];
			const of = edge === undefined || edge.reference === true ? undefined : types.find(({ persistedAs }) => edgeRanges(edge).includes(persistedAs));
			if (of !== undefined) {
				const id = referencedIds(stated)[0];
				const record = itemAt([nodes.get(of.persistedAs)], 0) as TNode;
				// A name that is its own source gives the record's id, so another record states another name.
				const named = of.identity.flatMap((form) => ("named" in form && form.by === ITSELF && typeof record[form.named] === "string" ? [[form.named, id]] : []));
				// Two records can name one party.
				if ((await recordOf(held(), of.persistedAs, String(id), AccessQuery.all)) === undefined)
					await written(of, { ...record, ...Object.fromEntries(named), [of.id]: id } as TNode);
			}
			return { ...node, [field]: stated } as TNode;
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
			const by = (from: string) => statingAnother(topology, node, source, from);
			// Each order is of two sources that the suite hasn't written, so the one written first is held alone.
			for (const [one, two] of [
				["first", "second"],
				["fourth", "third"],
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

		it("a write that names its record by the activity in progress is refused where the held record states another activity", async () => {
			const rel = LinkRelations.WAS_GENERATED_BY.rel;
			const outside = itemAt(
				types.filter(({ persistedAs }) => persistedAs === OUTSIDE_ACTIVITY_LABEL),
				0,
			);
			const activity = await written(outside, itemAt([nodes.get(OUTSIDE_ACTIVITY_LABEL)], 0) as TNode, WRITE_VERB.merge);
			const generated = types.filter((topology) => recordWriterOf(topology) === undefined && derivingForms(topology.identity).some((form) => fieldsOfForm(form).includes(rel)));
			expect(generated.length).toBeGreaterThan(0);
			for (const topology of generated) {
				const { persistedAs: label, id: idField, identity } = topology;
				const forms = derivingForms(identity).map(fieldsOfForm);
				const form = itemAt(
					forms.filter((fields) => fields.includes(rel)),
					0,
				);
				const others = new Set([NODE_KEY.id, idField, ...Object.keys(engineFieldsOf(topology) ?? {}), ...forms.flat().filter((field) => !form.includes(field))]);
				// A document names no step of this instance.
				const steps = Object.entries(topologyEdges(topology)).flatMap(([field, edge]) => (edgeRanges(edge).includes(SEQ_PATH_LABEL) ? [field] : []));
				const node = Object.fromEntries(Object.entries(nodes.get(label) as TNode).filter(([field]) => !others.has(field) && !steps.includes(field))) as TNode;
				const merge = () => asWriter(() => held().merge(node));
				const id = await merge();
				expect(await merge(), `${label}: the activity that wrote the record names it again`).toBe(id);
				await asWriter(() => held().remove({ label, id }));
				await asWriter(() => runImporting(() => held().create({ ...node, [idField]: id, [rel]: referenceTo(OUTSIDE_ACTIVITY_LABEL, activity) })));
				const before = await recordOf(held(), label, id, AccessQuery.all);
				await expect(merge(), label).rejects.toMatchObject({ refused: { field: rel, issue: HELD_OTHERWISE_ISSUE } });
				const [several] = await asWriter(() => held().writeMany([{ verb: WRITE_VERB.merge, node }]));
				expect(several, `${label}: a write of several`).toMatchObject({ caused: { refused: { issue: HELD_OTHERWISE_ISSUE } } });
				expect(await recordOf(held(), label, id, AccessQuery.all), label).toEqual(before);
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
					const identity = identitySaid(topology.identity);
					const derived = identifiedBy(label, topology.identity, { accessLevel });
					// A record that wasn't confidential isn't written at disclosed, whatever its id states.
					const refusals = [
						errorDetail(levelMovedRefusal(label, id, accessLevel)),
						identityMissingWriteRefusal(label, identity, WRITE_VERB.merge),
						errorDetail(notOpenedRefused({ label, id })),
					];
					expect([...refusals, ...(derived === undefined ? [] : [derivedIdMismatchRefusal(label, identity, derived, id)])], label).toContain(said);
				}
				expect(await recordOf(held(), label, id, AccessQuery.all), label).toEqual(before);
			}
		});

		/** Each field of a type whose party `maker` states and that the type's record of the suite states, with the record as one of its own: under the id its fields give, or an id that no other
		 *  record has. */
		const madeBy = (maker: TMaker) =>
			types.flatMap((topology) => {
				const { [NODE_KEY.id]: named, [topology.id]: id = named, ...fieldsStated } = itemAt([nodes.get(topology.persistedAs)], 0) as TNode;
				const derives = identifiedBy(topology.persistedAs, topology.identity, fieldsStated) !== undefined;
				const nodeOf = (field: string) => ({ ...fieldsStated, ...(derives || id === undefined ? {} : { [topology.id]: `${String(id)}-by-${field.toLowerCase()}` }) }) as TNode;
				const fields = Object.entries(makersOf(topology)).flatMap(([field, each]) => (each === maker && fieldsStated[field] !== undefined ? [field] : []));
				return fields.map((field) => ({ topology, node: nodeOf(field), verb: derives ? WRITE_VERB.merge : WRITE_VERB.create, field, at: `${topology.persistedAs}.${field}` }));
			});

		it("a party that the writer states is the writer of the call, which a store states where a record leaves it out, and refuses as another", async () => {
			const stating = madeBy(MAKER.writer);
			expect(stating.length).toBeGreaterThan(0);
			for (const { topology, node, verb, field, at } of stating) {
				const { [field]: _party, ...left } = node;
				const edge = topologyEdges(topology)[field];
				const ranges = edge === undefined ? [] : edgeRanges(edge);
				// An edge that reaches no Principal names the writer's actor, which the writer states.
				if (ranges.length === 0 || ranges.includes(PRINCIPAL_LABEL)) {
					const id = await asWriter(() => held()[verb](left as TNode));
					expect(referencedIds((await recordOf(held(), topology.persistedAs, id, AccessQuery.all))?.[field]), at).toEqual([EVERY_TYPE_WRITER]);
				}
				const as = asWriter(() => held()[verb]({ ...node, [field]: referenceTo(ranges[0] ?? PRINCIPAL_LABEL, `${EVERY_TYPE_WRITER}-other`) }));
				await expect(as, at).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.mismatch, field } });
			}
		});

		it("a party that the signer of a document states is written by the step that verified it alone", async () => {
			const stating = madeBy(MAKER.signer);
			expect(stating.length).toBeGreaterThan(0);
			for (const { topology, node, field, at } of stating) {
				const verified = engineFieldsOf(topology) ?? {};
				const open = Object.fromEntries(Object.entries(node).filter(([each]) => each === field || verified[each] === undefined));
				await expect(
					asWriter(() => held().create(open as TNode)),
					at,
				).rejects.toBeInstanceOf(Error);
			}
		});

		it("a party that a source states is held as the source states it, whoever writes the record", async () => {
			const stating = madeBy(MAKER.source);
			expect(stating.length).toBeGreaterThan(0);
			for (const { topology, node, verb, field, at } of stating) {
				const other = await statingAnother(topology, node, field, "named");
				const record = await recordOf(held(), topology.persistedAs, await written(topology, other, verb), AccessQuery.all);
				const named = (value: unknown) => (referencedIds(value).length === 0 ? [value].flat() : referencedIds(value));
				expect(named(record?.[field]), at).toEqual(expect.arrayContaining(named(other[field])));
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

		it("a copy of a record, as the store that holds it reads it whole, keeps the record's id in another store of this instance", async () => {
			const lost: string[] = [];
			for (const { persistedAs: label, id: idField } of types) {
				const ids = (await readUpTo(held(), { label, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS)).map((record) => String(record[idField]));
				if (ids.length === 0) continue;
				const whole = await held().readRecords({ label, named: ids, owned: true, accessLevel: AccessQuery.all, bound: pageBound(ids.length), skipCount: true });
				for (const record of whole.vertices)
					for (const verb of [WRITE_VERB.create, WRITE_VERB.merge]) {
						const into = new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(domains));
						const node = leveledNode({ ...recordFieldsOf(record), [NODE_KEY.type]: label });
						const copied = await asWriter(() => runEngineCopy(() => into[verb](node))).catch(errorDetail);
						if (copied !== record[idField]) lost.push(`${verb} ${label} ${String(record[idField])}: ${copied}`);
					}
			}
			expect(lost).toEqual([]);
		});
	});
}
