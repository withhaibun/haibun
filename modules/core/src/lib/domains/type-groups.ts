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

/** What each group holds, by the flag a type's topology declares to place it there, which a control that shows the group states as its description. */
export const TYPE_GROUP_ABOUT: Readonly<Record<TTypeGroupKey, string>> = {
	instrumentation: "The types that record actuality itself, each declaring `topology.instrumentation`.",
	configuration: "The types whose records state how the deployment is set up, each declaring `topology.configuration`.",
};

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

/** The refusal for a catalog where several types each state index.landing, naming them in the order the catalog lists them. */
export const landingsStatedTwiceRefusal = (labels: string[]): string => `the types ${labels.join(", ")} each set index.landing. Set it on one type only`;

/** Returns the type whose index states `landing`, in a list of none or one. Throws where two types state it. A catalog calls it as it
 *  builds, so a catalog holds one landing type at most. */
export function statedLandings(persisted: Readonly<Record<string, Pick<THypermediaConcern, "label" | "index">>>): string[] {
	const stated = Object.values(persisted)
		.filter(({ index }) => index?.landing === true)
		.map(({ label }) => label);
	if (stated.length > 1) throw new Error(landingsStatedTwiceRefusal(stated));
	return stated;
}

/** Returns the type the index opens on: the type whose index states `landing`, or the first declared type that isn't in a hidden
 *  group, or undefined where every type is in a hidden group, as for a catalog that declares no feature's data (the index then lists
 *  the types and their groups). Throws where two types state `landing`. */
export function landingTypeOf(persisted: Readonly<Record<string, TGroupedConcern & Pick<THypermediaConcern, "index">>>): string | undefined {
	const concerns = Object.values(persisted);
	const stated = statedLandings(persisted);
	const [landing] = stated.length === 1 ? stated : concerns.filter((concern) => typeGroupOf(concern) === undefined).map(({ label }) => label);
	return landing;
}
