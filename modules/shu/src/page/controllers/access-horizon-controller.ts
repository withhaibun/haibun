/**
 * AccessHorizonController: the time from which the instance holds the accesses of its records, where the page's window of accesses begins before it. The
 * instance holds its latest accesses alone, so a window that begins earlier leaves out records that were accessed in it.
 */
import type { ReactiveControllerHost } from "lit";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import { accessedAt, FIRST_ACCESS } from "@haibun/core/lib/records/domains/access-ring.js";
import { WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { LoadController } from "./load-controller.js";
import { pageWindow } from "./page-window-controller.js";
import { queryRead } from "./read-controller.js";
import { LEVEL_AND_WINDOW } from "./selection-controller.js";

/** What the page's window leaves out: the accesses before `since`, or every access where the instance holds none, and `null` where it leaves out none. */
export type THorizon = { since: string | undefined } | null;

export class AccessHorizonController extends LoadController<THorizon> {
	constructor(host: ReactiveControllerHost) {
		const reads = async () => {
			const window = pageWindow();
			if (window === undefined || window.by === WINDOW_BY.written) return { ok: true as const, value: null };
			const read = await queryRead({ ...FIRST_ACCESS, accessLevel: AccessQuery.all, bound: pageBound(1), offset: 0 });
			if (!read.ok) return read;
			const [since] = read.value.vertices.map(accessedAt);
			return { ok: true as const, value: since !== undefined && window.from !== undefined && since <= window.from ? null : { since } };
		};
		super(host, reads, undefined, LEVEL_AND_WINDOW);
	}
}
