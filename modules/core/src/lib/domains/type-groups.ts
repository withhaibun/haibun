/**
 * The groups of types a view hides by default, and the type the index opens on. A type that records actuality itself declares
 * `instrumentation`, and a type whose records state how the deployment is set up declares `configuration`. Every view reads the
 * groups here, with each group's types and label, so the graph, the index's type chips and the legend show each group behind one
 * control that shows it.
 */
import type { THypermediaConcern } from "./hypermedia.js";

/** The groups of types a view hides until a reader shows them, by the topology flag that places a type in each. */
export const TYPE_GROUP = { instrumentation: "instrumentation", configuration: "configuration" } as const;
export type TTypeGroupKey = (typeof TYPE_GROUP)[keyof typeof TYPE_GROUP];

/** The label of each group, which the control that shows the group names. */
export const TYPE_GROUP_LABEL: Readonly<Record<TTypeGroupKey, string>> = { instrumentation: "Instrumentation", configuration: "Configuration" };

/** A group of hidden types: its key, its label and the types it holds, in the catalog's declared order. */
export type TTypeGroup = { group: TTypeGroupKey; label: string; types: readonly string[] };

type TGroupedConcern = Pick<THypermediaConcern, "label" | "instrumentation" | "configuration">;

/** Returns the group that holds the type `concern` declares, or undefined for a type of a feature's data, which a view shows. */
export const typeGroupOf = (concern: Pick<TGroupedConcern, "instrumentation" | "configuration">): TTypeGroupKey | undefined =>
	concern.instrumentation ? TYPE_GROUP.instrumentation : concern.configuration ? TYPE_GROUP.configuration : undefined;

/** Returns each group that holds a type of `persisted`, with its label and its types in the catalog's declared order. */
export function typeGroupsOf(persisted: Readonly<Record<string, TGroupedConcern>>): TTypeGroup[] {
	const concerns = Object.values(persisted);
	return Object.values(TYPE_GROUP).flatMap((group) => {
		const types = concerns.filter((concern) => typeGroupOf(concern) === group).map(({ label }) => label);
		return types.length === 0 ? [] : [{ group, label: TYPE_GROUP_LABEL[group], types }];
	});
}

/** Returns the type whose index states `landing`, in a list of none or one. Throws where two types state it. A catalog calls it as it
 *  builds, so a catalog holds one landing type at most. */
export function statedLandings(persisted: Readonly<Record<string, Pick<THypermediaConcern, "label" | "index">>>): string[] {
	const stated = Object.values(persisted)
		.filter(({ index }) => index?.landing === true)
		.map(({ label }) => label);
	if (stated.length > 1) throw new Error(`the types ${stated.join(", ")} each state index.landing; state it on one type`);
	return stated;
}

/** Returns the type the index opens on: the type whose index states `landing`, or the first declared type that isn't in a hidden
 *  group. Throws where two types state `landing`, or where every type is in a hidden group. */
export function landingTypeOf(persisted: Readonly<Record<string, TGroupedConcern & Pick<THypermediaConcern, "index">>>): string {
	const concerns = Object.values(persisted);
	const stated = statedLandings(persisted);
	const [landing] = stated.length === 1 ? stated : concerns.filter((concern) => typeGroupOf(concern) === undefined).map(({ label }) => label);
	if (landing === undefined) throw new Error("every declared type is instrumentation or configuration, so the index doesn't have a type to open on; state index.landing on one");
	return landing;
}
