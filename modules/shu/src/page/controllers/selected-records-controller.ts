/**
 * Which of the records that a view lists the page's queries select: each type's class expression, as the page's route states it and the graph draws by it. The store reads each expression over the listed records of its
 * type alone, so a view that derives its list from another read is narrowed as an index or a graph is. A type without a query is listed whole.
 */
import type { ReactiveControllerHost } from "lit";
import { pageBound } from "@haibun/core/lib/quad-types.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { graphShownBy } from "../derivations/graph-shown.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { FollowedReadController } from "./followed-read-controller.js";
import { queryGraph, readOutcome } from "./read-controller.js";
import { idOf } from "./record-controller.js";
import { route } from "./route-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

/** A type's query, with the ids of the records of the type that the view lists. */
type TQueried = { readonly label: string; readonly expression: string; readonly named: string[] };

/** The class expression of each type that the page's route states one of. A render that reads it draws again as the route changes. */
export const pageQueries = (): Readonly<Record<string, string>> => graphShownBy(route()).queries ?? {};

const keyOf = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });

const selectedOf = (queried: readonly TQueried[], signal: AbortSignal): Promise<TCallOutcome<ReadonlySet<string>>> =>
	readOutcome(async () => {
		const read = async ({ label, expression, named }: TQueried): Promise<string[]> => {
			const { vertices } = await queryGraph({ label, expression, named, accessLevel: appAccessLevel(), bound: pageBound(named.length), skipCount: true }, signal);
			return vertices.map((row) => curieOf({ label, id: idOf(row) }));
		};
		return new Set((await Promise.all(queried.map(read))).flat());
	});

export class SelectedRecordsController extends FollowedReadController<readonly TQueried[], ReadonlySet<string>> {
	constructor(host: ReactiveControllerHost) {
		super(host, selectedOf);
	}

	/** Reads which of `listed` the page's queries select, where a query or a listed record of a queried type changed. `from` is the read that returned `listed`. */
	select(listed: readonly TIndividualAddress[], from: object | undefined): Promise<void> {
		const queries = pageQueries();
		const queried = [...Map.groupBy(listed, ({ persistedAs }) => persistedAs)].flatMap(([label, records]) => {
			const { [label]: expression } = queries;
			return expression === undefined ? [] : [{ label, expression, named: [...new Set(records.map(({ id }) => id))] }];
		});
		return this.follow(queried.length === 0 ? undefined : queried, queried.length === 0 ? undefined : from);
	}

	/** Whether the page's queries select `record`, which they do where they state none of its type. */
	selects(record: TIndividualAddress): boolean {
		return pageQueries()[record.persistedAs] === undefined || this.page?.has(keyOf(record)) === true;
	}
}
