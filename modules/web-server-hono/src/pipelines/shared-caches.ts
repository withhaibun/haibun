/**
 * What a shared cache may keep of this instance's responses, and the drop of what a change made out of date. A response is kept only where its
 * request proved nothing, its reader is bounded to unrestricted records, and it names what it was made from (HTTP Cache Groups, RFC 9875). The
 * caches are those the deployment names. A cache holds no rule of access: it keeps what a response lets it keep (RFC 9213).
 */
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { accessBound, inCall } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import type { IEventLogger } from "@haibun/core/lib/steps/ports.js";
import { droppedByQuads, droppedByRemoval, instanceGroup, type TDropped } from "@haibun/core/lib/records/derivations/cache-groups.js";
import { extractQuadsFromEvents, extractRemovalsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import type { Context, TKeeps, TSendsDrop, TSharedCaches } from "../ports.js";
import { CACHED, CACHE_FIELD, groupsField, SHARED_LIFETIME_S } from "../domains/cache-fields.js";

/** The most groups one request names, so its field stays well within the length of a header that a server reads. */
const GROUPS_A_REQUEST = 100;

const unconfirmed = (cache: string, copies: string, why: string): string =>
	`the cache at ${cache} didn't confirm that it dropped ${copies}: ${why}. It may serve what it holds of them for up to ${SHARED_LIFETIME_S} seconds. Check that the cache runs and that the CACHES option names the address where it takes drops.`;
/** What a step's failure, or the log, says of a cache that didn't confirm the drop of a change. */
export const unconfirmedDropSaid = (cache: string, why: string): string => `The change is stored, and ${unconfirmed(cache, "the responses made from what changed", why)}`;
/** What the log says of a cache that didn't confirm the drop of a start, as one that starts after the instance does. */
export const unconfirmedStartSaid = (cache: string, why: string): string => `The instance serves, and ${unconfirmed(cache, "the responses of an earlier process", why)}`;

/** One response being made or sent: the groups that changed since its request arrived, those it states where it is kept, and the end of its sending. */
type TServing = { readonly changed: Set<string>; kept: ReadonlySet<string>; readonly sent: PromiseWithResolvers<void> };

/** The drops a step waits for, and what the caches didn't confirm of a record they may no longer serve. */
type TAwaited = { readonly drops: Set<Promise<void>>; readonly unconfirmed: string[] };

export class SharedCaches implements TSharedCaches {
	/** Until when a cache may hold a response of each group. */
	readonly #held = new Map<string, number>();
	readonly #serving = new Set<TServing>();
	/** What each step in progress waits for, by its path. */
	readonly #awaited = new Map<string, TAwaited>();
	/** The group of every kept response of this instance, which its start drops, since it doesn't hold what an earlier process sent. */
	readonly #instance: string;

	constructor(
		private readonly caches: readonly string[],
		private readonly send: TSendsDrop,
		private readonly clock: Pick<TClock, "now">,
		private readonly logger: Pick<IEventLogger, "subscribe" | "unsubscribe" | "warn">,
		origin: string,
	) {
		this.#instance = instanceGroup(origin);
	}

	get named(): boolean {
		return this.caches.length > 0;
	}

	/** Follows the changes that actuality announces, and drops what an earlier process of this instance sent. */
	async start(): Promise<void> {
		if (!this.named) return;
		this.stop();
		this.logger.subscribe(this.#follow, { kinds: ["artifact"] });
		for (const said of await this.#drop([this.#instance], unconfirmedStartSaid)) this.logger.warn(said);
	}

	stop(): void {
		this.logger.unsubscribe(this.#follow);
		this.#awaited.clear();
	}

	/** Runs `respond`, which makes the response of a request, with what states the fields of a response made from `groups`. `sent` ends once the response is sent. */
	async serving(c: Context, sent: (c: Context) => Promise<void>, respond: (keeps: TKeeps) => Promise<Response>): Promise<Response> {
		const serving: TServing = { changed: new Set(), kept: new Set(), sent: Promise.withResolvers() };
		this.#serving.add(serving);
		// A cache counts the lifetime from when it receives the response, so the groups are held from the end of its sending.
		const ended = () => {
			const until = this.clock.now() + SHARED_LIFETIME_S * 1000;
			for (const group of serving.kept) this.#held.set(group, until);
			this.#serving.delete(serving);
			serving.sent.resolve();
		};
		try {
			return await respond((groups) => this.#fieldsOf(c, serving, groups));
		} finally {
			void sent(c).then(ended, ended);
		}
	}

	/** Waits until each cache confirms the drops of the step in progress. Returns what wasn't confirmed of a record that a cache may no longer serve, or undefined. */
	async confirmed(): Promise<string | undefined> {
		const step = inCall()?.step?.seqPath;
		const awaited = step === undefined ? undefined : this.#awaited.get(step);
		if (step === undefined || awaited === undefined) return undefined;
		await Promise.all(awaited.drops);
		this.#awaited.delete(step);
		return awaited.unconfirmed.length === 0 ? undefined : awaited.unconfirmed.join(" ");
	}

	/** The one decision of who may keep a response. */
	// C-DECISION: the read bound decides and not the absence of a proof alone, since a deployment may allow every caller a confidential read. A request that signs in by HTTP
	// basic auth is its sender's own, as RFC 9111 states for a request with an Authorization field.
	#fieldsOf(c: Context, serving: TServing, groups: readonly string[] | undefined): Record<string, string> {
		const { ceiling } = accessBound();
		const proves = inCall()?.principal !== undefined || c.req.header("authorization") !== undefined;
		if (proves || ceiling === undefined || ceiling === Access.confidential) return { [CACHE_FIELD.control]: CACHED.unkept };
		const revalidated = { [CACHE_FIELD.control]: CACHED.revalidated };
		// A record that changed while the response was made may be stated as it was before.
		if (!this.named || groups === undefined || groups.some((group) => serving.changed.has(group))) return revalidated;
		const named = [...groups, this.#instance];
		serving.kept = new Set(named);
		return { ...revalidated, [CACHE_FIELD.shared]: `max-age=${SHARED_LIFETIME_S}`, [CACHE_FIELD.groups]: groupsField(named) };
	}

	readonly #follow = (event: THaibunEvent): void => {
		const events = [event];
		this.#changed(droppedByQuads(extractQuadsFromEvents(events)));
		this.#changed(droppedByRemoval(extractRemovalsFromEvents(events)));
	};

	/** Drops what a change made out of date from the caches, where one may hold a response of it. */
	#changed({ groups, withdraws }: TDropped): void {
		if (groups.size === 0) return;
		for (const { changed } of this.#serving) for (const group of groups) changed.add(group);
		const now = this.clock.now();
		for (const [group, until] of this.#held) if (until <= now) this.#held.delete(group);
		// A cache holds a response once it has received it, and a drop that arrives first doesn't reach it.
		const arriving = [...this.#serving].filter(({ kept }) => !groups.isDisjointFrom(kept));
		const held = [...groups].filter((group) => this.#held.delete(group) || arriving.some(({ kept }) => kept.has(group)));
		if (held.length === 0) return;
		const step = inCall()?.step?.seqPath;
		const awaited: TAwaited = (step === undefined ? undefined : this.#awaited.get(step)) ?? { drops: new Set(), unconfirmed: [] };
		if (step !== undefined) this.#awaited.set(step, awaited);
		const dropped = async (): Promise<void> => {
			await Promise.all(arriving.map(({ sent }) => sent.promise));
			const said = await this.#drop(held, unconfirmedDropSaid);
			for (const each of said) this.logger.warn(each);
			if (withdraws) awaited.unconfirmed.push(...said);
		};
		awaited.drops.add(dropped());
	}

	/** Asks each cache to drop the responses of `groups`. Returns what `says` states of each request that a cache didn't confirm. */
	async #drop(groups: readonly string[], says: (cache: string, why: string) => string): Promise<string[]> {
		const requests = Array.from({ length: Math.ceil(groups.length / GROUPS_A_REQUEST) }, (_, at) => groups.slice(at * GROUPS_A_REQUEST, (at + 1) * GROUPS_A_REQUEST));
		const asked = this.caches.flatMap((cache) =>
			requests.map(async (each) => {
				const why = await this.send(cache, groupsField(each)).catch(errorDetail);
				return why === undefined ? [] : [says(cache, why)];
			}),
		);
		return (await Promise.all(asked)).flat();
	}
}
