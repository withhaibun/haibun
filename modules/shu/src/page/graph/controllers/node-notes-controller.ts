/**
 * What a graph view states on its nodes for the page's reader (`nodeNotes`), stated again as time passes, since a node states how far off its record's end is.
 */
import { MINUTE_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { ReactiveControllerHost } from "lit";
import type { TNodeNotes } from "../../../domains/graph-model.js";
import { titlesForReader } from "../../controllers/authority-controller.js";
import { catalog, hasCatalog } from "../../controllers/catalog-controller.js";
import { awaySaid, ClockController, instantSaid } from "../../controllers/clock-controller.js";
import { endsOf, nodeNotes, type TDeclaredFields } from "../derivations/node-notes.js";

/** Returns what `label` declares of its records, or undefined for a type the site's catalog doesn't hold. */
function declared(label: string): TDeclaredFields | undefined {
	const type = hasCatalog() ? catalog().type(label) : undefined;
	return type === undefined ? undefined : { fields: type.fields, ...(type.titledBy === undefined || type.titledBy.through ? {} : { title: type.titledBy.key }) };
}

export class NodeNotesController {
	readonly #clock: ClockController;
	readonly #changed: () => void;

	/** `changed` runs each minute, or each second near an end, while a node states how far off its record's end is. */
	constructor(host: ReactiveControllerHost, changed: () => void) {
		this.#clock = new ClockController(host);
		this.#changed = changed;
	}

	/** Returns what the graph of `quads` states on its nodes now. */
	of(quads: readonly TQuad[], clusters: Iterable<TCluster>): TNodeNotes {
		const [now, ends] = [this.#clock.now(), [...endsOf(quads, declared).values()]];
		// An end stated in seconds is stated again each second, from before its last minute until after the minute that follows it.
		const inSeconds = ends.some((at) => Math.abs(new Date(at).getTime() - now) < 2 * MINUTE_MS);
		if (ends.length > 0) this.#clock.coalesce("from now", inSeconds ? 1000 : MINUTE_MS, this.#changed);
		return nodeNotes(quads, clusters, { titled: titlesForReader(), declared, now, instant: instantSaid, away: awaySaid });
	}
}
