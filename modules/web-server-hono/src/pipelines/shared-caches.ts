/**
 * What a shared cache may keep of this instance's responses, and the drop of what a change made out of date. A response is kept only where its
 * request proved nothing, its reader is bounded to unrestricted records, and it names what it was made from (HTTP Cache Groups, RFC 9875). The
 * caches are those the deployment names. A cache holds no rule of access: it keeps what a response lets it keep (RFC 9213).
 */
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { accessBound, inCall } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { ORIGIN_HEADER } from "@haibun/core/lib/request-context.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import type { IEventLogger } from "@haibun/core/lib/steps/ports.js";
import { droppedByQuads, droppedByRemoval, instanceGroup, type TDropped } from "@haibun/core/lib/records/derivations/cache-groups.js";
import { extractQuadsFromEvents, extractRemovalsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import type { Context, TKeeps, TSendsDrop, TSharedCaches } from "../ports.js";
import { CACHED, CACHE_FIELD, groupsField, KEPT_BY_SHARED_CACHES, SERVED_WITHOUT_INSTANCE_S, SHARED_LIFETIME_S } from "../domains/cache-fields.js";

/** The most groups one request names, so its field stays well within the length of a header that a server reads. */
const GROUPS_A_REQUEST = 100;
/** The most groups the instance remembers that a cache may hold. Past them it asks for the drop of each group that changes. */
const MOST_REMEMBERED = 100_000;

const unconfirmed = (cache: string, copies: string, why: string): string =>
	`the cache at ${cache} didn't confirm that it dropped ${copies}: ${why}. It may serve what it holds of them for up to ${SHARED_LIFETIME_S} seconds, and for up to ${SERVED_WITHOUT_INSTANCE_S / 60} minutes more while the instance doesn't respond. The instance asks it again before it lets a cache keep anything else. Check that the cache runs and that the CACHES option names the address where it takes drops.`;
/** What a step's failure, or the log, says of a cache that didn't confirm the drop of a change. */
export const unconfirmedDropSaid = (cache: string, why: string): string => `The change is stored, and ${unconfirmed(cache, "the responses made from what changed", why)}`;
/** What the log says of a cache that didn't confirm the drop of a start, as one that starts after the instance does. */
export const unconfirmedStartSaid = (cache: string, why: string): string => `The instance serves, and ${unconfirmed(cache, "the responses of an earlier process", why)}`;

/** One response being made or sent: the groups that changed since its request arrived, those it states where it is kept, and the end of its sending. */
type TServing = { readonly changed: Set<string>; kept: ReadonlySet<string>; readonly sent: PromiseWithResolvers<void> };

/** The drops a step waits for, and what the caches didn't confirm of a record they may no longer serve. */
type TAwaited = { readonly drops: Set<Promise<void>>; readonly unconfirmed: string[] };

export class SharedCaches implements TSharedCaches {
	/** Until when a cache may hold a response of each group, the earliest first. */
	readonly #held = new Map<string, number>();
	/** Until when a cache may hold a response of a group that isn't remembered. */
	#heldBeside = 0;
	/** The groups whose drop each cache hasn't confirmed, each with the latest attempt that failed. */
	readonly #owed = new Map<string, Map<string, number>>();
	#attempts = 0;
	#asksAgain: Promise<unknown> | undefined;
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
			this.#remember(serving.kept);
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
		// A cache keeps a response by the host its request names, and a response states the host that a proxy's header names.
		const [host, forwarded] = [c.req.header(ORIGIN_HEADER.host), c.req.header(ORIGIN_HEADER.forwardedHost)];
		if (forwarded !== undefined && forwarded !== host) return revalidated;
		if (this.#owed.size > 0) {
			this.#asksAgain ??= this.#drop([], unconfirmedDropSaid).finally(() => (this.#asksAgain = undefined));
			return revalidated;
		}
		if (!this.named || groups === undefined) return revalidated;
		const named = [...groups, this.#instance];
		// What changed while the response was made, a record or what every reader may read, may be stated as it was before.
		if (named.some((group) => serving.changed.has(group))) return revalidated;
		serving.kept = new Set(named);
		return { ...revalidated, [CACHE_FIELD.shared]: KEPT_BY_SHARED_CACHES, [CACHE_FIELD.groups]: groupsField(named) };
	}

	/** Drops every response that a cache may hold of this instance, since what every reader may read changed. The step in progress waits for it (`confirmed`). */
	readersChanged(): void {
		this.#changed({ groups: new Set([this.#instance]), withdraws: true });
	}

	#remember(groups: ReadonlySet<string>): void {
		const now = this.clock.now();
		const until = now + (SHARED_LIFETIME_S + SERVED_WITHOUT_INSTANCE_S) * 1000;
		for (const group of groups) {
			this.#held.delete(group);
			this.#held.set(group, until);
		}
		for (const [group, ends] of this.#held) {
			if (ends > now) break;
			this.#held.delete(group);
		}
		if (this.#held.size <= MOST_REMEMBERED) return;
		this.#held.clear();
		this.#heldBeside = until;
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
		const mayHold = (group: string): boolean => now < Math.max(this.#held.get(group) ?? 0, this.#heldBeside);
		// A cache holds a response once it has received it, and a drop that arrives first doesn't reach it.
		const arriving = [...this.#serving].filter(({ kept }) => !groups.isDisjointFrom(kept));
		const held = [...groups].filter((group) => mayHold(group) || arriving.some(({ kept }) => kept.has(group)));
		if (held.length === 0) return;
		for (const group of held) this.#held.delete(group);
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

	/** Asks each cache to drop the responses of `groups`, and of each group whose drop it hasn't confirmed. Returns what `says` states of each cache that didn't confirm. */
	// C-DECISION: a drop that a cache didn't confirm is owed until it does, and no response is kept until then. A cache holds no response newer than the drop it missed, and serves an older one only until the
	// first request after its lifetime, which reaches the instance and has it ask again.
	async #drop(groups: readonly string[], says: (cache: string, why: string) => string): Promise<string[]> {
		const asked = this.caches.map(async (cache) => {
			const attempt = ++this.#attempts;
			const named = [...new Set([...(this.#owed.get(cache)?.keys() ?? []), ...groups])];
			const requests = Array.from({ length: Math.ceil(named.length / GROUPS_A_REQUEST) }, (_, at) => named.slice(at * GROUPS_A_REQUEST, (at + 1) * GROUPS_A_REQUEST));
			const refusals = await Promise.all(
				requests.map(async (each) => {
					const why = await this.send(cache, groupsField(each)).catch(errorDetail);
					const owed = this.#owed.get(cache) ?? new Map<string, number>();
					// A confirmed attempt settles those before it, and not one of a later change that failed meanwhile.
					for (const group of each) {
						if (why !== undefined) owed.set(group, attempt);
						else if ((owed.get(group) ?? 0) < attempt) owed.delete(group);
					}
					if (owed.size === 0) this.#owed.delete(cache);
					else this.#owed.set(cache, owed);
					return why === undefined ? [] : [says(cache, why)];
				}),
			);
			return refusals.flat().slice(0, 1);
		});
		return (await Promise.all(asked)).flat();
	}
}
