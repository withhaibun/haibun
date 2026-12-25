/**
 * The specification of a store that updates its records to the shapes its types declare as it opens. Each store that keeps records from one process to the next runs these
 * cases: a file of quads, and a consumer's graph over each of its databases. The suite writes parcels in the shape `EARLIER` declares, and opens the store again under the
 * shape `DECLARED` states, two updates later.
 */
import { generateKeyPairSync, sign, verify } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { SEQ_PATH_FIELD } from "../actuality/domains/seq-path.js";
import { RECORDED_STATUS } from "../domains/protocol.js";
import { Access, AccessQuery, BODY_LABEL, LinkRelations, SEQ_PATH_LABEL, type TDomainDefinition } from "../domains/resources.js";
import { noUpdateRefusal, otherDocumentRefusal, otherRecordRefusal, otherUpdateRefusal, unlinkedOwnedRefusal, type TRecordUpdate } from "../records/domains/record-updates.js";
import { runCarrying } from "../records/domains/engine-writes.js";
import { referencedIds, referenceTo, type TNode } from "../records/domains/unit.js";
import { updateEndedSaid, type TUpdateContext } from "../records/pipelines/store-update.js";
import { readUpTo } from "../records/pipelines/record-reads.js";
import type { IQuadStore } from "../steps/ports.js";
import { PAGE_ROWS, pageBound } from "../steps/domains/quad-types.js";
import { inTestStep, testStepRecord, writersOf } from "./declared-types.js";
import {
	ABOUT,
	AT,
	DECLARED,
	DEPOT,
	EARLIER,
	HAS_BODY,
	MIDDLE,
	OUTCOME,
	PARCEL,
	parcel,
	PARCELS,
	PERMIT,
	permitOf,
	updateContext,
	UPDATED_AT,
	UPDATES,
	withSuiteTypes,
} from "./updated-parcels.js";

/** A store opened under declarations and updates, which `opened` closes as a process that ends does. */
export type TOpenedForUpdate = { readonly store: IQuadStore; close(): Promise<void> };
/** Opens one store that keeps its records, again and again, under the declarations and updates of each version that opens it. */
export type TOpensForUpdate = (definitions: TDomainDefinition[], context: Omit<TUpdateContext, "definitions">) => Promise<TOpenedForUpdate>;

/** One store that keeps its records: how a version opens it, and `killed`, which updates it in a process that is killed as it reaches the parcel `n` (`killedAt`). */
export type TKeptForUpdate = { readonly opens: TOpensForUpdate; killed(n: number): Promise<void> };

/** Runs the cases against the stores `kept` returns, each of which opens the same records each time it is called. `shared` states whether two processes may open one store at once. */
export function describeStoreUpdates(name: string, shared: boolean, kept: () => Promise<TKeptForUpdate>): void {
	describe(`${name}: updates of its records as it opens`, () => {
		const closing = new Set<TOpenedForUpdate>();
		afterEach(async () => {
			for (const opened of closing) await opened.close();
			closing.clear();
		});
		/** Runs `within` over the store opened under `types` and `updates`, and closes it. */
		const over = async <T>(
			opens: TOpensForUpdate,
			types: TDomainDefinition[],
			updates: readonly TRecordUpdate[],
			within: (store: IQuadStore, logged: string[]) => Promise<T>,
		): Promise<T> => {
			const logged: string[] = [];
			const opened = await opens(
				withSuiteTypes(types),
				updateContext(updates, (said) => void logged.push(said)),
			);
			closing.add(opened);
			const done = await within(opened.store, logged);
			closing.delete(opened);
			await opened.close();
			return done;
		};
		const recordsOf = (store: IQuadStore, label: string) => readUpTo(store, { label, accessLevel: AccessQuery.all }, PARCELS + PAGE_ROWS);
		/** Returns a store that holds `parcels` parcels of the earlier shape, `odd` of which states a weight that isn't a number. */
		const holding = async (parcels: number, odd?: number): Promise<TKeptForUpdate> => {
			const store = await kept();
			const { opens } = store;
			await over(opens, [EARLIER], [], async (store) => {
				await store.create({ "@type": DEPOT, id: "north", generatedAtTime: AT, accessLevel: Access.public });
				const written = await store.writeMany(Array.from({ length: parcels }, (_, n) => ({ verb: "create" as const, node: parcel(n, n === odd ? "heavy" : undefined) })));
				expect(written.filter((one) => "refused" in one)).toEqual([]);
			});
			return store;
		};
		const strict: readonly TRecordUpdate[] = UPDATES.map((update) =>
			update.from !== EARLIER
				? update
				: {
						...update,
						next: (each) => {
							if (Number.isNaN(Number(each.weight))) throw new Error("its weight isn't a number");
							return update.next(each);
						},
					},
		);

		it("rewrites each record of an earlier shape through the updates that lead from it, keeps its id, level, links and content, and links the activity that states what was done", async () => {
			const { opens } = await holding(PARCELS);
			const said = updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS });
			await over(opens, [DECLARED], UPDATES, async (store, logged) => {
				const parcels = await recordsOf(store, PARCEL);
				expect(parcels).toHaveLength(PARCELS);
				expect(parcels.find(({ id }) => id === "parcel-0002")).toMatchObject({ mass: 1, accessLevel: Access.public, generatedAtTime: AT });
				expect(parcels.filter((each) => "weight" in each || typeof each.mass !== "number")).toEqual([]);
				const [held] = parcels.filter(({ id }) => id === "parcel-0001");
				expect(referencedIds(held?.[ABOUT])).toEqual(["north"]);
				const [body] = referencedIds(held?.[HAS_BODY]);
				expect(await store.get(String(body), "content", BODY_LABEL)).toBe("# Parcel 1");
				const [activity] = referencedIds(held?.[LinkRelations.WAS_RESHAPED_BY.rel]);
				const [record] = (await recordsOf(store, SEQ_PATH_LABEL)).filter(({ id }) => id === activity);
				expect(record).toMatchObject({
					[SEQ_PATH_FIELD.stepText]: said,
					[SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.completed,
					[SEQ_PATH_FIELD.generatedAtTime]: AT,
					[SEQ_PATH_FIELD.endedAtTime]: UPDATED_AT,
				});
				expect(logged.at(-1)).toContain(said);
			});
		});

		it("keeps what each record states of who generated and revised it through two updates and a later edit, and links each update's activity apart from them", async () => {
			const { opens } = await kept();
			const [unrevised, revised, imported] = [parcel(4), parcel(5), parcel(6)];
			const elsewhere = "77-1.0.1";
			const wrote = (seqPath: string) => [SEQ_PATH_LABEL, testStepRecord(seqPath)];
			const statedOf = (store: IQuadStore) => Promise.all([unrevised, revised, imported].map(({ id }) => writersOf(store, PARCEL, String(id))));
			await over(opens, [EARLIER], [], async (store) => {
				await inTestStep("1", () => store.writeMany([unrevised, revised].map((node) => ({ verb: "create" as const, node }))));
				await inTestStep("2", () => store.merge({ ...revised, weight: "9" }));
				const document = { ...imported, [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(SEQ_PATH_LABEL, elsewhere) };
				await inTestStep("3", () => runCarrying({ activities: new Map(), keepsGeneration: true }, () => store.create(document)));
			});
			const updatesOf = async (store: IQuadStore, id: unknown) =>
				(await store.query({ subject: String(id), predicate: LinkRelations.WAS_RESHAPED_BY.rel, namedGraph: PARCEL })).map(({ object }) => String(object)).sort();
			const writers = [
				[[wrote("1")], []],
				[[wrote("1")], [wrote("2")]],
				[[[SEQ_PATH_LABEL, elsewhere]], [wrote("3")]],
			];
			const versions: [TDomainDefinition, readonly TRecordUpdate[], number][] = [
				[MIDDLE, UPDATES.slice(0, 1), 1],
				[DECLARED, UPDATES, 2],
			];
			for (const [declared, updates, activities] of versions)
				await over(opens, [declared], updates, async (store) => {
					expect(await statedOf(store)).toEqual(writers);
					const ended = (await recordsOf(store, SEQ_PATH_LABEL)).filter((each) => SEQ_PATH_FIELD.endedAtTime in each).map(({ id }) => String(id));
					expect(ended).toHaveLength(activities);
					for (const { id } of [unrevised, revised, imported]) expect(await updatesOf(store, id)).toEqual(ended.sort());
				});
			await over(opens, [DECLARED], [], async (store) => {
				await inTestStep("4", () => store.merge({ "@type": PARCEL, id: unrevised.id, accessLevel: Access.private }));
				expect(await writersOf(store, PARCEL, String(unrevised.id))).toEqual([[wrote("1")], [wrote("4")]]);
				expect(await updatesOf(store, unrevised.id), "an edit keeps the link to each update").toHaveLength(2);
			});
		});

		it("changes nothing as it opens again, and writes and reads the declared shape", async () => {
			const { opens } = await holding(3);
			const held = async (store: IQuadStore) => ({ parcels: await recordsOf(store, PARCEL), activities: await recordsOf(store, SEQ_PATH_LABEL) });
			const before = await over(opens, [DECLARED], UPDATES, held);
			await over(opens, [DECLARED], [], async (store, logged) => {
				expect(await held(store)).toEqual(before);
				expect(logged).toEqual([]);
				const { weight: _weight, id: _id, ...node } = parcel(3);
				await store.create({ ...node, mass: 7 } as TNode);
				const sorted = await store.readRecords({ label: PARCEL, accessLevel: AccessQuery.all, sortBy: "mass", sortOrder: "desc", bound: pageBound(2) });
				expect(sorted.vertices.map(({ mass }) => mass)).toEqual([7, 1]);
			});
		});

		it("names the record it can't update and keeps it, and continues from its page once an update can", async () => {
			const { opens } = await holding(PARCELS, PARCELS - 1);
			const odd = String(parcel(PARCELS - 1).id);
			await expect(over(opens, [DECLARED], strict, async () => undefined)).rejects.toThrow(new RegExp(`Parcel "${odd}" wasn't updated.*its weight isn't a number`));
			await expect(
				over(opens, [EARLIER], UPDATES, async () => undefined),
				"code that reads the earlier shape doesn't open it",
			).rejects.toThrow(otherUpdateRefusal([PARCEL]));
			const lenient = UPDATES.map((update) =>
				update.from === EARLIER ? { ...update, next: (each: TNode) => ({ ...each, weight: each.weight === "heavy" ? 40 : Number(each.weight) }) } : update,
			);
			await over(opens, [DECLARED], lenient, async (store) => {
				const parcels = await recordsOf(store, PARCEL);
				expect(parcels).toHaveLength(PARCELS);
				expect(parcels.find(({ id }) => id === odd)).toMatchObject({ mass: 20 });
				const [activity, ...others] = (await recordsOf(store, SEQ_PATH_LABEL)).filter((each) => SEQ_PATH_FIELD.endedAtTime in each);
				expect(others, "the start that continued an update adds no activity").toEqual([]);
				expect(activity?.[SEQ_PATH_FIELD.stepText], "each record is counted once").toBe(updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS }));
			});
		});

		it("continues from the last page it committed after the process that updated it is killed", { timeout: 120_000 }, async () => {
			const { opens, killed } = await holding(PARCELS);
			await killed(PARCELS - 10);
			await over(opens, [DECLARED], UPDATES, async (store, logged) => {
				expect(logged[0], "a page was committed before the kill").toContain("continues an update");
				const parcels = await recordsOf(store, PARCEL);
				expect(parcels.map(({ mass }) => mass)).toEqual(parcels.map(({ id }) => Number(String(id).slice(-4)) / 2));
				expect(logged.at(-1)).toContain(updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS }));
			});
		});

		it.runIf(shared)("updates each record once where two processes open it at once", async () => {
			const { opens } = await holding(PARCELS);
			const said = updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS });
			const massesAndActivities = async (store: IQuadStore) => {
				const activities = (await recordsOf(store, SEQ_PATH_LABEL)).filter((each) => SEQ_PATH_FIELD.endedAtTime in each);
				return {
					masses: (await recordsOf(store, PARCEL)).filter(({ id, mass }) => mass !== Number(String(id).slice(-4)) / 2),
					said: activities.map((each) => each[SEQ_PATH_FIELD.stepText]),
				};
			};
			for (const read of await Promise.all([1, 2].map(() => over(opens, [DECLARED], UPDATES, massesAndActivities)))) expect(read).toEqual({ masses: [], said: [said] });
		});

		it("is refused as it is where no update leads from the shape it holds, and an update that changes a record's id, or leaves out a record it owns, is refused", async () => {
			const { opens } = await holding(3);
			await expect(over(opens, [DECLARED], UPDATES.slice(1), async () => undefined)).rejects.toThrow(noUpdateRefusal([PARCEL]));
			const unchanged = await over(opens, [EARLIER], [], (store) => recordsOf(store, PARCEL));
			expect(unchanged.map(({ weight }) => weight).sort()).toEqual(["0", "1", "2"]);
			const renames = UPDATES.map((update) => ({ ...update, next: (each: TNode) => ({ ...update.next(each), id: "another" }) }));
			await expect(over(opens, [DECLARED], renames, async () => undefined)).rejects.toThrow(otherRecordRefusal("id", "parcel-0000", "another"));
			const unlinks = UPDATES.map((update) => ({ ...update, next: (each: TNode) => ({ ...update.next(each), [HAS_BODY]: undefined }) }));
			await expect(over(opens, [DECLARED], unlinks, async () => undefined)).rejects.toThrow(unlinkedOwnedRefusal(HAS_BODY));
		});

		it("is refused as it is where a signed type has no update, and an update of one keeps the document its key signed and refuses another", async () => {
			const { opens } = await kept();
			const { privateKey, publicKey } = generateKeyPairSync("ed25519");
			const stated = JSON.stringify({ permits: "a stall", place: "north" });
			const document = JSON.stringify({ stated, signature: sign(null, Buffer.from(stated), privateKey).toString("base64") });
			const permit: TNode = { "@type": PERMIT, id: "permit", signed: document, generatedAtTime: AT, accessLevel: Access.private };
			const [first, second] = [permitOf({}, {}), permitOf({ place: z.string() }, { place: LinkRelations.NAME.rel })];
			const updating = (next: TRecordUpdate["next"]) => [{ outcome: "A permit states its place", from: first, next }];
			const placed = (held: TNode): TNode => ({ ...held, place: "north" });
			const heldPermit = async (store: IQuadStore) => {
				const [held, ...others] = await recordsOf(store, PERMIT);
				expect(others).toEqual([]);
				const [body] = referencedIds(held?.[HAS_BODY]);
				return { held, document: await store.get(String(body), "content", BODY_LABEL) };
			};
			await over(opens, [first], [], async (store) => void (await store.create(permit)));
			await expect(over(opens, [second], [], async () => undefined)).rejects.toThrow(noUpdateRefusal([PERMIT]));
			expect((await over(opens, [first], [], heldPermit)).document, "nothing changed").toBe(document);
			for (const next of [(held: TNode) => ({ ...placed(held), signed: "{}" }), (held: TNode) => ({ ...placed(held), [HAS_BODY]: undefined })])
				await expect(over(opens, [second], updating(next), async () => undefined)).rejects.toThrow(otherDocumentRefusal(PERMIT));
			const updated = await over(opens, [second], updating(placed), heldPermit);
			expect(updated.held).toMatchObject({ id: "permit", place: "north" });
			expect(updated.document).toBe(document);
			const { stated: read, signature } = JSON.parse(String(updated.document));
			expect(verify(null, Buffer.from(read), publicKey, Buffer.from(signature, "base64")), "the signature holds of the document").toBe(true);
		});
	});
}
