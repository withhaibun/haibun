/** The order of a suite's lanes, from the configs each states that it reads what they leave. */
import { orderByReads } from "@haibun/core/lib/actuality/derivations/feature-currency.js";
import type { TPlaced } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import type { TLane } from "../domains/suite.js";

/** The lanes in the order that what each reads gives (`orderByReads`), each with the lanes it waits for: those before it that hold a config which leaves what it reads. Lanes that leave what each other reads run in
 *  the order the suite lists them. */
export function lanesInOrder(lanes: readonly TLane[]): { lane: TLane; placed: TPlaced; waitsFor: readonly TLane[] }[] {
	const nameOf = (lane: TLane) => lane.configs.join(", ");
	const named = new Map(lanes.map((lane) => [nameOf(lane), lane]));
	const leaves = (writer: string, reader: string): string[] => named.get(reader)?.informedBy.filter((file) => named.get(writer)?.files.includes(file)) ?? [];
	const before: TLane[] = [];
	return orderByReads([...named.keys()], leaves).flatMap((placed) => {
		const lane = named.get(placed.path);
		if (lane === undefined) return [];
		const waitsFor = before.filter((other) => nameOf(other) in placed.after);
		before.push(lane);
		return [{ lane, placed, waitsFor }];
	});
}
