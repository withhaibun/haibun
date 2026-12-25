/**
 * WindowMembershipController: whether the page's window of time holds the record a view shows, as the store that selects a list's records reads it. A view
 * follows the record it opened, and the controller reads again as the window changes. A page of every time holds every record, and reads nothing for it.
 */
import type { ReactiveControllerHost } from "lit";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { FollowedReadController } from "./followed-read-controller.js";
import { pageWindow } from "./page-window-controller.js";
import { queryRead } from "./read-controller.js";
import { LEVEL_AND_WINDOW } from "./selection-controller.js";

export class WindowMembershipController extends FollowedReadController<TRecordName, boolean> {
	constructor(host: ReactiveControllerHost) {
		const holds = async ({ label, id }: TRecordName) => {
			const window = pageWindow();
			if (window === undefined) return { ok: true as const, value: true };
			const read = await queryRead({ label, named: [id], accessLevel: AccessQuery.all, window, bound: pageBound(1), offset: 0 });
			return read.ok ? { ok: true as const, value: read.value.vertices.length > 0 } : read;
		};
		super(host, holds, undefined, LEVEL_AND_WINDOW);
	}
}
