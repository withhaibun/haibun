/**
 * The specification of a store that updates its records to the shapes its types declare as it opens. Each store that keeps records from one process to the next runs these
 * cases: a file of quads, and a consumer's graph over each of its databases. The suite writes parcels in the shape `EARLIER` declares, and opens the store again under the
 * shape `DECLARED` states, two updates later.
 */
import { NOTE_LABEL, OUTSIDE_ACTIVITY_LABEL } from "../domains/record-labels.js";
import { generateKeyPairSync, sign, verify } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { SEQ_PATH_FIELD, seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { outsideActivityDomainDefinition } from "../actuality/domains/outside-activity.js";
import { TRACE_RECORD_DOMAINS } from "../actuality/domains/trace-records.js";
import { noteDomainDefinition } from "../domains/note-domain.js";
import { principalDomainDefinition } from "../domains/resource-domains.js";
import { influenceDomainDefinition } from "../records/domains/influence.js";
import { updates as foreignActivities } from "../records/updates/outside-activities.js";
import { EARL_LABEL, EARL_MODE, earlDomainDefinitions, TEST_CASE_KIND, waypointTestCase } from "../domains/earl.js";
import { FEATURE_TEST_SEPARATOR, featureTestId } from "../records/domains/suite.js";
import { updates as featureTests } from "../records/updates/feature-tests.js";
import { updates as featureTraces } from "../records/updates/feature-traces.js";
import { updates as reachedTypes } from "../records/updates/reached-types.js";
import { updates as stepRequests } from "../records/updates/step-request.js";
import { aStepRecord } from "./actuality-records.js";
import { OK, Origin, RECORDED_STATUS } from "../domains/protocol.js";
import { deriveNamingDomains, mapDefinitionsToDomains, refDomainKey } from "../domains/domains.js";
import { readerAt, runInCall, runAsInstance } from "../domains/capability-context.js";
import type { TWorld } from "../actuality/domains/world.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { StepArguments } from "../steps/pipelines/populate-action-args.js";
import { TEST_STEP } from "./test-step.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { itemAt } from "../domains/item-at.js";
import { bodyDomainDefinition } from "../domains/resource-domains.js";
import ResourcesStepper from "../../steps/resources-stepper.js";
import { declaredUpdates } from "../steps/domains/stepper.js";
import { updatesIn } from "../records/adapters/update-files.js";
import { bodyIdOf, DEFAULT_BODY_KIND } from "../records/derivations/bodies.js";
import {
	Access,
	AccessQuery,
	BODY_LABEL,
	EDGE,
	LinkRelations,
	OWNED_BODY,
	RESOURCE_LABEL,
	SEQ_PATH_LABEL,
	type AccessLevel,
	type TDomainDefinition,
} from "../domains/resources.js";
import {
	isValueRename,
	noUpdateRefusal,
	otherDocumentRefusal,
	otherRecordRefusal,
	otherUpdateRefusal,
	unlinkedOwnedRefusal,
	UPDATE_PAGE,
	type TRecordUpdate,
	type TMovedFiles,
} from "../records/domains/record-updates.js";
import { runImporting, runEngineCopy, runEngineWrite } from "../records/domains/engine-writes.js";
import { referencedIds, referencedNames, referenceTo, type TNode } from "../records/domains/unit.js";
import { updateEndedSaid, type TUpdateContext } from "../records/pipelines/store-update.js";
import { readUpTo, recordOf, renamedOf } from "../records/pipelines/record-reads.js";
import { derivedId } from "../records/derivations/record-id.js";
import { MADE_HERE, type TRecordIdentity } from "../domains/record-identity.js";
import type { IQuadStore } from "../steps/ports.js";
import { GraphQuerySchema, PAGE_ROWS, pageBound } from "../steps/domains/quad-types.js";
import { inTestStep, testStepRecord, WRITER_DEFINITIONS, writersOf } from "./declared-types.js";
import {
	ABOUT,
	AT,
	content,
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
	typeOf,
	updateContext,
	UPDATED_AT,
	UPDATES,
	withSuiteTypes,
} from "./updated-parcels.js";

/** What an update of the suite that stops partway says. */
const INTERRUPTED = "the update stopped here";

/** A store opened under declarations and updates, which `opened` closes as a process that ends does. */
export type TOpenedForUpdate = { readonly store: IQuadStore; close(): Promise<void> };
/** Opens one store that keeps its records, again and again, under the declarations and updates of each version that opens it. The store states the shapes of `stated` as its records' where a suite
 *  gives them, as a version that declared those types did. */
export type TOpensForUpdate = (definitions: TDomainDefinition[], context: Omit<TUpdateContext, "definitions">, stated?: TDomainDefinition[]) => Promise<TOpenedForUpdate>;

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
			files?: TMovedFiles,
		): Promise<T> => {
			const logged: string[] = [];
			const opened = await opens(
				withSuiteTypes(types),
				updateContext(updates, (said) => void logged.push(said), files),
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
				await store.create({ "@type": DEPOT, id: "north", generatedAtTime: AT, accessLevel: Access.unrestricted });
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
						next: (each, ...given) => {
							if (Number.isNaN(Number(each.weight))) throw new Error("its weight isn't a number");
							return update.next(each, ...given);
						},
					},
		);

		it("rewrites each record of an earlier shape through the updates that lead from it, keeps its id, level, links and content, and links the activity that states what was done", async () => {
			const { opens } = await holding(PARCELS);
			const said = updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS, shared: [], listed: [] });
			await over(opens, [DECLARED], UPDATES, async (store, logged) => {
				const parcels = await recordsOf(store, PARCEL);
				expect(parcels).toHaveLength(PARCELS);
				expect(parcels.find(({ id }) => id === "parcel-0002")).toMatchObject({ mass: 1, accessLevel: Access.unrestricted, generatedAtTime: AT });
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
				const document = { ...imported, [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(OUTSIDE_ACTIVITY_LABEL, elsewhere) };
				await inTestStep("3", () => runImporting(() => store.create(document)));
			});
			const updatesOf = async (store: IQuadStore, id: unknown) =>
				(await store.query({ subject: String(id), predicate: LinkRelations.WAS_RESHAPED_BY.rel, namedGraph: PARCEL })).map(({ object }) => String(object)).sort();
			const writers = [
				[[wrote("1")], []],
				[[wrote("1")], [wrote("2")]],
				[[[OUTSIDE_ACTIVITY_LABEL, elsewhere]], [wrote("3")]],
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
				await inTestStep("4", () => store.merge({ "@type": PARCEL, id: unrevised.id, accessLevel: Access.confidential }));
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
				expect(activity?.[SEQ_PATH_FIELD.stepText], "each record is counted once").toBe(updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS, shared: [], listed: [] }));
			});
		});

		it("continues from the last page it committed after the process that updated it is killed", { timeout: 120_000 }, async () => {
			const { opens, killed } = await holding(PARCELS);
			await killed(PARCELS - 10);
			await over(opens, [DECLARED], UPDATES, async (store, logged) => {
				expect(logged[0], "a page was committed before the kill").toContain("continues an update");
				const parcels = await recordsOf(store, PARCEL);
				expect(parcels.map(({ mass }) => mass)).toEqual(parcels.map(({ id }) => Number(String(id).slice(-4)) / 2));
				expect(logged.at(-1)).toContain(updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS, shared: [], listed: [] }));
			});
		});

		it.runIf(shared)("updates each record once where two processes open it at once", async () => {
			const { opens } = await holding(PARCELS);
			const said = updateEndedSaid(OUTCOME, { label: PARCEL, updated: PARCELS, shared: [], listed: [] });
			const massesAndActivities = async (store: IQuadStore) => {
				const activities = (await recordsOf(store, SEQ_PATH_LABEL)).filter((each) => SEQ_PATH_FIELD.endedAtTime in each);
				return {
					masses: (await recordsOf(store, PARCEL)).filter(({ id, mass }) => mass !== Number(String(id).slice(-4)) / 2),
					said: activities.map((each) => each[SEQ_PATH_FIELD.stepText]),
				};
			};
			for (const read of await Promise.all([1, 2].map(() => over(opens, [DECLARED], UPDATES, massesAndActivities)))) expect(read).toEqual({ masses: [], said: [said] });
		});

		it("removes the files its records named only once each record is updated, also where a process stopped before it removed them", async () => {
			const { opens } = await holding(PARCELS);
			const [stopped, moves] = ["the process stopped", { placed: 0, removed: [] as string[][] }];
			const files = (remove: TMovedFiles["remove"]): TMovedFiles => ({ place: (from) => (moves.placed++, [from]), remove });
			const moving = UPDATES.map(
				(update): TRecordUpdate => ({
					...update,
					next: (each, beside, move, create) => {
						move(String(each.id), "", "");
						return update.next(each, beside, move, create);
					},
				}),
			);
			const stops = files(() => {
				throw new Error(stopped);
			});
			await expect(over(opens, [DECLARED], moving, async () => undefined, stops)).rejects.toThrow(stopped);
			const reached = moves.placed;
			expect(reached, "no page is read again").toBe(PARCELS * UPDATES.length);
			const removes = files((paths) => void moves.removed.push([...paths].sort()));
			const parcels = await over(opens, [DECLARED], moving, (store) => recordsOf(store, PARCEL), removes);
			expect(moves).toEqual({ placed: reached, removed: [parcels.map(({ id }) => String(id)).sort()] });
		});

		it("creates a record that an update places its records in once, and keeps one that the store holds", async () => {
			const { opens } = await holding(3);
			const depot = (id: string): TNode => ({ "@type": DEPOT, id, generatedAtTime: UPDATED_AT, accessLevel: Access.confidential });
			const creating = UPDATES.map(
				(update): TRecordUpdate => ({
					...update,
					next: (each, beside, move, create) => {
						for (const id of ["north", "south"]) create(depot(id));
						return update.next(each, beside, move, create);
					},
				}),
			);
			const depots = await over(opens, [DECLARED], creating, (store) => recordsOf(store, DEPOT));
			const [north, south, ...others] = depots.sort((a, b) => String(a.id).localeCompare(String(b.id)));
			expect(others).toEqual([]);
			expect(north).toMatchObject({ id: "north", generatedAtTime: AT, accessLevel: Access.unrestricted });
			expect(south).toMatchObject({ id: "south", generatedAtTime: UPDATED_AT, accessLevel: Access.confidential });
			expect(referencedIds(south?.[LinkRelations.WAS_RESHAPED_BY.rel]), "it links the update's activity").toHaveLength(1);
		});

		it("is refused as it is where no update leads from the shape it holds, and an update that changes a record's id, or leaves out a record it owns, is refused", async () => {
			const { opens } = await holding(3);
			await expect(over(opens, [DECLARED], UPDATES.slice(1), async () => undefined)).rejects.toThrow(noUpdateRefusal([PARCEL]));
			const unchanged = await over(opens, [EARLIER], [], (store) => recordsOf(store, PARCEL));
			expect(unchanged.map(({ weight }) => weight).sort()).toEqual(["0", "1", "2"]);
			const renames = UPDATES.map((update) => ({ ...update, next: (...read: Parameters<TRecordUpdate["next"]>) => ({ ...update.next(...read), id: "another" }) }));
			await expect(over(opens, [DECLARED], renames, async () => undefined)).rejects.toThrow(otherRecordRefusal("id", "parcel-0000", "another"));
			const unlinks = UPDATES.map((update) => ({ ...update, next: (...read: Parameters<TRecordUpdate["next"]>) => ({ ...update.next(...read), [HAS_BODY]: undefined }) }));
			await expect(over(opens, [DECLARED], unlinks, async () => undefined)).rejects.toThrow(unlinkedOwnedRefusal(HAS_BODY));
		});

		it("is refused as it is where a signed type has no update, and an update of one keeps the document its key signed and refuses another", async () => {
			const { opens } = await kept();
			const { privateKey, publicKey } = generateKeyPairSync("ed25519");
			const stated = JSON.stringify({ permits: "a stall", place: "north" });
			const document = JSON.stringify({ stated, signature: sign(null, Buffer.from(stated), privateKey).toString("base64") });
			const permit: TNode = { "@type": PERMIT, id: "permit", signed: document, generatedAtTime: AT, accessLevel: Access.confidential };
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

/** A type whose records hold a text each, of the update's suite. */
const titled = (label: string): TDomainDefinition => typeOf(label, { content: z.string().optional() }, { properties: { content }, edges: { [HAS_BODY]: OWNED_BODY } });
const [MEMO, SCAN, REMARK] = ["Memo", "Scan", "Remark"];
/** A remark on a text, which links the Body that holds it. */
const remark = typeOf(REMARK, {}, { edges: { [ABOUT]: { rel: ABOUT, range: BODY_LABEL } } });

/** Runs the cases of the update that names each Body by the type and the id of the record it is a part of, against the stores `kept` returns. */
export function describePartNames(name: string, kept: () => Promise<Pick<TKeptForUpdate, "opens">>): void {
	describe(`${name}: the update of the ids of the parts of its records`, () => {
		const [memo, scan] = [titled(MEMO), titled(SCAN)];
		const types = (body: TDomainDefinition): TDomainDefinition[] => [...WRITER_DEFINITIONS, body, memo, scan, remark];
		/** The Body as a store held it whose parts' ids stated the id of their owner alone. */
		const earlierBody = async (): Promise<[TDomainDefinition, readonly TRecordUpdate[]]> => {
			const updates = (await updatesIn(declaredUpdates(new ResourcesStepper()))).filter((update): update is TRecordUpdate => !isValueRename(update));
			return [{ ...bodyDomainDefinition, ...itemAt(updates, 0).from }, updates];
		};
		const earlierId = (id: string) => `body-${id}-default-text-markdown`;
		const text = (label: string, id: string) => `the words of the ${label} ${id}`;
		const at = { generatedAtTime: AT, accessLevel: Access.confidential };
		/** A record of `label` as such a store held it. */
		const held = (label: string, id: string): TNode => ({
			"@type": label,
			id,
			...at,
			[HAS_BODY]: { "@type": BODY_LABEL, id: earlierId(id), content: text(label, id), mediaType: MEDIA_TYPE.markdown, ...at },
		});
		const bodiesOf = async (store: IQuadStore, label: string, id: string) =>
			Promise.all(
				(await store.query({ subject: id, predicate: HAS_BODY, namedGraph: label })).map(async ({ object }) => [object, await store.get(String(object), "content", BODY_LABEL)]),
			);
		/** Runs `within` over a store that holds `nodes` as the earlier one wrote them, in the order they are stated, once each of `updating` opened it. */
		const updated = async <T>(nodes: readonly TNode[], within: (store: IQuadStore) => Promise<T>, interrupted: readonly TRecordUpdate[] = []): Promise<T> => {
			const { opens } = await kept();
			const [earlier, updates] = await earlierBody();
			const before = await opens(
				types(earlier),
				updateContext([], () => undefined),
			);
			// An earlier store took a second owner of a part, which a store refuses now.
			await runEngineCopy(async () => {
				for (const node of nodes) await before.store.create(node);
			});
			await before.close();
			const declared = types(bodyDomainDefinition);
			if (interrupted.length > 0)
				await expect(
					opens(
						declared,
						updateContext(interrupted, () => undefined),
					),
				).rejects.toThrow(INTERRUPTED);
			const { store, close } = await opens(
				declared,
				updateContext(updates, () => undefined),
			);
			try {
				return await within(store);
			} finally {
				await close();
			}
		};
		const activityOf = async (store: IQuadStore) => {
			const activities = await readUpTo(store, { label: SEQ_PATH_LABEL, accessLevel: AccessQuery.all }, PAGE_ROWS);
			return String(itemAt(activities, 0)[SEQ_PATH_FIELD.stepText]);
		};
		const outcome = async () => itemAt((await earlierBody())[1], 0).outcome;

		it("names each Body by the type and the id of its owner, and keeps its text and each link to it", async () => {
			const on: TNode = { "@type": REMARK, id: "r", ...at, [ABOUT]: referenceTo(BODY_LABEL, earlierId("a")) };
			await updated([held(MEMO, "a"), held(SCAN, "b"), on], async (store) => {
				const [ofMemo, ofScan] = [bodyIdOf({ label: MEMO, id: "a" }, DEFAULT_BODY_KIND), bodyIdOf({ label: SCAN, id: "b" }, DEFAULT_BODY_KIND)];
				expect([await bodiesOf(store, MEMO, "a"), await bodiesOf(store, SCAN, "b")]).toEqual([[[ofMemo, text(MEMO, "a")]], [[ofScan, text(SCAN, "b")]]]);
				expect((await store.query({ subject: "r", predicate: ABOUT, namedGraph: REMARK })).map(({ object }) => object)).toEqual([ofMemo]);
				expect(await store.query({ subject: earlierId("a"), namedGraph: BODY_LABEL })).toEqual([]);
				expect(await activityOf(store)).toBe(updateEndedSaid(await outcome(), { label: BODY_LABEL, updated: 2, shared: [], listed: [] }));
				await store.merge({ "@type": MEMO, id: "a", content: "other words", accessLevel: Access.confidential });
				expect(await bodiesOf(store, MEMO, "a"), "a later write finds the Body").toEqual([[ofMemo, "other words"]]);
			});
		});

		it("continues from the page it committed, and names and counts each Body once", async () => {
			const memos = Array.from({ length: UPDATE_PAGE + 20 }, (_, n) => `m${String(n).padStart(3, "0")}`);
			const [, updates] = await earlierBody();
			const last = String(memos.at(-1));
			const interrupted = updates.map(
				(update): TRecordUpdate => ({
					...update,
					named: (body, owner) => {
						if (owner?.id === last) throw new Error(INTERRUPTED);
						return update.named === undefined ? String(body.id) : update.named(body, owner);
					},
				}),
			);
			await updated(
				memos.map((id) => held(MEMO, id)),
				async (store) => {
					for (const id of [String(memos[0]), last]) expect(await bodiesOf(store, MEMO, id)).toEqual([[bodyIdOf({ label: MEMO, id }, DEFAULT_BODY_KIND), text(MEMO, id)]]);
					expect(await activityOf(store)).toBe(updateEndedSaid(await outcome(), { label: BODY_LABEL, updated: memos.length, shared: [], listed: [] }));
				},
				interrupted,
			);
		});

		it.each([
			[MEMO, SCAN],
			[SCAN, MEMO],
		])("leaves a Body that a %s and a %s of one id shared to neither, so opening either to more readers doesn't open the text of the other", async (first, second) => {
			await updated([held(first, "same"), held(second, "same")], async (store) => {
				expect([await bodiesOf(store, first, "same"), await bodiesOf(store, second, "same")]).toEqual([[], []]);
				const part = `${BODY_LABEL}:${earlierId("same")}`;
				const said = await activityOf(store);
				for (const each of [part, `${MEMO}:same`, `${SCAN}:same`]) expect(said).toContain(each);
				for (const label of [first, second]) {
					await store.merge({ "@type": label, id: "same", accessLevel: Access.unrestricted });
					expect(await readUpTo(store, { label: BODY_LABEL, accessLevel: AccessQuery.unrestricted }, PAGE_ROWS), `the ${label} is opened`).toEqual([]);
				}
				expect(await store.get(earlierId("same"), "content", BODY_LABEL), "its text is kept").toBe(text(second, "same"));
				await store.merge({ "@type": second, id: "same", content: text(second, "same"), generatedAtTime: AT, accessLevel: Access.unrestricted });
				expect([await bodiesOf(store, first, "same"), await bodiesOf(store, second, "same")], "the text is stated again").toEqual([
					[],
					[[bodyIdOf({ label: second, id: "same" }, DEFAULT_BODY_KIND), text(second, "same")]],
				]);
			});
		});
	});
}

/** Runs the cases of an update that names each record by what its type now declares identifies it, against the stores `kept` returns. */
export function describeRenames(name: string, kept: () => Promise<Pick<TKeptForUpdate, "opens">>): void {
	const [LETTER, CLIPPING, REPLY] = ["Letter", "Clipping", LinkRelations.IN_REPLY_TO.rel];
	const LETTER_REF = refDomainKey(LETTER.toLowerCase());
	const LETTER_IDENTITY: TRecordIdentity = [{ named: "number", by: ["office"] }];
	const CLIPPING_IDENTITY: TRecordIdentity = [{ key: [ABOUT] }];
	const texts = { number: z.string().optional(), office: z.string().optional() };
	const letter = (identity: TRecordIdentity): TDomainDefinition =>
		typeOf(LETTER, texts, {
			identity,
			properties: { number: LinkRelations.TAG.rel, office: { rel: LinkRelations.TAG.rel, writtenByEngine: true } },
			edges: { [REPLY]: { rel: REPLY, range: LETTER, reference: true } },
		});
	const clipping = (identity: TRecordIdentity): TDomainDefinition =>
		typeOf(CLIPPING, { [ABOUT]: z.string() }, { identity, edges: { [ABOUT]: { rel: ABOUT, range: LETTER, reference: true } } });
	const [earlier, declared] = [
		[letter(MADE_HERE), clipping(CLIPPING_IDENTITY)],
		[letter(LETTER_IDENTITY), clipping(CLIPPING_IDENTITY)],
	];
	const letterId = (office: string, number: string) => derivedId(LETTER, LETTER_IDENTITY, { office, number });
	const clippingId = (of: string) => derivedId(CLIPPING, CLIPPING_IDENTITY, { [ABOUT]: of });
	const updates: readonly TRecordUpdate[] = [
		{
			outcome: "A letter's id states its office and its number",
			from: itemAt(earlier, 0),
			next: (held) => {
				const answers = referencedIds(held[REPLY]).map((to) => referenceTo(LETTER, to.startsWith("ni:") ? to : letterId(String(held.office), to)));
				return { ...held, number: String(held.id), ...(answers.length === 0 ? {} : { [REPLY]: answers }) };
			},
			named: (held) => derivedId(LETTER, LETTER_IDENTITY, held),
		},
	];
	const at = { generatedAtTime: AT };
	const written = (id: string, office: string, accessLevel: AccessLevel, answers?: string): TNode => ({
		"@type": LETTER,
		id,
		office,
		...at,
		accessLevel,
		...(answers === undefined ? {} : { [REPLY]: referenceTo(LETTER, answers) }),
	});
	/** Runs `within` over the store opened under `types` and `applied`, and closes it. */
	const over = async (opens: TOpensForUpdate, types: TDomainDefinition[], applied: readonly TRecordUpdate[], within: (store: IQuadStore) => Promise<void>): Promise<void> => {
		const { store, close } = await opens(
			withSuiteTypes(types),
			updateContext(applied, () => undefined),
		);
		await within(store).finally(close);
	};
	/** Runs `within` over a store that held `nodes` under the ids they state, once the update named them. */
	const renamed = async (nodes: readonly TNode[], within: (store: IQuadStore) => Promise<void>, applied = updates): Promise<void> => {
		const { opens } = await kept();
		await over(opens, earlier, [], async (store) => {
			for (const node of nodes) await runEngineWrite(() => store.create(node));
		});
		await over(opens, declared, applied, within);
	};

	describe(`${name}: the records an update names anew`, () => {
		it("are each reached by the id they had, where the reader reads the record, and by no other", () =>
			renamed([written("a", "north", Access.unrestricted), written("b", "north", Access.confidential)], async (store) => {
				const [ofA, ofB] = [letterId("north", "a"), letterId("north", "b")];
				expect(await renamedOf(store, { label: LETTER, id: "a" }, AccessQuery.unrestricted)).toEqual({ label: LETTER, id: ofA });
				expect(await renamedOf(store, { label: LETTER, id: "b" }, AccessQuery.all)).toEqual({ label: LETTER, id: ofB });
				expect(await renamedOf(store, { label: LETTER, id: "b" }, AccessQuery.unrestricted), "a record the reader doesn't read").toBeUndefined();
				expect(await renamedOf(store, { label: LETTER, id: "c" }, AccessQuery.all), "an id no record had").toBeUndefined();
				expect((await readUpTo(store, { label: LETTER, accessLevel: AccessQuery.all }, PAGE_ROWS)).map(({ id }) => id).sort()).toEqual([ofA, ofB].sort());
			}));

		it("are each what a step takes where its call states the id they had, for a caller that reads the record, and a caller that doesn't is given the id it stated", () =>
			renamed([written("a", "north", Access.unrestricted), written("b", "north", Access.confidential)], async (store) => {
				const domains = deriveNamingDomains(mapDefinitionsToDomains([...WRITER_DEFINITIONS, ...declared], resolveOrigin), resolveOrigin);
				const step = { gwta: `read letter {letter: ${LETTER_REF}}`, description: TEST_STEP, action: () => Promise.resolve(OK) };
				const taken = async (id: string) => {
					const stepValuesMap = { letter: { term: id, value: { id }, domain: LETTER_REF, origin: Origin.quoted } };
					const call = { in: "read letter", seqPath: [0], statements: new Map(), action: { stepperName: "Letters", actionName: "readLetter", step, stepValuesMap } };
					return await new StepArguments({ domains, shared: { getStore: () => store } } as unknown as TWorld, call).read();
				};
				const [ofA, ofB] = [letterId("north", "a"), letterId("north", "b")];
				for (const [stated, takes] of [
					["a", ofA],
					["b", ofB],
					[ofA, ofA],
					["c", "c"],
				] as const)
					expect(await taken(stated)).toEqual({ args: { letter: { id: takes } } });
				for (const [stated, takes] of [
					["a", ofA],
					["b", "b"],
					["c", "c"],
				] as const)
					expect(await runInCall(readerAt(Access.unrestricted), () => taken(stated))).toEqual({ args: { letter: { id: takes } } });
			}));

		it("become records of another type where an update says so, with each link that can reach that type, and every other link opens the record by the name it had", async () => {
			const [POSTCARD, FROM, OFFICE] = ["Postcard", EDGE.wasDerivedFrom, "south"];
			const answering = (range: string) => ({ [REPLY]: { rel: REPLY, range, reference: true } });
			const postcard = typeOf(POSTCARD, { number: z.string() }, { properties: { number: LinkRelations.TAG.rel }, edges: answering(POSTCARD) });
			const [mixed, letters] = [
				typeOf(
					LETTER,
					{ ...texts, content: z.string().optional() },
					{ properties: { number: LinkRelations.TAG.rel, office: LinkRelations.TAG.rel, content }, edges: { ...answering(LETTER), [HAS_BODY]: OWNED_BODY } },
				),
				typeOf(
					LETTER,
					{ office: texts.office, content: z.string().optional() },
					{ properties: { office: LinkRelations.TAG.rel, content }, edges: { ...answering(LETTER), [HAS_BODY]: OWNED_BODY } },
				),
			];
			const about = typeOf(CLIPPING, {}, { edges: { [ABOUT]: { rel: ABOUT, range: LETTER, reference: true }, [FROM]: { rel: FROM, range: RESOURCE_LABEL, reference: true } } });
			const update: TRecordUpdate = {
				outcome: "A letter from the south is a postcard",
				from: mixed,
				retypes: POSTCARD,
				next: (held) => {
					const { office, content: _, [HAS_BODY]: text, [REPLY]: answered, ...stated } = held;
					if (office !== OFFICE) return held;
					const answers = referencedIds(answered).map((to) => referenceTo(POSTCARD, to));
					return { ...stated, "@type": POSTCARD, accessLevel: held.accessLevel, number: String(referencedIds(text).length), ...(answers.length === 0 ? {} : { [REPLY]: answers }) };
				},
			};
			const { opens } = await kept();
			await over(opens, [mixed, about, postcard], [], async (store) => {
				for (const [id, office, answers] of [
					["a", OFFICE, "b"],
					["b", OFFICE, undefined],
					["c", OFFICE, "a"],
					["kept", "north", undefined],
				] as const)
					await runEngineWrite(() => store.create({ ...written(id, office, Access.confidential, answers), content: `the text of ${id}` }));
				await store.create({ "@type": CLIPPING, id: "clip", ...at, accessLevel: Access.confidential, [ABOUT]: referenceTo(LETTER, "a"), [FROM]: referenceTo(LETTER, "a") });
			});
			await over(opens, [letters, about, postcard], [update], async (store) => {
				const ids = async (label: string) => (await readUpTo(store, { label, accessLevel: AccessQuery.all }, PAGE_ROWS)).map(({ id }) => id).sort();
				expect([await ids(LETTER), await ids(POSTCARD)]).toEqual([["kept"], ["a", "b", "c"]]);
				expect((await ids(BODY_LABEL)).length, "the text of a letter that isn't one now goes with it").toBe(1);
				const held = async (label: string, id: string) => (await recordOf(store, label, id, AccessQuery.all)) ?? {};
				expect(await held(POSTCARD, "a")).toMatchObject({ number: "1", accessLevel: Access.confidential });
				expect([referencedNames((await held(POSTCARD, "a"))[REPLY]), referencedNames((await held(POSTCARD, "c"))[REPLY])]).toEqual([
					[{ label: POSTCARD, id: "b" }],
					[{ label: POSTCARD, id: "a" }],
				]);
				const clip = await store.readRecords(
					GraphQuerySchema.parse({ referencedBy: { label: CLIPPING, id: "clip", via: [FROM] }, bound: pageBound(1), accessLevel: AccessQuery.all }),
				);
				expect(clip.vertices.map((each) => [each["@type"], each.id])).toEqual([[POSTCARD, "a"]]);
				expect(referencedNames((await held(CLIPPING, "clip"))[ABOUT])).toEqual([{ label: LETTER, id: "a" }]);
				expect(await renamedOf(store, { label: LETTER, id: "a" }, AccessQuery.all)).toEqual({ label: POSTCARD, id: "a" });
				expect(await renamedOf(store, { label: LETTER, id: "a" }, AccessQuery.unrestricted), "a record the reader doesn't read").toBeUndefined();
			});
		});

		it("are the activities another instance recorded, each held as one of another instance and no longer as a step of this one, with what brought it here and each link to it", async () => {
			const { opens } = await kept();
			const [{ from, outcome }] = foreignActivities as [TRecordUpdate];
			const [run, own] = ["1700000000000-1", testStepRecord("1")];
			const [feature, step] = [`${run}.0`, `${run}.0.1`];
			const brought = { [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(SEQ_PATH_LABEL, own) };
			const others = [noteDomainDefinition, bodyDomainDefinition, principalDomainDefinition, influenceDomainDefinition, ...TRACE_RECORD_DOMAINS, outsideActivityDomainDefinition];
			const quiet = () => undefined;
			const before = await opens([{ ...seqPathDomainDefinition, ...from } as TDomainDefinition, ...others], updateContext([], quiet));
			const note = await runEngineCopy(async () => {
				await before.store.create({ ...aStepRecord(own, 0) });
				await before.store.create({ ...aStepRecord(step, 0), ...brought, isPartOf: referenceTo(SEQ_PATH_LABEL, feature) });
				await before.store.create({ ...aStepRecord(feature, 0), ...brought });
				const written = { [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(SEQ_PATH_LABEL, step), seqPath: feature };
				return await before.store.create({ "@type": NOTE_LABEL, author: "did:example:a", body: "a note", ...at, accessLevel: Access.confidential, ...written });
			});
			await before.close();
			const { store, close } = await opens([seqPathDomainDefinition, ...others], updateContext([...foreignActivities, ...stepRequests, ...featureTraces, ...reachedTypes], quiet));
			const all = { accessLevel: AccessQuery.all };
			const steps = (await readUpTo(store, { label: SEQ_PATH_LABEL, ...all }, PAGE_ROWS)).filter(({ stepText }) => !String(stepText).startsWith(outcome)).map(({ id }) => id);
			expect(steps).toEqual([own]);
			const held = async (label: string, id: string) => (await recordOf(store, label, id, AccessQuery.all)) ?? {};
			for (const id of [feature, step]) {
				const activity = await held(OUTSIDE_ACTIVITY_LABEL, id);
				expect(activity).toMatchObject({ name: id });
				expect(referencedNames(activity[LinkRelations.WAS_GENERATED_BY.rel])).toEqual([{ label: SEQ_PATH_LABEL, id: own }]);
				expect(await renamedOf(store, { label: SEQ_PATH_LABEL, id }, AccessQuery.all)).toEqual({ label: OUTSIDE_ACTIVITY_LABEL, id });
			}
			expect(referencedNames((await held(OUTSIDE_ACTIVITY_LABEL, step)).isPartOf)).toEqual([{ label: OUTSIDE_ACTIVITY_LABEL, id: feature }]);
			const read = await held(NOTE_LABEL, note);
			expect(referencedNames(read[LinkRelations.WAS_GENERATED_BY.rel])).toEqual([{ label: OUTSIDE_ACTIVITY_LABEL, id: step }]);
			expect(read.seqPath, "a link that reaches steps alone keeps the name, which opens the activity").toBe(feature);
			await close();
		});

		it("are the test cases of features, each named by its config, its file and its name, with each assertion's link to it, and no test case of another kind", async () => {
			const { opens } = await kept();
			const [{ from }] = featureTests as [TRecordUpdate];
			const [config, path, name] = ["suite/tests/config.json", "/features/a.feature.ts", "First of #2"];
			const id = featureTestId({ config, path, name });
			const earlier = `${config}${FEATURE_TEST_SEPARATOR}${path}`;
			const waypoint = waypointTestCase("Opened");
			// A run that skipped a feature named its test case by its path.
			const skipped = "/features/b.feature";
			const types = [seqPathDomainDefinition, principalDomainDefinition, influenceDomainDefinition, ...TRACE_RECORD_DOMAINS];
			const others = earlDomainDefinitions.filter(({ topology }) => topology?.persistedAs !== EARL_LABEL.testCase);
			const quiet = () => undefined;
			const before = await opens(
				[{ ...earlDomainDefinitions.find(({ topology }) => topology?.persistedAs === EARL_LABEL.testCase), ...from } as TDomainDefinition, ...others, ...types],
				updateContext([], quiet),
			);
			const testCase = { "@type": EARL_LABEL.testCase, ...at, accessLevel: Access.unrestricted };
			await runEngineCopy(async () => {
				await before.store.create({ ...testCase, id: earlier, name, kind: TEST_CASE_KIND.feature });
				await before.store.create({ ...testCase, id: `${config}${FEATURE_TEST_SEPARATOR}${skipped}`, name: skipped, kind: TEST_CASE_KIND.feature });
				await before.store.create({ ...testCase, id: waypoint.id, name: "Opened", kind: TEST_CASE_KIND.waypoint });
				const links = { test: referenceTo(EARL_LABEL.testCase, earlier), assertedBy: referenceTo(EARL_LABEL.assertor, "assertor") };
				await runAsInstance(() => before.store.create({ "@type": EARL_LABEL.assertion, id: "as-1", mode: EARL_MODE.automatic, ...at, accessLevel: Access.unrestricted, ...links }));
			});
			await before.close();
			const { store, close } = await opens([...earlDomainDefinitions, ...types], updateContext(featureTests, quiet));
			const cases = await readUpTo(store, { label: EARL_LABEL.testCase, accessLevel: AccessQuery.all }, PAGE_ROWS);
			const named = { [id]: name, [featureTestId({ config, path: skipped, name: "/features/b" })]: "/features/b", [waypoint.id]: "Opened" };
			expect(Object.fromEntries(cases.map((each) => [each.id, each.name]))).toEqual(named);
			expect(referencedNames((await recordOf(store, EARL_LABEL.assertion, "as-1", AccessQuery.all))?.test)).toEqual([{ label: EARL_LABEL.testCase, id }]);
			expect(await renamedOf(store, { label: EARL_LABEL.testCase, id: earlier }, AccessQuery.all)).toEqual({ label: EARL_LABEL.testCase, id });
			await close();
		});

		it("leave out a step recorded before a step could state a request, which keeps its id and what it states", async () => {
			const { opens } = await kept();
			const [{ from }] = stepRequests as [TRecordUpdate];
			const types = [bodyDomainDefinition, principalDomainDefinition, influenceDomainDefinition, ...TRACE_RECORD_DOMAINS, outsideActivityDomainDefinition];
			const id = testStepRecord("1");
			const read = (store: IQuadStore) => recordOf(store, SEQ_PATH_LABEL, id, AccessQuery.all);
			const before = await opens(
				[{ ...seqPathDomainDefinition, ...from } as TDomainDefinition, ...types],
				updateContext([], () => undefined),
			);
			await runEngineCopy(() => before.store.create({ ...aStepRecord(id, 0) }));
			const written = await read(before.store);
			await before.close();
			const { store, close } = await opens(
				[seqPathDomainDefinition, ...types],
				updateContext([...foreignActivities, ...stepRequests, ...featureTraces, ...reachedTypes], () => undefined),
			);
			expect(written).toBeDefined();
			expect(await read(store)).toEqual(written);
			await close();
		});

		it("keep each link between them, whichever of two linked records is named first, and a link to a letter the store doesn't hold states the id it will have", () =>
			renamed(
				[written("a", "north", Access.confidential, "b"), written("b", "north", Access.confidential, "a"), written("c", "north", Access.confidential, "absent")],
				async (store) => {
					const answers = async (id: string) => referencedIds((await recordOf(store, LETTER, letterId("north", id), AccessQuery.all))?.[REPLY]);
					expect([await answers("a"), await answers("b"), await answers("c")]).toEqual([[letterId("north", "b")], [letterId("north", "a")], [letterId("north", "absent")]]);
					await runEngineWrite(() => store.create({ ...written(letterId("north", "absent"), "north", Access.confidential), number: "absent" }));
					const read = await store.readRecords(
						GraphQuerySchema.parse({ label: LETTER, references: { label: LETTER, id: letterId("north", "absent") }, bound: pageBound(PAGE_ROWS), accessLevel: AccessQuery.all }),
					);
					expect(
						read.vertices.map(({ id }) => id),
						"the letter imported later is the one the link names",
					).toEqual([letterId("north", "c")]);
				},
			));

		it("keep a link that the update leaves as it reads it, whichever of the two linked records is named first", () =>
			renamed(
				[written("a", "north", Access.confidential, "b"), written("b", "north", Access.confidential, "a")],
				async (store) => {
					for (const [id, to] of [
						["a", "b"],
						["b", "a"],
					] as const)
						expect(referencedIds((await recordOf(store, LETTER, letterId("north", id), AccessQuery.all))?.[REPLY])).toEqual([letterId("north", to)]);
				},
				updates.map((update) => ({ ...update, next: (held) => ({ ...held, number: String(held.id) }) })),
			));

		it("are named where a letter that comes later had the id that one of them takes, and that letter is named by its own", () =>
			renamed([written("a", "north", Access.confidential), written(letterId("north", "a"), "north", Access.confidential)], async (store) => {
				for (const number of ["a", letterId("north", "a")]) expect(await recordOf(store, LETTER, letterId("north", number), AccessQuery.all)).toMatchObject({ number });
			}));

		it("name a record that is identified by one of them by its new id, and state it in a field that holds the id", () =>
			renamed([written("a", "north", Access.confidential), { "@type": CLIPPING, ...at, accessLevel: Access.confidential, [ABOUT]: "a" }], async (store) => {
				const held = await readUpTo(store, { label: CLIPPING, accessLevel: AccessQuery.all }, PAGE_ROWS);
				expect(held.map(({ id, [ABOUT]: about }) => [id, about])).toEqual([[clippingId(letterId("north", "a")), letterId("north", "a")]]);
			}));
	});
}
