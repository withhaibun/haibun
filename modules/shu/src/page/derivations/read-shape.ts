/**
 * The data that a read waits for, as a graph a wait draws: each type of record it reads, where its call is, and the relations that the site's catalog declares among them. A call names its types by its own
 * values and by the products and the changes its step declares; a read of a derived thing, such as the unification, states the types it is derived from. A read whose types the page can't tell has no graph.
 */
import { productDomains } from "@haibun/core/lib/steps/domains/contract.js";
import { isPrimitiveDomain } from "@haibun/core/lib/domains/domains.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import type { TStepList } from "../machines/registry.js";
import { STAGE_STATUS, type TStage, type TStageStatus } from "../domains/stage.js";
import { concernedTypes, stepNamed } from "./steps.js";

/** A type the graph draws: where the call that reads it is, or the relation by which the records read link to it, where the read doesn't read it. */
export type TReadType = { readonly label: string } & ({ readonly status: TStageStatus } | { readonly linkedBy: readonly string[] });
/** The graph of a read: its types, the one with the most relations first, each at its place about that one, and the relations, each as the places of its two types. Lengths are in the width of a mark. */
export type TReadShape = { readonly types: readonly (TReadType & TPlaceAt)[]; readonly relations: readonly (readonly [TPlaceAt, TPlaceAt])[]; readonly radius: number };
type TPlaceAt = { readonly x: number; readonly y: number };

type TDeclared = Pick<TStepList, "steps" | "domains" | "concerns">;

/** The distance from the centre to the first place around it, in widths of a mark, which keeps the marks apart at any count. */
const APART = 0.85;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** The `n`th place about the centre, on a spiral that fills a disc evenly whatever the count of its places. */
const placeAt = (n: number): TPlaceAt => ({ x: APART * Math.sqrt(n) * Math.cos(n * GOLDEN_ANGLE), y: APART * Math.sqrt(n) * Math.sin(n * GOLDEN_ANGLE) });

/** Returns each name of a declared type that `value` holds, at any depth. */
function typesIn(value: unknown, persisted: TDeclared["concerns"]["persisted"]): string[] {
	if (typeof value === "string") return Object.hasOwn(persisted, value) ? [value] : [];
	return typeof value === "object" && value !== null ? Object.values(value).flatMap((held) => typesIn(held, persisted)) : [];
}

/** Returns the types a call of `step` with `params` reads: those its values name, and those its products and its changes are records of. A value that is plain text names none. */
function typesOfCall(list: TDeclared, step: TStepDefinition, params: Readonly<Record<string, unknown>>): string[] {
	const named = Object.entries(params).filter(([name]) => !isPrimitiveDomain(step.paramDomains[name] ?? ""));
	return [...typesIn(Object.fromEntries(named), list.concerns.persisted), ...concernedTypes(list, { domains: productDomains(step), changes: step.contract?.changes }).types];
}

/** Returns the graph of the read whose calls are `stages` and which states that it reads `stated`, or undefined where neither names a type that `list` declares. */
export function readShape(list: TDeclared, stages: readonly TStage[], stated: readonly string[] = []): TReadShape | undefined {
	const { persisted } = list.concerns;
	const status = stages.some((stage) => stage.status !== STAGE_STATUS.completed) || stages.length === 0 ? STAGE_STATUS.running : STAGE_STATUS.completed;
	const read = new Map<string, TStageStatus>(stated.map((label) => [label, status]));
	for (const stage of stages) {
		const step = stepNamed(list as TStepList, stage.what);
		if (step !== undefined) for (const label of typesOfCall(list, step, stage.params ?? {})) read.set(label, stage.status);
	}
	const edgesOf = (label: string) => Object.entries(persisted[label]?.edges ?? {}).filter(([, { open }]) => !open);
	const labels = [...read.keys()].filter((label) => persisted[label] !== undefined);
	const [only, another] = labels;
	if (only === undefined) return undefined;
	// The records of one type are drawn with the types they link to, which is what a reader follows from them.
	const linked = new Map<string, string[]>();
	if (another === undefined)
		for (const [relation, { targets }] of edgesOf(only))
			for (const target of targets) if (target !== only && persisted[target] !== undefined) linked.set(target, [...(linked.get(target) ?? []), relation]);
	const drawn = [...labels, ...linked.keys()];
	const among = new Set(drawn);
	const pairs = new Map(
		drawn.flatMap((from) =>
			another === undefined && from !== only
				? []
				: edgesOf(from).flatMap(([, { targets }]) => targets.flatMap((to) => (to !== from && among.has(to) ? [[[from, to].sort().join(" "), [from, to]] as const] : []))),
		),
	);
	const degree = Map.groupBy([...pairs.values()].flat(), (label) => label);
	const order = [...drawn].sort((a, b) => (degree.get(b)?.length ?? 0) - (degree.get(a)?.length ?? 0));
	const places = new Map(order.map((label, n) => [label, placeAt(n)]));
	const at = (label: string): TPlaceAt => places.get(label) ?? placeAt(0);
	return {
		types: order.map((label) => ({ label, ...at(label), ...(linked.has(label) ? { linkedBy: linked.get(label) ?? [] } : { status: read.get(label) ?? status }) })),
		relations: [...pairs.values()].map(([from, to]) => [at(from), at(to)] as const),
		radius: APART * Math.sqrt(order.length - 1) + 0.5,
	};
}
