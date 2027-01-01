/**
 * The specification of a store that renames the values its records' fields hold as it opens, in each record, in each reference and at each level. The suite renames the access levels, as the
 * instance's own update does. It writes records under the present names, and opens the store once under the inverse rename, which leaves the store as a version that used the earlier names did.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, AccessLevelSchema, AccessQuery, VisibilitySchema, type AccessLevel } from "../domains/access-levels.js";
import { readAction } from "../domains/actions.js";
import { LinkRelations, SEQ_PATH_LABEL, type TDomainDefinition } from "../domains/resources.js";
import { SEQ_PATH_FIELD } from "../actuality/domains/seq-path.js";
import { readerAt, runInCall } from "../domains/capability-context.js";
import { LISTED_IDS, noUpdateRefusal, type TRecordUpdate, type TStatedUpdate, type TValueRename } from "../records/domains/record-updates.js";
import { referenceTo, type TNode } from "../records/domains/unit.js";
import { runEngineCopy } from "../records/domains/engine-writes.js";
import { equalTo, readUpTo } from "../records/pipelines/record-reads.js";
import { updateEndedSaid } from "../records/pipelines/store-update.js";
import { EARLIER_LEVELS, updates as levelUpdates } from "../records/updates/access-level-names.js";
import type { IQuadStore } from "../steps/ports.js";
import type { TKeptForUpdate } from "./store-update-conformance.js";
import { ABOUT, AT, DEPOT, typeOf, updateContext, withSuiteTypes } from "./updated-parcels.js";

const [CRATE, DEPOT_EDGE] = ["Crate", { [ABOUT]: { rel: ABOUT, range: DEPOT, reference: true } }] as const;
/** A rename under whose present names a store holds what it held before `levelUpdates`. */
const INVERSE: TValueRename = {
	outcome: "The levels have their earlier names",
	earlier: Object.fromEntries(Object.entries(EARLIER_LEVELS).map(([present, earlier]) => [earlier, present])),
	lists: [],
};
const named = (levels: readonly AccessLevel[]) => z.enum(levels.map((level) => EARLIER_LEVELS[level]));

/** Returns the declaration of a crate: a limit in a field, one within a nested value, and the actions it allows. `level` states the level's field where a version declared another. `weight` is the field that a later version states as a number. */
const crateOf = (limit: z.ZodType, weight: z.ZodType, level: z.ZodRawShape = {}): TDomainDefinition =>
	typeOf(
		CRATE,
		{
			...level,
			weight,
			shownAt: limit.optional(),
			refused: z.object({ cause: z.string(), turn: z.object({ ceiling: limit }) }).optional(),
			allowedAction: z.array(z.string()).optional(),
		},
		{
			accessLevel: AccessLevelSchema.options,
			edges: DEPOT_EDGE,
			properties: {
				weight: LinkRelations.NAME.rel,
				shownAt: LinkRelations.TAG.rel,
				refused: LinkRelations.ERROR.rel,
				allowedAction: { rel: LinkRelations.ALLOWED_ACTION.rel, writtenByEngine: true },
			},
		},
	);
const [EARLIER_LEVEL, EARLIER_LIMIT] = [{ accessLevel: named(AccessLevelSchema.options) }, named(VisibilitySchema.options)];
const WRITTEN = crateOf(VisibilitySchema, z.string());
const EARLIER = crateOf(EARLIER_LIMIT, z.string(), EARLIER_LEVEL);
const WEIGHED = crateOf(VisibilitySchema, z.number());
const BY_NUMBER: TRecordUpdate = { outcome: "A crate states its weight as a number", from: WRITTEN, next: (crate) => ({ ...crate, weight: Number(crate.weight) }) };
/** The depots, which the store holds references alone of, under the earlier names. */
const EARLIER_DEPOT = typeOf(DEPOT, EARLIER_LEVEL, {});

const EARLIER_READ = `${readAction(Access.confidential).slice(0, -Access.confidential.length)}${EARLIER_LEVELS[Access.confidential]}`;
const crate = (n: number, accessLevel: AccessLevel, fields: Readonly<Record<string, unknown>> = {}): TNode => ({
	"@type": CRATE,
	id: `crate-${String(n).padStart(4, "0")}`,
	weight: String(n),
	generatedAtTime: AT,
	accessLevel,
	...fields,
});
/** More disclosed crates than the record of an update names. */
const DISCLOSED = LISTED_IDS + 2;
const CRATES: readonly TNode[] = [
	crate(0, Access.confidential, { shownAt: Access.unrestricted, [ABOUT]: referenceTo(DEPOT, "south") }),
	crate(1, Access.unrestricted, { shownAt: Access.confidential, refused: { cause: "a limit named public", turn: { ceiling: Access.confidential } } }),
	crate(2, Access.confidential, { allowedAction: ["Note:create", EARLIER_READ] }),
	crate(3, Access.confidential, { allowedAction: [readAction(Access.confidential)], weight: "4" }),
	...Array.from({ length: DISCLOSED }, (_, n) => crate(n + 4, Access.disclosed)),
];
const [OUTCOME] = levelUpdates.map(({ outcome }) => outcome);

/** Runs the cases against the stores `kept` returns. `comparesText` states that the store compares a field's value as text before it parses a record, as a database does. */
export function describeValueRenames(name: string, comparesText: boolean, kept: () => Promise<Pick<TKeptForUpdate, "opens">>): void {
	describe(`${name}: renames of the values its records hold as it opens`, () => {
		const closing = new Set<{ close(): Promise<void> }>();
		afterEach(async () => {
			for (const opened of closing) await opened.close();
			closing.clear();
		});
		const over = async <T>(
			{ opens }: Pick<TKeptForUpdate, "opens">,
			types: readonly TDomainDefinition[],
			updates: readonly TStatedUpdate[],
			within: (store: IQuadStore, logged: readonly string[]) => Promise<T>,
			stated = types,
		): Promise<T> => {
			const logged: string[] = [];
			const opened = await opens(
				withSuiteTypes(types),
				updateContext(updates, (said) => void logged.push(said)),
				withSuiteTypes(stated),
			);
			closing.add(opened);
			const done = await within(opened.store, logged);
			closing.delete(opened);
			await opened.close();
			return done;
		};
		const cratesOf = async (store: IQuadStore) => {
			const crates = await readUpTo(store, { label: CRATE, accessLevel: AccessQuery.all }, CRATES.length + 1);
			return crates.sort((a, b) => String(a.id).localeCompare(String(b.id)));
		};
		const stated = ({ id, accessLevel, shownAt, refused, allowedAction }: Record<string, unknown>) => ({ id, accessLevel, shownAt, refused, allowedAction });
		/** Returns a store that holds the crates as a version with the earlier names stored them. */
		const earlier = async () => {
			const store = await kept();
			await over(store, [WRITTEN], [], async (written) => {
				for (const node of CRATES) await runEngineCopy(() => written.create(node));
			});
			await over(store, [WRITTEN], [INVERSE], () => Promise.resolve(), [EARLIER, EARLIER_DEPOT]);
			return store;
		};

		it("gives each value its present name, in a field, within a nested value and as each record's level, and changes no other text", async () => {
			const store = await earlier();
			await over(store, [WRITTEN], levelUpdates, async (renamed) => expect((await cratesOf(renamed)).map(stated)).toEqual(CRATES.map(stated)));
			await over(store, [WRITTEN], [], async (again, logged) => {
				expect((await cratesOf(again)).map(stated), "the store opens again without an update").toEqual(CRATES.map(stated));
				expect(logged).toEqual([]);
			});
		});

		it("reads each record to the readers of its level once it is renamed", async () => {
			const store = await earlier();
			await over(store, [WRITTEN], levelUpdates, async (renamed) => {
				const read = await runInCall(readerAt(Access.unrestricted), () => cratesOf(renamed));
				expect(read.map(({ id }) => id)).toEqual(CRATES.filter(({ accessLevel }) => accessLevel !== Access.confidential).map(({ id }) => id));
			});
		});

		it.runIf(comparesText)("finds the records of a level, and of a limit, by its name once it is renamed, and not by the name it had", async () => {
			const store = await earlier();
			const byLevel = (read: IQuadStore, held: readonly TNode[]) =>
				Promise.all(
					(["accessLevel", "shownAt"] as const).flatMap((field) =>
						AccessLevelSchema.options.map(async (level) => {
							const found = await readUpTo(read, { label: CRATE, accessLevel: AccessQuery.all, filters: equalTo({ [field]: level }) }, CRATES.length + 1);
							expect(found.map(({ id }) => id).sort(), `${field} ${level}`).toEqual(held.filter((each) => each[field] === level).map(({ id }) => id));
						}),
					),
				);
			await over(store, [WRITTEN], [], (named) => byLevel(named, []), [EARLIER, EARLIER_DEPOT]);
			await over(store, [WRITTEN], levelUpdates, (renamed) => byLevel(renamed, CRATES));
		});

		it("states in the record of the update the disclosed records, the first of them by id, and each record whose actions state an earlier name", async () => {
			const store = await earlier();
			await over(store, [WRITTEN], levelUpdates, async (renamed, logged) => {
				const disclosed = CRATES.filter(({ accessLevel }) => accessLevel === Access.disclosed).map(({ id }) => String(id));
				const [levels, actions] = levelUpdates.flatMap(({ lists }) => lists.map(({ said }) => said));
				const said = updateEndedSaid(String(OUTCOME), {
					label: CRATE,
					updated: CRATES.length,
					shared: [],
					listed: [
						{ said: String(levels), count: DISCLOSED, ids: disclosed.slice(0, LISTED_IDS) },
						{ said: String(actions), count: 1, ids: [String(CRATES[2]?.id)] },
					],
				});
				expect(said).toContain(`and ${DISCLOSED - LISTED_IDS} more`);
				expect(logged.some((line) => line.includes(said))).toBe(true);
				const activities = await readUpTo(renamed, { label: SEQ_PATH_LABEL, accessLevel: AccessQuery.all }, CRATES.length);
				expect(activities.map((each) => each[SEQ_PATH_FIELD.stepText])).toContain(said);
			});
		});

		it("renames the values before an update of the type's shape, in one update of the type", async () => {
			const store = await earlier();
			await over(store, [WEIGHED], [BY_NUMBER, ...levelUpdates], async (updated, logged) => {
				const crates = await cratesOf(updated);
				expect(crates.map(stated)).toEqual(CRATES.map(stated));
				expect(crates.map(({ weight }) => weight)).toEqual(CRATES.map(({ weight }) => Number(weight)));
				expect(logged.filter((line) => line.includes(`${CRATES.length} ${CRATE} records updated`))).toEqual([expect.stringContaining(`${OUTCOME}, then ${BY_NUMBER.outcome}`)]);
			});
		});

		it("renames the level of a reference, which a later write of a wider record widens", async () => {
			const store = await earlier();
			await over(store, [WRITTEN], levelUpdates, async (renamed) => {
				await renamed.create(crate(900, Access.unrestricted, { [ABOUT]: referenceTo(DEPOT, "south") }));
				await renamed.create({ "@type": DEPOT, id: "south", generatedAtTime: AT, accessLevel: Access.unrestricted });
				const [depot] = await readUpTo(renamed, { label: DEPOT, accessLevel: AccessQuery.all }, 2);
				expect(depot).toMatchObject({ id: "south", accessLevel: Access.unrestricted });
			});
		});

		it("is refused as it is where no update leads from the shape its records have once their values are renamed", async () => {
			const store = await earlier();
			await expect(over(store, [WEIGHED], levelUpdates, () => Promise.resolve())).rejects.toThrow(noUpdateRefusal([CRATE]));
			await over(store, [WRITTEN], levelUpdates, async (renamed) => expect((await cratesOf(renamed)).map(stated)).toEqual(CRATES.map(stated)));
		});
	});
}
