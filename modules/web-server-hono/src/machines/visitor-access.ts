/** What a visitor without an identity may do on a site: nothing until its owner states that visitors read its unrestricted records, and nothing again once the owner withdraws it. */
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { VISITORS_READ, type TVisitorsRead } from "../domains/web-server.js";

/** Why a stream that a visitor's access allowed ends. */
export const VISITOR_ACCESS_WITHDRAWN = "this site no longer lets a visitor without an identity read its records";

/** What a server reads of its visitors' access, and how a site's owner sets it. */
export type TVisitorAccess = Pick<VisitorAccess, "allowed" | "withdrawn" | "set">;

export class VisitorAccess {
	#reads: TVisitorsRead = VISITORS_READ.none;
	#withdrawn = new AbortController();

	/** The actions that every caller may take without a delegation. */
	get allowed(): readonly string[] {
		return this.#reads === VISITORS_READ.none ? [] : [readAction(Access.unrestricted)];
	}

	/** Aborts once what `allowed` holds now is withdrawn. */
	get withdrawn(): AbortSignal {
		return this.#withdrawn.signal;
	}

	/** Holds what visitors read from now on. Returns whether it changed. */
	set(reads: TVisitorsRead): boolean {
		if (reads === this.#reads) return false;
		this.#reads = reads;
		if (reads === VISITORS_READ.none) {
			this.#withdrawn.abort(VISITOR_ACCESS_WITHDRAWN);
			this.#withdrawn = new AbortController();
		}
		return true;
	}
}
